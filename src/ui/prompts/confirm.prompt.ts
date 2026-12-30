import type { WorkType } from '../../domain/config.model.js';
import {
  clackPromptDriver,
  type PromptDriver,
  UserCancelledError,
} from './prompt.driver.js';

export async function confirmFinish(
  workType: WorkType,
  currentBranch: string | null,
  interactive: boolean,
  driver: PromptDriver = clackPromptDriver,
): Promise<void> {
  if (!interactive) {
    return;
  }

  const branchLabel = currentBranch ?? `current ${workType} branch`;
  const confirmed = await driver.confirm({
    message: `Finish ${workType} branch '${branchLabel}'?`,
    initialValue: true,
  });

  if (driver.isCancel(confirmed) || !confirmed) {
    throw new UserCancelledError('Finish cancelled.');
  }
}

export async function confirmAbort(
  pendingAction: string,
  workBranch: string,
  interactive: boolean,
  driver: PromptDriver = clackPromptDriver,
): Promise<void> {
  if (!interactive) {
    return;
  }

  const confirmed = await driver.confirm({
    message: `Abort '${pendingAction}' on '${workBranch}' and rollback changes?`,
    initialValue: false,
  });

  if (driver.isCancel(confirmed) || !confirmed) {
    throw new UserCancelledError('Abort cancelled.');
  }
}

export async function confirmSync(
  currentBranch: string | null,
  options: { pull?: boolean; pullSource?: boolean },
  interactive: boolean,
  driver: PromptDriver = clackPromptDriver,
): Promise<void> {
  if (!interactive) {
    return;
  }

  const branchLabel = currentBranch ?? 'current branch';
  const extras: string[] = [];
  if (options.pull) {
    extras.push('pull remote work branch');
  }
  if (options.pullSource) {
    extras.push('pull remote source branch');
  }
  const suffix = extras.length > 0 ? ` (${extras.join(' + ')})` : '';

  const confirmed = await driver.confirm({
    message: `Sync branch '${branchLabel}' with its strategy source branch${suffix}?`,
    initialValue: true,
  });

  if (driver.isCancel(confirmed) || !confirmed) {
    throw new UserCancelledError('Sync cancelled.');
  }
}
