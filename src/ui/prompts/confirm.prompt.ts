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
