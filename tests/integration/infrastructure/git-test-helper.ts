import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execa } from 'execa';

export async function createTempDir(prefix = 'gfc-test-'): Promise<string> {
  const rawDir = await mkdtemp(path.join(tmpdir(), prefix));
  return realpath(rawDir);
}

export async function removeTempDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}

export async function runGit(cwd: string, args: string[]): Promise<string> {
  const result = await execa('git', args, { cwd });
  return result.stdout.trim();
}

export async function createTempRepo(prefix = 'gfc-repo-'): Promise<string> {
  const repoDir = await createTempDir(prefix);
  await runGit(repoDir, ['init', '-b', 'main']);
  await runGit(repoDir, ['config', 'user.name', 'Test User']);
  await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
  await writeFile(path.join(repoDir, 'file.txt'), 'initial\n', 'utf8');
  await runGit(repoDir, ['add', 'file.txt']);
  await runGit(repoDir, ['commit', '-m', 'Initial commit']);
  return repoDir;
}

export async function writeAndCommit(
  repoDir: string,
  relativePath: string,
  content: string,
  message: string,
): Promise<string> {
  const fullPath = path.join(repoDir, relativePath);
  await writeFile(fullPath, content, 'utf8');
  await runGit(repoDir, ['add', relativePath]);
  await runGit(repoDir, ['commit', '-m', message]);
  return runGit(repoDir, ['rev-parse', 'HEAD']);
}
