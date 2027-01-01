import type { InitInput } from '../../application/init.use-case.js';
import type { StrategyType } from '../../domain/config.model.js';
import {
  clackPromptDriver,
  type PromptDriver,
  UserCancelledError,
} from './prompt.driver.js';

function validateBranchInput(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) {
    return 'Branch name is required.';
  }
  if (trimmed.startsWith('-')) {
    return "Branch name cannot start with '-'.";
  }
  return undefined;
}

export async function resolveInitInput(
  opts: InitInput,
  interactive: boolean,
  driver: PromptDriver = clackPromptDriver,
): Promise<InitInput> {
  if (!interactive) {
    return opts;
  }

  driver.intro('gfc init');

  let strategy = opts.strategy;
  if (!strategy) {
    const selected = await driver.select<StrategyType>({
      message: 'Select a branching strategy',
      options: [
        {
          value: 'trunk',
          label: 'Trunk-Based',
          hint: 'Short-lived feature and hotfix branches into main',
        },
        {
          value: 'gitflow',
          label: 'Gitflow',
          hint: 'main + develop with versioned releases and hotfixes',
        },
        {
          value: 'oneflow',
          label: 'Oneflow',
          hint: 'Single main branch with versioned releases and hotfixes',
        },
      ],
      initialValue: 'trunk',
    });
    if (driver.isCancel(selected)) {
      throw new UserCancelledError('Initialization cancelled.');
    }
    strategy = selected;
  }

  let main = opts.main;
  if (!main) {
    const value = await driver.text({
      message: 'Main branch name',
      placeholder: 'main',
      defaultValue: 'main',
      validate: (input) =>
        input === undefined || input.trim() === ''
          ? undefined
          : validateBranchInput(input),
    });
    if (driver.isCancel(value)) {
      throw new UserCancelledError('Initialization cancelled.');
    }
    main = value.trim() || 'main';
  }

  let develop = opts.develop;
  if (strategy === 'gitflow' && !develop) {
    const value = await driver.text({
      message: 'Develop branch name',
      placeholder: 'develop',
      defaultValue: 'develop',
      validate: (input) =>
        input === undefined || input.trim() === ''
          ? undefined
          : validateBranchInput(input),
    });
    if (driver.isCancel(value)) {
      throw new UserCancelledError('Initialization cancelled.');
    }
    develop = value.trim() || 'develop';
  }

  let keepBranches = opts.keepBranches;
  if (keepBranches === undefined) {
    const deleteOnFinish = await driver.confirm({
      message: 'Delete local branches automatically after finish?',
      initialValue: true,
    });
    if (driver.isCancel(deleteOnFinish)) {
      throw new UserCancelledError('Initialization cancelled.');
    }
    keepBranches = !deleteOnFinish;
  }

  let squash = opts.squash;
  if (squash === undefined) {
    const squashDefault = await driver.confirm({
      message: 'Squash commits into a single commit on finish by default?',
      initialValue: false,
    });
    if (driver.isCancel(squashDefault)) {
      throw new UserCancelledError('Initialization cancelled.');
    }
    squash = squashDefault;
  }

  return {
    strategy,
    main,
    ...(develop ? { develop } : {}),
    keepBranches,
    squash,
  };
}
