import { describe, expect, it, vi } from 'bun:test';
import { AbortUseCase } from '../../../src/application/abort.use-case.js';
import { ContinueUseCase } from '../../../src/application/continue.use-case.js';
import { FinishWorkUseCase } from '../../../src/application/finish-work.use-case.js';
import type { ConfigRepositoryPort } from '../../../src/application/ports/config.repository.port.js';
import type { GitPort } from '../../../src/application/ports/git.port.js';
import type { StateRepositoryPort } from '../../../src/application/ports/state.repository.port.js';
import { StatusUseCase } from '../../../src/application/status.use-case.js';
import type {
  GfcConfig,
  GfcConfigInput,
} from '../../../src/domain/config.model.js';
import { ConfigSchema } from '../../../src/domain/config.model.js';
import { AppError } from '../../../src/domain/errors.js';
import type {
  FlowState,
  FlowStateInput,
} from '../../../src/domain/flow-state.model.js';
import { FlowStateSchema } from '../../../src/domain/flow-state.model.js';

const oneflowConfig: GfcConfig = {
  version: 1,
  strategy: 'oneflow',
  mainBranch: 'main',
  prefixes: {
    feature: 'feature/',
    hotfix: 'hotfix/',
    release: 'release/',
  },
  versionTagPrefix: 'v',
  deleteBranchOnFinish: true,
  squashOnFinish: false,
};

const gitflowConfig: GfcConfig = {
  version: 1,
  strategy: 'gitflow',
  mainBranch: 'main',
  developBranch: 'develop',
  prefixes: {
    feature: 'feature/',
    hotfix: 'hotfix/',
    release: 'release/',
  },
  versionTagPrefix: 'v',
  deleteBranchOnFinish: true,
  squashOnFinish: false,
};

function createStubs(overrides: {
  git?: Partial<GitPort>;
  config?: GfcConfig;
  initialState?: FlowState | null;
  currentBranch?: string;
}) {
  let savedState: FlowState | null = overrides.initialState ?? null;
  let savedConfig: GfcConfig | null = overrides.config ?? oneflowConfig;
  let currentBranch = overrides.currentBranch ?? 'feature/auth';

  const git: GitPort = {
    isGitRepo: vi.fn().mockResolvedValue(true),
    getRepoRoot: vi.fn().mockResolvedValue('/repo'),
    getGitPath: vi.fn().mockResolvedValue('/repo/.git/gfc-state'),
    getCurrentBranch: vi.fn(async () => currentBranch),
    isValidBranchName: vi.fn().mockResolvedValue(true),
    branchExists: vi.fn().mockResolvedValue(true),
    tagExists: vi.fn().mockResolvedValue(false),
    isWorkingTreeClean: vi.fn().mockResolvedValue(true),
    hasStagedChanges: vi.fn().mockResolvedValue(false),
    getBranchCommit: vi.fn().mockResolvedValue('sha-before'),
    getBranchCommitMessages: vi.fn().mockResolvedValue([]),
    isMergeInProgress: vi.fn().mockResolvedValue(false),
    isSquashMergeInProgress: vi.fn().mockResolvedValue(false),
    getConflictedFiles: vi.fn().mockResolvedValue([]),
    checkout: vi.fn(async (branch: string) => {
      currentBranch = branch;
    }),
    createAndCheckoutBranch: vi.fn(async (branch: string) => {
      currentBranch = branch;
    }),
    mergeNoFf: vi.fn().mockResolvedValue({ status: 'MERGED' }),
    mergeSquash: vi.fn().mockResolvedValue({ status: 'MERGED' }),
    commitMerge: vi.fn().mockResolvedValue(undefined),
    commitSquashMerge: vi.fn().mockResolvedValue(undefined),
    abortMerge: vi.fn().mockResolvedValue(undefined),
    abortSquashMerge: vi.fn().mockResolvedValue(undefined),
    createTag: vi.fn().mockResolvedValue(undefined),
    deleteTag: vi.fn().mockResolvedValue(undefined),
    deleteLocalBranch: vi.fn().mockResolvedValue(undefined),
    resetBranchToCommit: vi.fn().mockResolvedValue(undefined),
    isAncestor: vi.fn().mockResolvedValue(true),
    remoteExists: vi.fn().mockResolvedValue(false),
    remoteBranchExists: vi.fn().mockResolvedValue(false),
    fetchRemote: vi.fn().mockResolvedValue(undefined),
    pullBranchWithoutCheckout: vi.fn().mockResolvedValue(undefined),
    ...overrides.git,
  };

  const configRepo: ConfigRepositoryPort = {
    getConfigPath: vi.fn().mockResolvedValue('/repo/.gfc.json'),
    exists: vi.fn(async () => savedConfig !== null),
    load: vi.fn(async () => savedConfig!),
    save: vi.fn(async (input: GfcConfigInput) => {
      savedConfig = ConfigSchema.parse(input);
      return '/repo/.gfc.json';
    }),
  };

  const stateRepo: StateRepositoryPort = {
    getStatePath: vi.fn().mockResolvedValue('/repo/.git/gfc-state'),
    exists: vi.fn(async () => savedState !== null),
    load: vi.fn(async () => savedState),
    save: vi.fn(async (input: FlowStateInput) => {
      savedState = FlowStateSchema.parse(input);
      return '/repo/.git/gfc-state';
    }),
    delete: vi.fn(async () => {
      savedState = null;
    }),
  };

  return {
    git,
    configRepo,
    stateRepo,
    getSavedState: () => savedState,
    setCurrentBranch: (branch: string) => {
      currentBranch = branch;
    },
  };
}

