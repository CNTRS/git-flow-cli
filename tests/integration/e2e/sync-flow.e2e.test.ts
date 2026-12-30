import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'bun:test';
import {
  createTempDir,
  createTempRepo,
  removeTempDir,
  runGit,
  writeAndCommit,
} from '../infrastructure/git-test-helper.js';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);
const cliPath = path.resolve(repoRoot, 'dist/cli.js');

async function runGfc(cwd: string, args: string[]) {
  const result = await execa('node', [cliPath, ...args], {
    cwd,
    reject: false,
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    json: result.stdout.trim() ? JSON.parse(result.stdout) : null,
  };
}

describe('gfc sync E2E', () => {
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
    const repo = await createTempRepo();
    tempDirs.push(repo);
    return repo;
  }

  async function makeDir(): Promise<string> {
    const dir = await createTempDir();
    tempDirs.push(dir);
    return dir;
  }

  it('supports upToDate fast-path without creating extra merge commits and syncs when main advances', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add trunk config']);

    await runGfc(repo, ['feature', 'start', 'dashboard', '--json']);
    const featureShaBefore = await writeAndCommit(
      repo,
      'dashboard.ts',
      'export const dash = 1;\n',
      'Add dashboard',
    );

    // 1. Fast-path upToDate: true
    const fastSync = await runGfc(repo, ['sync', '--json']);
    expect(fastSync.exitCode).toBe(0);
    expect(fastSync.json).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      strategy: 'trunk',
      workType: 'feature',
      sourceBranch: 'main',
      currentBranch: 'feature/dashboard',
      pulledCurrentBranch: false,
      pulledSourceBranch: false,
      upToDate: true,
      message: "Branch 'feature/dashboard' is already up to date with 'main'.",
    });
    expect(await runGit(repo, ['rev-parse', 'HEAD'])).toBe(featureShaBefore);

    // 2. Advance main and sync into feature/dashboard
    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(
      repo,
      'core.ts',
      'export const core = true;\n',
      'Core',
    );
    await runGit(repo, ['checkout', 'feature/dashboard']);

    const synced = await runGfc(repo, ['sync', '--json']);
    expect(synced.exitCode).toBe(0);
    expect(synced.json).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      strategy: 'trunk',
      workType: 'feature',
      sourceBranch: 'main',
      currentBranch: 'feature/dashboard',
      upToDate: false,
    });
    expect(await readFile(path.join(repo, 'core.ts'), 'utf8')).toBe(
      'export const core = true;\n',
    );
  });

  it('syncs gitflow release branches strictly from main (absorbing hotfixes without pulling new develop features)', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'gitflow', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add gitflow config']);
    await runGit(repo, ['branch', 'develop']);

    // Start release/1.0.0 from develop
    await runGfc(repo, ['release', 'start', '1.0.0', '--json']);
    await writeAndCommit(repo, 'VERSION', '1.0.0\n', 'Bump 1.0.0');

    // Merge a new feature into develop (must NOT enter release/1.0.0)
    await runGit(repo, ['checkout', 'develop']);
    await writeAndCommit(
      repo,
      'next-feature.ts',
      'export const next = true;\n',
      'Next release feature on develop',
    );

    // Merge an urgent production fix on main (MUST enter release/1.0.0 on sync)
    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(
      repo,
      'security-fix.ts',
      'export const patched = true;\n',
      'Urgent hotfix on main',
    );

    await runGit(repo, ['checkout', 'release/1.0.0']);
    const syncRelease = await runGfc(repo, ['sync', '--json']);
    expect(syncRelease.exitCode).toBe(0);
    expect(syncRelease.json).toMatchObject({
      status: 'SUCCESS',
      action: 'SYNC',
      strategy: 'gitflow',
      workType: 'release',
      sourceBranch: 'main',
      currentBranch: 'release/1.0.0',
      upToDate: false,
    });

    expect(await readFile(path.join(repo, 'security-fix.ts'), 'utf8')).toBe(
      'export const patched = true;\n',
    );
    await expect(
      readFile(path.join(repo, 'next-feature.ts'), 'utf8'),
    ).rejects.toThrow();
  });

  it('supports --pull and --pull-source against an origin remote without switching branches', async () => {
    const bareRemote = await makeDir();
    await runGit(bareRemote, ['init', '--bare', '-b', 'main']);

    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'oneflow', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add oneflow config']);
    await runGit(repo, ['remote', 'add', 'origin', bareRemote]);
    await runGit(repo, ['push', '-u', 'origin', 'main']);

    // Clone collaborator repo
    const peerParent = await makeDir();
    const peerRepo = path.join(peerParent, 'peer');
    await runGit(peerParent, ['clone', bareRemote, peerRepo]);
    await runGit(peerRepo, ['config', 'user.name', 'Peer']);
    await runGit(peerRepo, ['config', 'user.email', 'peer@example.com']);

    // Start feature/collab locally (not pushed yet) -> --pull should not fail when remote branch doesn't exist
    await runGfc(repo, ['feature', 'start', 'collab', '--json']);
    await writeAndCommit(repo, 'local.txt', 'local\n', 'Local feature work');

    // Peer pushes an update to origin/main
    await writeAndCommit(
      peerRepo,
      'main-remote.txt',
      'from main\n',
      'Main update',
    );
    await runGit(peerRepo, ['push', 'origin', 'main']);

    const syncLocalOnlyBranch = await runGfc(repo, [
      'sync',
      '--pull',
      '--pull-source',
      '--json',
    ]);
    expect(syncLocalOnlyBranch.exitCode).toBe(0);
    expect(syncLocalOnlyBranch.json).toMatchObject({
      status: 'SUCCESS',
      action: 'SYNC',
      sourceBranch: 'main',
      currentBranch: 'feature/collab',
      pulledCurrentBranch: false,
      pulledSourceBranch: true,
      upToDate: false,
    });
    expect(await readFile(path.join(repo, 'main-remote.txt'), 'utf8')).toBe(
      'from main\n',
    );

    // Now push feature/collab, and let peer push to BOTH origin/feature/collab and origin/main
    await runGit(repo, ['push', '-u', 'origin', 'feature/collab']);
    await runGit(peerRepo, ['fetch', 'origin']);
    await runGit(peerRepo, ['checkout', 'feature/collab']);
    await writeAndCommit(
      peerRepo,
      'peer-collab.txt',
      'from peer branch\n',
      'Peer commit on feature/collab',
    );
    await runGit(peerRepo, ['push', 'origin', 'feature/collab']);

    await runGit(peerRepo, ['checkout', 'main']);
    await writeAndCommit(
      peerRepo,
      'main-remote-2.txt',
      'from main 2\n',
      'Second main update',
    );
    await runGit(peerRepo, ['push', 'origin', 'main']);

    const fullSync = await runGfc(repo, [
      'sync',
      '--pull',
      '--pull-source',
      '--json',
    ]);
    expect(fullSync.exitCode).toBe(0);
    expect(fullSync.json).toMatchObject({
      status: 'SUCCESS',
      action: 'SYNC',
      sourceBranch: 'main',
      currentBranch: 'feature/collab',
      pulledCurrentBranch: true,
      pulledSourceBranch: true,
      upToDate: false,
    });
    expect(await readFile(path.join(repo, 'peer-collab.txt'), 'utf8')).toBe(
      'from peer branch\n',
    );
    expect(await readFile(path.join(repo, 'main-remote-2.txt'), 'utf8')).toBe(
      'from main 2\n',
    );
  });

  it('recovers from sync conflicts via gfc continue and rolls back cleanly via gfc abort', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add trunk config']);

    await runGfc(repo, ['feature', 'start', 'conflict-sync', '--json']);
    const featureOriginalSha = await writeAndCommit(
      repo,
      'file.txt',
      'feature version\n',
      'Feature change',
    );

    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'file.txt', 'main version\n', 'Main change');
    await runGit(repo, ['checkout', 'feature/conflict-sync']);

    // 1. Trigger conflict and roll back with abort
    const conflict1 = await runGfc(repo, ['sync', '--json']);
    expect(conflict1.exitCode).toBe(2);
    expect(conflict1.json).toMatchObject({
      status: 'CONFLICT',
      exitCode: 2,
      action: 'SYNC',
      conflictedFiles: ['file.txt'],
      completedSteps: [],
      remainingSteps: ['MERGE:main->feature/conflict-sync'],
    });

    const aborted = await runGfc(repo, ['abort', '--json']);
    expect(aborted.exitCode).toBe(0);
    expect(aborted.json).toMatchObject({
      status: 'SUCCESS',
      action: 'ABORT',
      abortedAction: 'SYNC',
      currentBranch: 'feature/conflict-sync',
      restoredBranches: ['feature/conflict-sync'],
    });
    expect(await runGit(repo, ['rev-parse', 'feature/conflict-sync'])).toBe(
      featureOriginalSha,
    );

    // 2. Trigger conflict again, resolve, and complete via gfc continue
    const conflict2 = await runGfc(repo, ['sync', '--json']);
    expect(conflict2.exitCode).toBe(2);

    await writeFile(path.join(repo, 'file.txt'), 'merged content\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);

    const continued = await runGfc(repo, ['continue', '--json']);
    expect(continued.exitCode).toBe(0);
    expect(continued.json).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      currentBranch: 'feature/conflict-sync',
      sourceBranch: 'main',
      message: "Synced 'feature/conflict-sync' with changes from 'main'.",
    });
    expect(await readFile(path.join(repo, 'file.txt'), 'utf8')).toBe(
      'merged content\n',
    );
  });

  it('rejects sync on base branches and dirty working trees', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add trunk config']);

    const onMain = await runGfc(repo, ['sync', '--json']);
    expect(onMain.exitCode).toBe(1);
    expect(onMain.json.errorCode).toBe('BRANCH_TYPE_MISMATCH');

    await runGfc(repo, ['feature', 'start', 'dirty', '--json']);
    await writeFile(path.join(repo, 'file.txt'), 'uncommitted\n', 'utf8');

    const onDirty = await runGfc(repo, ['sync', '--json']);
    expect(onDirty.exitCode).toBe(1);
    expect(onDirty.json.errorCode).toBe('DIRTY_WORKING_TREE');
  });
});
