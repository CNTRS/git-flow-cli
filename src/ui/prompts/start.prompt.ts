import type { WorkType } from '../../domain/config.model.js';
import {
  clackPromptDriver,
  type PromptDriver,
  UserCancelledError,
} from './prompt.driver.js';

export async function resolveStartInput(
  workType: WorkType,
  name: string | undefined,
  interactive: boolean,
  driver: PromptDriver = clackPromptDriver,
): Promise<string | undefined> {
  if (!interactive || name?.trim()) {
    return name;
  }

  const label = workType === 'feature' ? 'feature name' : `${workType} version`;
  const placeholder = workType === 'feature' ? 'auth-jwt' : '1.0.0';

  const result = await driver.text({
    message: `Enter ${label}`,
    placeholder,
    validate: (value) => {
      const trimmed = value?.trim() ?? '';
      if (!trimmed) {
        return `Please enter a ${label}.`;
      }
      if (trimmed.startsWith('-')) {
        return `The ${label} cannot start with '-'.`;
      }
      return undefined;
    },
  });

  if (driver.isCancel(result)) {
    throw new UserCancelledError('Branch creation cancelled.');
  }

  return result.trim();
}
