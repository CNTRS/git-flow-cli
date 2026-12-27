import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import type { FlowStateInput } from '../../../src/domain/flow-state.model.js';
import { StateRepository } from '../../../src/infrastructure/config/state.repository.js';
import { GitAdapter } from '../../../src/infrastructure/git/git.adapter.js';
import {
  createTempDir,
  createTempRepo,
  removeTempDir,
  runGit,
} from './git-test-helper.js';

const sampleState: FlowStateInput = {
  version: 1,
  pendingAction: 'HOTFIX_FINISH',
  strategy: 'gitflow',
  workBranch: 'hotfix/1.2.1',
  originalBranch: 'hotfix/1.2.1',
  tagName: 'v1.2.1',
  snapshots: {
    main: 'a1b2c3d4',
    develop: 'f6e5d4c3',
  },
  completedSteps: [
    { type: 'MERGE', targetBranch: 'main' },
    { type: 'CREATE_TAG', tagName: 'v1.2.1' },
  ],
  remainingSteps: [
    { type: 'MERGE', targetBranch: 'develop' },
    { type: 'DELETE_LOCAL_BRANCH', branch: 'hotfix/1.2.1' },
  ],
};

describe('StateRepository (integration)', () => {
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

  async function makeDir(): Promise<string> {
    const dir = await createTempDir();
    tempDirs.push(dir);
    return dir;
  }

  it('returns null when no state file exists and deletes idempotently', async () => {
    const repo = await makeRepo();
    const stateRepo = new StateRepository(new GitAdapter(repo));

    expect(await stateRepo.exists()).toBe(false);
    expect(await stateRepo.load()).toBeNull();
    await expect(stateRepo.delete()).resolves.toBeUndefined();
  });

  it('saves, loads, and deletes state atomically without leftover temp files', async () => {
    const repo = await makeRepo();
    const stateRepo = new StateRepository(new GitAdapter(repo));

    const savedPath = await stateRepo.save(sampleState);
    expect(savedPath).toBe(path.join(repo, '.git', 'gfc-state'));
    expect(await stateRepo.exists()).toBe(true);

    const loaded = await stateRepo.load();
    expect(loaded).toEqual({
      ...sampleState,
      operation: 'MERGE',
    });

    const gitEntries = await readdir(path.join(repo, '.git'));
    expect(gitEntries.some((entry) => entry.endsWith('.tmp'))).toBe(false);

    await stateRepo.delete();
    expect(await stateRepo.exists()).toBe(false);
    expect(await stateRepo.load()).toBeNull();
  });

  it('throws STALE_FLOW_STATE on malformed or invalid state files', async () => {
    const repo = await makeRepo();
    const stateRepo = new StateRepository(new GitAdapter(repo));
    const statePath = await stateRepo.getStatePath();

    await writeFile(statePath, '{ broken json', 'utf8');
    await expect(stateRepo.load()).rejects.toMatchObject({
      code: 'STALE_FLOW_STATE',
    });

    await writeFile(statePath, JSON.stringify({ version: 99 }), 'utf8');
    await expect(stateRepo.load()).rejects.toMatchObject({
      code: 'STALE_FLOW_STATE',
    });
  });

  it('isolates state between main repo and linked git worktree', async () => {
    const repo = await makeRepo();
    const wtParent = await makeDir();
    const wtDir = path.join(wtParent, 'linked-wt');
    await runGit(repo, ['worktree', 'add', '-b', 'feature/wt-state', wtDir]);

    try {
      const mainStateRepo = new StateRepository(new GitAdapter(repo));
      const wtStateRepo = new StateRepository(new GitAdapter(wtDir));

      await mainStateRepo.save(sampleState);

      expect(await mainStateRepo.exists()).toBe(true);
      expect(await wtStateRepo.exists()).toBe(false);
      expect(await wtStateRepo.load()).toBeNull();

      await wtStateRepo.save({
        ...sampleState,
        workBranch: 'feature/wt-state',
        originalBranch: 'feature/wt-state',
      });

      expect((await mainStateRepo.load())?.workBranch).toBe('hotfix/1.2.1');
      expect((await wtStateRepo.load())?.workBranch).toBe('feature/wt-state');
    } finally {
      await runGit(repo, ['worktree', 'remove', '--force', wtDir]);
    }
  });
});
