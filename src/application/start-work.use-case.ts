import type { WorkType } from '../domain/config.model.js';
import { AppError } from '../domain/errors.js';
import { createStrategy } from '../domain/strategy/strategy.factory.js';
import type { ConfigRepositoryPort } from './ports/config.repository.port.js';
import type { GitPort } from './ports/git.port.js';
import type { StateRepositoryPort } from './ports/state.repository.port.js';
import type { StartAction, StartWorkResponse } from './responses.js';

export interface StartWorkInput {
  workType: WorkType;
  name?: string;
}

const START_ACTIONS: Record<WorkType, StartAction> = {
  feature: 'FEATURE_START',
  hotfix: 'HOTFIX_START',
  release: 'RELEASE_START',
};

export class StartWorkUseCase {
  constructor(
    private readonly git: GitPort,
    private readonly configRepo: ConfigRepositoryPort,
    private readonly stateRepo: StateRepositoryPort,
  ) {}

  async execute(input: StartWorkInput): Promise<StartWorkResponse> {
    if (!(await this.git.isGitRepo())) {
      throw new AppError(
        'NOT_A_GIT_REPO',
        'Current directory is not inside a Git repository.',
      );
    }

    const name = input.name?.trim();
    if (!name) {
      const argName = input.workType === 'feature' ? '<name>' : '<version>';
      throw new AppError(
        'MISSING_REQUIRED_ARGUMENT',
        `Missing required argument '${argName}' for '${input.workType} start'.`,
      );
    }

    const existingState = await this.stateRepo.load();
    if (existingState) {
      throw new AppError(
        'FLOW_IN_PROGRESS',
        `A '${existingState.pendingAction}' flow is already in progress.`,
        { recommendedAction: 'gfc continue --json' },
      );
    }

    const config = await this.configRepo.load();
    const strategy = createStrategy(config);
    const plan = strategy.planStart(input.workType, name);

    if (!(await this.git.isValidBranchName(plan.branchName))) {
      throw new AppError(
        'INVALID_BRANCH_NAME',
        `Branch name '${plan.branchName}' is not a valid Git branch name.`,
      );
    }

    if (!(await this.git.isWorkingTreeClean())) {
      throw new AppError(
        'DIRTY_WORKING_TREE',
        'Working tree has uncommitted tracked changes. Commit or stash them before starting a branch.',
      );
    }

    if (!(await this.git.branchExists(plan.baseBranch))) {
      throw new AppError(
        'BRANCH_NOT_FOUND',
        `Base branch '${plan.baseBranch}' does not exist.`,
      );
    }

    if (await this.git.branchExists(plan.branchName)) {
      throw new AppError(
        'BRANCH_ALREADY_EXISTS',
        `Branch '${plan.branchName}' already exists.`,
      );
    }

    await this.git.createAndCheckoutBranch(plan.branchName, plan.baseBranch);

    return {
      status: 'SUCCESS',
      exitCode: 0,
      action: START_ACTIONS[input.workType],
      strategy: config.strategy,
      baseBranch: plan.baseBranch,
      currentBranch: plan.branchName,
      message: `Created and switched to branch '${plan.branchName}' from '${plan.baseBranch}'.`,
    };
  }
}
