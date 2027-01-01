import type { BranchCommitMessage } from './ports/git.port.js';

export function buildDefaultSquashSubject(
  workBranch: string,
  targetBranch: string,
  commits: BranchCommitMessage[],
): string {
  if (commits.length === 1) {
    return commits[0]!.subject;
  }
  return `Squash merge branch '${workBranch}' into '${targetBranch}'`;
}

export function buildDefaultSquashCommitMessage(
  workBranch: string,
  targetBranch: string,
  commits: BranchCommitMessage[],
): string {
  if (commits.length === 1) {
    const single = commits[0]!;
    return single.body ? `${single.subject}\n\n${single.body}` : single.subject;
  }

  const header = `Squash merge branch '${workBranch}' into '${targetBranch}'`;
  if (commits.length === 0) {
    return header;
  }

  const bullets = commits.map((commit) => `* ${commit.subject}`).join('\n');
  return `${header}\n\n${bullets}`;
}
