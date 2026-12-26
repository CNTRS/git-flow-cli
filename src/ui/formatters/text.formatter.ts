import type { CliResponse } from '../../application/responses.js';

export function formatText(response: CliResponse): string {
  if (response.status === 'ERROR') {
    const lines = [`Error [${response.errorCode}]: ${response.message}`];
    if (response.recommendedAction) {
      lines.push(`Next: ${response.recommendedAction}`);
    }
    return lines.join('\n');
  }

  if (response.status === 'CONFLICT') {
    const lines = [
      `Conflict: ${response.message}`,
      `State file: ${response.pendingStateFile}`,
      'Conflicted files:',
      ...response.conflictedFiles.map((file) => `  - ${file}`),
      `Next: ${response.recommendedAction}`,
    ];
    return lines.join('\n');
  }

  if (response.action === 'STATUS') {
    const lines = [
      `Initialized: ${response.initialized ? 'yes' : 'no'}`,
      `Strategy: ${response.strategy ?? 'none'}`,
      `Branch: ${response.currentBranch ?? '(detached HEAD)'}`,
      `Work type: ${response.workType ?? 'none'}`,
      `Dirty: ${response.isDirty ? 'yes' : 'no'}`,
    ];
    if (response.pendingFlow) {
      lines.push(
        `Pending flow: ${response.pendingFlow.action} (${response.pendingFlow.workBranch})`,
      );
    }
    if (response.staleFlow) {
      lines.push('Stale flow detected: yes');
    }
    if (response.recommendedAction) {
      lines.push(`Next: ${response.recommendedAction}`);
    }
    return lines.join('\n');
  }

  return response.message;
}
