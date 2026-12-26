import path from 'node:path';
import { type FlowState, formatFlowStep } from '../domain/flow-state.model.js';
import type { GitPort } from './ports/git.port.js';
import type { ConflictResponse, FinishSuccessResponse } from './responses.js';
import type { StepRunnerResult } from './step-runner.js';

export async function formatPendingStateFile(
  git: GitPort,
  statePath: string,
): Promise<string> {
  const repoRoot = await git.getRepoRoot();
  const relative = path.relative(repoRoot, statePath);
  if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative;
  }
  return statePath;
}

export function buildConflictResponse(
  state: FlowState,
  pendingStateFile: string,
  conflictedFiles: string[],
  conflictTargetBranch: string,
): ConflictResponse {
  return {
    status: 'CONFLICT',
    exitCode: 2,
    action: state.pendingAction,
    pendingStateFile,
    conflictedFiles,
    completedSteps: state.completedSteps.map(formatFlowStep),
    remainingSteps: state.remainingSteps.map(formatFlowStep),
    message: `Merge conflicts detected while merging into '${conflictTargetBranch}'. Resolve conflicts, stage files, and run 'gfc continue --json'.`,
    recommendedAction: 'gfc continue --json',
  };
}

export function buildFinishSuccessResponse(
  result: Extract<StepRunnerResult, { status: 'SUCCESS' }>,
): FinishSuccessResponse {
  const parts = [
    `Merged '${result.state.workBranch}' into '${result.currentBranch}'`,
  ];
  if (result.createdTag) {
    parts.push(`created tag '${result.createdTag}'`);
  }
  if (result.deletedBranch) {
    parts.push(`deleted local branch '${result.deletedBranch}'`);
  }

  const message =
    parts.length === 1
      ? `${parts[0]}.`
      : parts.length === 2
        ? `${parts[0]} and ${parts[1]}.`
        : `${parts[0]}, ${parts[1]}, and ${parts[2]}.`;

  return {
    status: 'SUCCESS',
    exitCode: 0,
    action: result.state.pendingAction,
    currentBranch: result.currentBranch,
    ...(result.deletedBranch ? { deletedBranch: result.deletedBranch } : {}),
    ...(result.createdTag ? { createdTag: result.createdTag } : {}),
    message,
  };
}
