import type { CliResponse } from '../../application/responses.js';

export function formatText(response: CliResponse): string {
  if (response.status === 'ERROR') {
    const lines = [`✖ Error [${response.errorCode}]: ${response.message}`];
    if (response.recommendedAction) {
      lines.push(`  Next: ${response.recommendedAction}`);
    }
    return lines.join('\n');
  }

  if (response.status === 'CONFLICT') {
    const lines = [
      `⚠ ${response.message}`,
      `  State file: ${response.pendingStateFile}`,
      '  Conflicted files:',
      ...response.conflictedFiles.map((file) => `    - ${file}`),
    ];
    if (response.completedSteps.length > 0) {
      lines.push(`  Completed steps: ${response.completedSteps.join(' → ')}`);
    }
    if (response.remainingSteps.length > 0) {
      lines.push(`  Remaining steps: ${response.remainingSteps.join(' → ')}`);
    }
    lines.push(`  Next: ${response.recommendedAction}`);
    return lines.join('\n');
  }

  if (response.action === 'STATUS') {
    const lines = [
      `Initialized:   ${response.initialized ? 'yes' : 'no'}`,
      `Strategy:      ${response.strategy ?? 'none'}`,
      `Branch:        ${response.currentBranch ?? '(detached HEAD)'}`,
      `Work type:     ${response.workType ?? 'none'}`,
      `Working tree:  ${response.isDirty ? 'dirty' : 'clean'}`,
    ];
    if (response.pendingFlow) {
      lines.push(
        `Pending flow:  ${response.pendingFlow.action} (${response.pendingFlow.workBranch})`,
      );
      if (response.pendingFlow.remainingSteps.length > 0) {
        lines.push(
          `Remaining:     ${response.pendingFlow.remainingSteps.join(' → ')}`,
        );
      }
    }
    if (response.staleFlow) {
      lines.push('⚠ Stale flow detected.');
    }
    if (response.recommendedAction) {
      lines.push(`Next:          ${response.recommendedAction}`);
    }
    return lines.join('\n');
  }

  if (response.action === 'ABORT') {
    const lines = [`✔ ${response.message}`];
    if (response.restoredBranches.length > 0) {
      lines.push(
        `  Restored branches: ${response.restoredBranches.join(', ')}`,
      );
    }
    if (response.removedTag) {
      lines.push(`  Removed tag: ${response.removedTag}`);
    }
    if (response.currentBranch) {
      lines.push(`  Current branch: ${response.currentBranch}`);
    }
    return lines.join('\n');
  }

  if (response.action === 'SYNC') {
    const lines = [
      `✔ ${response.message}`,
      `  Current branch: ${response.currentBranch}`,
    ];
    if (response.sourceBranch) {
      lines.push(`  Source branch: ${response.sourceBranch}`);
    }
    return lines.join('\n');
  }

  if (
    response.action === 'FEATURE_FINISH' ||
    response.action === 'HOTFIX_FINISH' ||
    response.action === 'RELEASE_FINISH'
  ) {
    const lines = [
      `✔ ${response.message}`,
      `  Current branch: ${response.currentBranch}`,
    ];
    if (response.createdTag) {
      lines.push(`  Tag: ${response.createdTag}`);
    }
    if (response.deletedBranch) {
      lines.push(`  Deleted branch: ${response.deletedBranch}`);
    }
    return lines.join('\n');
  }

  return `✔ ${response.message}`;
}
