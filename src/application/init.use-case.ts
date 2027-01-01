import {
  type GfcConfigInput,
  StrategyTypeSchema,
} from '../domain/config.model.js';
import { AppError } from '../domain/errors.js';
import type { ConfigRepositoryPort } from './ports/config.repository.port.js';
import type { GitPort } from './ports/git.port.js';
import type { InitResponse } from './responses.js';

export interface InitInput {
  strategy?: string;
  main?: string;
  develop?: string;
  keepBranches?: boolean;
  squash?: boolean;
}

export class InitUseCase {
  constructor(
    private readonly git: GitPort,
    private readonly configRepo: ConfigRepositoryPort,
  ) {}

  async execute(input: InitInput): Promise<InitResponse> {
    if (!(await this.git.isGitRepo())) {
      throw new AppError(
        'NOT_A_GIT_REPO',
        'Current directory is not inside a Git repository.',
      );
    }

    if (!input.strategy) {
      throw new AppError(
        'MISSING_REQUIRED_ARGUMENT',
        "Missing required flag '--strategy <trunk|gitflow|oneflow>'.",
        { recommendedAction: 'gfc init --strategy trunk --json' },
      );
    }

    const parsedStrategy = StrategyTypeSchema.safeParse(input.strategy);
    if (!parsedStrategy.success) {
      throw new AppError(
        'INVALID_CONFIG',
        `Unsupported strategy '${input.strategy}'. Expected one of: trunk, gitflow, oneflow.`,
      );
    }

    const strategy = parsedStrategy.data;
    const mainBranch = input.main ?? 'main';
    const deleteBranchOnFinish = !input.keepBranches;
    const squashOnFinish = Boolean(input.squash);

    let config: GfcConfigInput;
    if (strategy === 'trunk') {
      config = {
        version: 1,
        strategy: 'trunk',
        mainBranch,
        deleteBranchOnFinish,
        squashOnFinish,
      };
    } else if (strategy === 'gitflow') {
      config = {
        version: 1,
        strategy: 'gitflow',
        mainBranch,
        developBranch: input.develop ?? 'develop',
        deleteBranchOnFinish,
        squashOnFinish,
      };
    } else {
      config = {
        version: 1,
        strategy: 'oneflow',
        mainBranch,
        deleteBranchOnFinish,
        squashOnFinish,
      };
    }

    await this.configRepo.save(config);

    return {
      status: 'SUCCESS',
      exitCode: 0,
      action: 'INIT',
      configPath: '.gfc.json',
      strategy,
      message: `Initialized .gfc.json with strategy '${strategy}'.`,
    };
  }
}