describe('FinishWorkUseCase branch deletion & error recovery', () => {
  it('verifies ancestry on target branch and force-deletes in oneflow', async () => {
    const { git, configRepo, stateRepo, getSavedState } = createStubs({});
    const useCase = new FinishWorkUseCase(git, configRepo, stateRepo);

    const response = await useCase.execute({ workType: 'feature' });

    expect(git.isAncestor).toHaveBeenCalledWith('feature/auth', 'main');
    expect(git.deleteLocalBranch).toHaveBeenCalledWith('feature/auth', {
      force: true,
    });
    expect(getSavedState()).toBeNull();
    expect(response).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'FEATURE_FINISH',
      currentBranch: 'main',
      deletedBranch: 'feature/auth',
      message:
        "Merged 'feature/auth' into 'main' and deleted local branch 'feature/auth'.",
    });
  });

  it('verifies ancestry on both main and develop before force-deleting gitflow release branch', async () => {
    const { git, configRepo, stateRepo } = createStubs({
      config: gitflowConfig,
      currentBranch: 'release/1.0.0',
    });
    const useCase = new FinishWorkUseCase(git, configRepo, stateRepo);

    const response = await useCase.execute({ workType: 'release' });

    expect(git.isAncestor).toHaveBeenCalledWith('release/1.0.0', 'main');
    expect(git.isAncestor).toHaveBeenCalledWith('release/1.0.0', 'develop');
    expect(git.deleteLocalBranch).toHaveBeenCalledWith('release/1.0.0', {
      force: true,
    });
    expect(response).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'RELEASE_FINISH',
      currentBranch: 'develop',
      createdTag: 'v1.0.0',
      deletedBranch: 'release/1.0.0',
    });
  });

  it('blocks deletion and persists pauseReason ERROR when ancestry check fails on any target, supporting status and abort', async () => {
    const isAncestor = vi.fn(async (_ancestor: string, descendant: string) => {
      return descendant !== 'develop';
    });
    const tagExists = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);

    const { git, configRepo, stateRepo, getSavedState } = createStubs({
      config: gitflowConfig,
      currentBranch: 'release/2.0.0',
      git: {
        isAncestor,
        tagExists,
      },
    });
    const finishUseCase = new FinishWorkUseCase(git, configRepo, stateRepo);

    await expect(
      finishUseCase.execute({ workType: 'release' }),
    ).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
      message:
        "Cannot delete local branch 'release/2.0.0': it is not fully merged into 'develop'.",
      recommendedAction: 'gfc continue --json',
    });

    expect(git.deleteLocalBranch).not.toHaveBeenCalled();
    expect(getSavedState()).toMatchObject({
      pendingAction: 'RELEASE_FINISH',
      pauseReason: 'ERROR',
      completedSteps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'CREATE_TAG', tagName: 'v2.0.0' },
        { type: 'MERGE', targetBranch: 'develop' },
      ],
      remainingSteps: [
        { type: 'DELETE_LOCAL_BRANCH', branch: 'release/2.0.0' },
      ],
    });

    const statusUseCase = new StatusUseCase(git, configRepo, stateRepo);
    const status = await statusUseCase.execute();
    expect(status.staleFlow).toBe(false);
    expect(status.recommendedAction).toBe('gfc continue --json');

    const abortUseCase = new AbortUseCase(git, stateRepo);
    const aborted = await abortUseCase.execute();
    expect(aborted).toMatchObject({
      status: 'SUCCESS',
      action: 'ABORT',
      abortedAction: 'RELEASE_FINISH',
      currentBranch: 'release/2.0.0',
      restoredBranches: ['main', 'develop'],
      removedTag: 'v2.0.0',
    });
    expect(getSavedState()).toBeNull();
  });

  it('fails pre-flight when release/hotfix tag already exists without mutating repository', async () => {
    const { git, configRepo, stateRepo, getSavedState } = createStubs({
      config: oneflowConfig,
      currentBranch: 'release/1.0.0',
      git: {
        tagExists: vi.fn().mockResolvedValue(true),
      },
    });
    const useCase = new FinishWorkUseCase(git, configRepo, stateRepo);

    await expect(
      useCase.execute({ workType: 'release' }),
    ).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
      message: "Tag 'v1.0.0' already exists.",
    });

    expect(git.checkout).not.toHaveBeenCalled();
    expect(git.mergeNoFf).not.toHaveBeenCalled();
    expect(git.mergeSquash).not.toHaveBeenCalled();
    expect(getSavedState()).toBeNull();
  });

  it('persists pauseReason ERROR when CREATE_TAG fails after merge and retries cleanly via ContinueUseCase', async () => {
    const createTag = vi
      .fn()
      .mockRejectedValueOnce(
        new AppError('GIT_COMMAND_FAILED', 'gpg signing failed'),
      )
      .mockResolvedValueOnce(undefined);

    const { git, configRepo, stateRepo, getSavedState } = createStubs({
      config: oneflowConfig,
      currentBranch: 'release/1.5.0',
      git: { createTag },
    });

    const finishUseCase = new FinishWorkUseCase(git, configRepo, stateRepo);
    await expect(
      finishUseCase.execute({ workType: 'release' }),
    ).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
      message: 'gpg signing failed',
      recommendedAction: 'gfc continue --json',
    });

    expect(getSavedState()).toMatchObject({
      pendingAction: 'RELEASE_FINISH',
      pauseReason: 'ERROR',
      completedSteps: [{ type: 'MERGE', targetBranch: 'main' }],
      remainingSteps: [
        { type: 'CREATE_TAG', tagName: 'v1.5.0' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'release/1.5.0' },
      ],
    });

    const statusUseCase = new StatusUseCase(git, configRepo, stateRepo);
    expect((await statusUseCase.execute()).staleFlow).toBe(false);

    const continueUseCase = new ContinueUseCase(git, stateRepo);
    const continued = await continueUseCase.execute();
    expect(continued).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'RELEASE_FINISH',
      currentBranch: 'main',
      createdTag: 'v1.5.0',
      deletedBranch: 'release/1.5.0',
      message:
        "Merged 'release/1.5.0' into 'main', created tag 'v1.5.0', and deleted local branch 'release/1.5.0'.",
    });
    expect(getSavedState()).toBeNull();
  });

  it('checks out last integrated target branch if HEAD is still on workBranch during continue deletion', async () => {
    const { git, stateRepo } = createStubs({
      config: oneflowConfig,
      currentBranch: 'feature/auth',
      initialState: {
        version: 1,
        pendingAction: 'FEATURE_FINISH',
        strategy: 'oneflow',
        workBranch: 'feature/auth',
        originalBranch: 'feature/auth',
        operation: 'MERGE',
        pauseReason: 'CONFLICT',
        snapshots: { main: 'sha-before' },
        completedSteps: [],
        remainingSteps: [
          { type: 'MERGE', targetBranch: 'main' },
          { type: 'DELETE_LOCAL_BRANCH', branch: 'feature/auth' },
        ],
      },
      git: {
        isMergeInProgress: vi.fn().mockResolvedValue(false),
        getBranchCommit: vi.fn().mockResolvedValue('sha-after-manual-commit'),
      },
    });

    const continueUseCase = new ContinueUseCase(git, stateRepo);
    const response = await continueUseCase.execute();

    expect(git.checkout).toHaveBeenCalledWith('main');
    expect(git.isAncestor).toHaveBeenCalledWith('feature/auth', 'main');
    expect(git.deleteLocalBranch).toHaveBeenCalledWith('feature/auth', {
      force: true,
    });
    expect(response).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      currentBranch: 'main',
      deletedBranch: 'feature/auth',
    });
  });

  it('does not persist flow state when step 0 fails and restores previousBranch', async () => {
    const { git, configRepo, stateRepo, getSavedState } = createStubs({
      git: {
        mergeNoFf: vi
          .fn()
          .mockRejectedValue(
            new AppError('GIT_COMMAND_FAILED', 'merge hook rejected'),
          ),
      },
    });

    const finishUseCase = new FinishWorkUseCase(git, configRepo, stateRepo);
    await expect(
      finishUseCase.execute({ workType: 'feature' }),
    ).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
      message: 'merge hook rejected',
    });

    expect(getSavedState()).toBeNull();
    expect(await git.getCurrentBranch()).toBe('feature/auth');
  });
});
