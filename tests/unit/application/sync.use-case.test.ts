import { describe, expect, it, vi } from 'bun:test';
import { AbortUseCase } from '../../../src/application/abort.use-case.js';
import { ContinueUseCase } from '../../../src/application/continue.use-case.js';
import type { ConfigRepositoryPort } from '../../../src/application/ports/config.repository.port.js';
import type { GitPort } from '../../../src/application/ports/git.port.js';
import type { StateRepositoryPort } from '../../../src/application/ports/state.repository.port.js';
import { SyncUseCase } from '../../../src/application/sync.use-case.js';
import type { GfcConfig } from '../../../src/domain/config.model.js';
import type {
  FlowState,
  FlowStateInput,
} from '../../../src/domain/flow-state.model.js';
import { FlowStateSchema } from '../../../src/domain/flow-state.model.js';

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
}) {
  let savedState: FlowState | null = overrides.initialState ?? null;

  const git: GitPort = {
    isGitRepo: vi.fn().mockResolvedValue(true),
    getRepoRoot: vi.fn().mockResolvedValue('/repo'),
    getGitPath: vi.fn().mockResolvedValue('/repo/.git/gfc-state'),
    getCurrentBranch: vi.fn().mockResolvedValue('release/1.2.0'),
    isValidBranchName: vi.fn().mockResolvedValue(true),
    branchExists: vi.fn().mockResolvedValue(true),
    tagExists: vi.fn().mockResolvedValue(false),
    isWorkingTreeClean: vi.fn().mockResolvedValue(true),
    hasStagedChanges: vi.fn().mockResolvedValue(false),
    getBranchCommit: vi.fn().mockResolvedValue('sha-initial'),
    getBranchCommitMessages: vi.fn().mockResolvedValue([]),
    isMergeInProgress: vi.fn().mockResolvedValue(false),
    isSquashMergeInProgress: vi.fn().mockResolvedValue(false),
    getConflictedFiles: vi.fn().mockResolvedValue([]),
    checkout: vi.fn().mockResolvedValue(undefined),
    createAndCheckoutBranch: vi.fn().mockResolvedValue(undefined),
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
    isAncestor: vi.fn().mockResolvedValue(false),
    remoteExists: vi.fn().mockResolvedValue(true),
    remoteBranchExists: vi.fn().mockResolvedValue(false),
    fetchRemote: vi.fn().mockResolvedValue(undefined),
    pullBranchWithoutCheckout: vi.fn().mockResolvedValue(undefined),
    ...overrides.git,
  };

  const configRepo: ConfigRepositoryPort = {
    getConfigPath: vi.fn().mockResolvedValue('/repo/.gfc.json'),
    exists: vi.fn().mockResolvedValue(true),
    load: vi.fn().mockResolvedValue(overrides.config ?? gitflowConfig),
    save: vi.fn().mockResolvedValue('/repo/.gfc.json'),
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

  return { git, configRepo, stateRepo, getSavedState: () => savedState };
}

describe('SyncUseCase', () => {
  it('returns upToDate fast-path without invoking merge when sourceBranch is already an ancestor', async () => {
    const { git, configRepo, stateRepo } = createStubs({
      git: {
        isAncestor: vi.fn().mockResolvedValue(true),
      },
    });

    const useCase = new SyncUseCase(git, configRepo, stateRepo);
    const response = await useCase.execute();

    expect(response).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      strategy: 'gitflow',
      workType: 'release',
      sourceBranch: 'main',
      currentBranch: 'release/1.2.0',
      pulledCurrentBranch: false,
      pulledSourceBranch: false,
      upToDate: true,
      message: "Branch 'release/1.2.0' is already up to date with 'main'.",
    });
    expect(git.mergeNoFf).not.toHaveBeenCalled();
    expect(git.checkout).not.toHaveBeenCalled();
  });

  it('syncs gitflow release branch from main (not develop) without redundant checkout', async () => {
    const { git, configRepo, stateRepo } = createStubs({});

    const useCase = new SyncUseCase(git, configRepo, stateRepo);
    const response = await useCase.execute();

    expect(response).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      strategy: 'gitflow',
      workType: 'release',
      sourceBranch: 'main',
      currentBranch: 'release/1.2.0',
      pulledCurrentBranch: false,
      pulledSourceBranch: false,
      upToDate: false,
      message: "Synced 'release/1.2.0' with changes from 'main'.",
    });
    expect(git.checkout).not.toHaveBeenCalled();
    expect(git.mergeNoFf).toHaveBeenCalledWith('main');
  });

  it('executes --pull and --pull-source chaining remote current branch before source branch', async () => {
    const { git, configRepo, stateRepo } = createStubs({
      git: {
        getCurrentBranch: vi.fn().mockResolvedValue('feature/payments'),
        remoteBranchExists: vi.fn().mockResolvedValue(true),
        isAncestor: vi.fn().mockResolvedValue(false),
      },
    });

    const useCase = new SyncUseCase(git, configRepo, stateRepo);
    const response = await useCase.execute({ pull: true, pullSource: true });

    expect(response).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      workType: 'feature',
      sourceBranch: 'develop',
      currentBranch: 'feature/payments',
      pulledCurrentBranch: true,
      pulledSourceBranch: true,
      upToDate: false,
    });
    expect(git.pullBranchWithoutCheckout).toHaveBeenCalledWith(
      'origin',
      'develop',
    );
    expect(git.fetchRemote).toHaveBeenCalledWith('origin');
    expect(git.mergeNoFf).toHaveBeenNthCalledWith(1, 'origin/feature/payments');
    expect(git.mergeNoFf).toHaveBeenNthCalledWith(2, 'develop');
  });

  it('persists SYNC state on conflict and supports both continue and abort rollback', async () => {
    const { git, configRepo, stateRepo, getSavedState } = createStubs({
      git: {
        getCurrentBranch: vi.fn().mockResolvedValue('feature/payments'),
        getBranchCommit: vi.fn().mockResolvedValue('sha-before-sync'),
        mergeNoFf: vi.fn().mockResolvedValue({
          status: 'CONFLICT',
          conflictedFiles: ['src/billing.ts'],
        }),
      },
    });

    const syncUseCase = new SyncUseCase(git, configRepo, stateRepo);
    const conflict = await syncUseCase.execute();

    expect(conflict).toEqual({
      status: 'CONFLICT',
      exitCode: 2,
      action: 'SYNC',
      pendingStateFile: '.git/gfc-state',
      conflictedFiles: ['src/billing.ts'],
      completedSteps: [],
      remainingSteps: ['MERGE:develop->feature/payments'],
      message:
        "Merge conflicts detected while syncing 'develop' into 'feature/payments'. Resolve conflicts, stage files, and run 'gfc continue --json'.",
      recommendedAction: 'gfc continue --json',
    });
    expect(getSavedState()?.snapshots).toEqual({
      'feature/payments': 'sha-before-sync',
    });

    // Resume via ContinueUseCase after conflict resolution
    git.isMergeInProgress = vi.fn().mockResolvedValue(true);
    git.getConflictedFiles = vi.fn().mockResolvedValue([]);

    const continueUseCase = new ContinueUseCase(git, stateRepo);
    const continued = await continueUseCase.execute();
    expect(continued).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      currentBranch: 'feature/payments',
      sourceBranch: 'develop',
      message: "Synced 'feature/payments' with changes from 'develop'.",
    });
    expect(getSavedState()).toBeNull();

    // Trigger another conflict and verify AbortUseCase restores workBranch snapshot
    await syncUseCase.execute();
    const abortUseCase = new AbortUseCase(git, stateRepo);
    const aborted = await abortUseCase.execute();

    expect(aborted).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'ABORT',
      abortedAction: 'SYNC',
      currentBranch: 'feature/payments',
      restoredBranches: ['feature/payments'],
    });
    expect(git.resetBranchToCommit).toHaveBeenCalledWith(
      'feature/payments',
      'sha-before-sync',
    );
  });

  it('fails cleanly when --pull or --pull-source is used without an origin remote', async () => {
    const { git, configRepo, stateRepo } = createStubs({
      git: {
        remoteExists: vi.fn().mockResolvedValue(false),
      },
    });

    const useCase = new SyncUseCase(git, configRepo, stateRepo);
    await expect(useCase.execute({ pull: true })).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
      message: "Remote 'origin' is not configured.",
    });
  });
});
