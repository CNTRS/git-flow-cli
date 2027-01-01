import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { ConfigRepository } from '../../../src/infrastructure/config/config.repository.js';
import { GitAdapter } from '../../../src/infrastructure/git/git.adapter.js';
import { createTempRepo, removeTempDir } from './git-test-helper.js';

describe('ConfigRepository (integration)', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await removeTempDir(dir);
      }
    }
  });

  async function makeRepo(): Promise<string> {
    const dir = await createTempRepo();
    tempDirs.push(dir);
    return dir;
  }

  it('throws NOT_INITIALIZED when .gfc.json does not exist', async () => {
    const repo = await makeRepo();
    const configRepo = new ConfigRepository(new GitAdapter(repo));

    expect(await configRepo.exists()).toBe(false);
    await expect(configRepo.load()).rejects.toMatchObject({
      code: 'NOT_INITIALIZED',
      exitCode: 1,
    });
  });

  it('saves and loads config atomically from repo root and subdirectories', async () => {
    const repo = await makeRepo();
    const subDir = path.join(repo, 'packages', 'app');
    await mkdir(subDir, { recursive: true });

    const rootRepo = new ConfigRepository(new GitAdapter(repo));
    const subRepo = new ConfigRepository(new GitAdapter(subDir));

    const savedPath = await rootRepo.save({
      version: 1,
      strategy: 'gitflow',
      mainBranch: 'main',
      developBranch: 'develop',
    });

    expect(savedPath).toBe(path.join(repo, '.gfc.json'));
    expect(await rootRepo.exists()).toBe(true);
    expect(await subRepo.exists()).toBe(true);

    const loaded = await subRepo.load();
    expect(loaded).toEqual({
      version: 1,
      strategy: 'gitflow',
      mainBranch: 'main',
      developBranch: 'develop',
      prefixes: {
        feature: 'feature/',
        hotfix: 'hotfix/',
        release: 'release/',
      },
      versionTagPrefix: 'v',
      deleteBranchOnFinish: true,
      squashOnFinish: false,
    });

    const entries = await readdir(repo);
    expect(entries.some((entry) => entry.endsWith('.tmp'))).toBe(false);
  });

  it('throws INVALID_CONFIG on malformed JSON or schema violations', async () => {
    const repo = await makeRepo();
    const configPath = path.join(repo, '.gfc.json');
    const configRepo = new ConfigRepository(new GitAdapter(repo));

    await writeFile(configPath, '{ not valid json', 'utf8');
    await expect(configRepo.load()).rejects.toMatchObject({
      code: 'INVALID_CONFIG',
    });

    await writeFile(
      configPath,
      JSON.stringify({
        version: 1,
        strategy: 'trunk',
        mainBranch: 'main',
        developBranch: 'develop',
      }),
      'utf8',
    );
    await expect(configRepo.load()).rejects.toMatchObject({
      code: 'INVALID_CONFIG',
    });
  });
});
