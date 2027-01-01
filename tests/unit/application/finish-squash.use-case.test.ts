import { describe, expect, it, vi } from 'bun:test';
import { AbortUseCase } from '../../../src/application/abort.use-case.js';
import { ContinueUseCase } from '../../../src/application/continue.use-case.js';
import { FinishWorkUseCase } from '../../../src/application/finish-work.use-case.js';
import { InitUseCase } from '../../../src/application/init.use-case.js';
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

function createStubs(overrides: {
  git?: Partial<GitPort>;
  config?: GfcConfig;
  initialState?: FlowState | null;
}) {
  let savedState: FlowState | null = overrides.initialState ?? null;
  let savedConfig: GfcConfig | null = overrides.config ?? oneflowConfig;
  let currentBranch = 'feature/auth';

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
    getBranchCommit: vi.fn().mockResolvedValue('sha-main-before'),
    getBranchCommitMessages: vi
      .fn()
      .mockResolvedValue([
        { subject: 'feat(auth): add jwt signer', body: 'Supports RS256' },
      ]),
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
    isAncestor: vi.fn().mockResolvedValue(false),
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
    getSavedConfig: () => savedConfig,
    setCurrentBranch: (branch: string) => {
      currentBranch = branch;
    },
  };
}

describe('SQUASH finish application lifecycle', () => {
  it('preserves full original commit message on single-commit squash finish and force-deletes branch', async () => {
    const { git, configRepo, stateRepo } = createStubs({});
    const useCase = new FinishWorkUseCase(git, configRepo, stateRepo);

    const response = await useCase.execute({
      workType: 'feature',
      squash: true,
    });

    expect(git.getBranchCommitMessages).toHaveBeenCalledWith(
      'main',
      'feature/auth',
    );
    expect(git.mergeSquash).toHaveBeenCalledWith(
      'feature/auth',
      'feat(auth): add jwt signer\n\nSupports RS256',
    );
    expect(git.deleteLocalBranch).toHaveBeenCalledWith('feature/auth', {
      force: true,
    });
    expect(response).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'FEATURE_FINISH',
      currentBranch: 'main',
      deletedBranch: 'feature/auth',
      message:
        "Squashed and merged 'feature/auth' into 'main' and deleted local branch 'feature/auth'.",
    });
  });

  it('builds clean multi-commit default message and supports explicit -m message + tags in oneflow', async () => {
    const { git, configRepo, stateRepo, setCurrentBranch } = createStubs({
      git: {
        getBranchCommitMessages: vi.fn().mockResolvedValue([
          { subject: 'feat: step 1', body: '' },
          { subject: 'fix: review comment', body: '' },
        ]),
      },
    });
    const useCase = new FinishWorkUseCase(git, configRepo, stateRepo);

    await useCase.execute({ workType: 'feature', squash: true });
    expect(git.mergeSquash).toHaveBeenCalledWith(
      'feature/auth',
      "Squash merge branch 'feature/auth' into 'main'\n\n* feat: step 1\n* fix: review comment",
    );

    // Explicit -m on oneflow release finish --squash skips git log message build and tags squashed commit
    setCurrentBranch('release/1.2.0');
    const releaseRes = await useCase.execute({
      workType: 'release',
      squash: true,
      message: 'chore(release): v1.2.0',
    });

    expect(git.mergeSquash).toHaveBeenLastCalledWith(
      'release/1.2.0',
      'chore(release): v1.2.0',
    );
    expect(git.createTag).toHaveBeenCalledWith('v1.2.0');
    expect(git.deleteLocalBranch).toHaveBeenLastCalledWith('release/1.2.0', {
      force: true,
    });
    expect(releaseRes).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'RELEASE_FINISH',
      currentBranch: 'main',
      createdTag: 'v1.2.0',
      deletedBranch: 'release/1.2.0',
      message:
        "Squashed and merged 'release/1.2.0' into 'main', created tag 'v1.2.0', and deleted local branch 'release/1.2.0'.",
    });
  });

  it('restores originalBranch cleanly when step-0 mergeSquash fails with GIT_COMMAND_FAILED (e.g. hook failure)', async () => {
    const { git, configRepo, stateRepo } = createStubs({
      git: {
        mergeSquash: vi
          .fn()
          .mockRejectedValue(
            new AppError('GIT_COMMAND_FAILED', 'commit-msg hook failed'),
          ),
      },
    });
    const useCase = new FinishWorkUseCase(git, configRepo, stateRepo);

    await expect(
      useCase.execute({
        workType: 'feature',
        squash: true,
        message: 'bad msg',
      }),
    ).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
    });

    expect(await git.getCurrentBranch()).toBe('feature/auth');
  });

  it('handles squash conflict, status, continue with persisted commitMessage, and abort rollback', async () => {
    const { git, configRepo, stateRepo, getSavedState, setCurrentBranch } =
      createStubs({
        git: {
          mergeSquash: vi.fn().mockResolvedValue({
            status: 'CONFLICT',
            conflictedFiles: ['src/auth.ts'],
          }),
        },
      });

    const finishUseCase = new FinishWorkUseCase(git, configRepo, stateRepo);
    const conflictRes = await finishUseCase.execute({
      workType: 'feature',
      squash: true,
      message: 'feat(auth): custom squash title',
    });

    expect(conflictRes).toEqual({
      status: 'CONFLICT',
      exitCode: 2,
      action: 'FEATURE_FINISH',
      pendingStateFile: '.git/gfc-state',
      conflictedFiles: ['src/auth.ts'],
      completedSteps: [],
      remainingSteps: ['SQUASH:main', 'DELETE_LOCAL_BRANCH:feature/auth'],
      message:
        "Merge conflicts detected while squashing into 'main'. Resolve conflicts, stage files, and run 'gfc continue --json'.",
      recommendedAction: 'gfc continue --json',
    });
    expect(getSavedState()?.operation).toBe('SQUASH');
    expect(getSavedState()?.commitMessage).toBe(
      'feat(auth): custom squash title',
    );

    // While conflict is active (SQUASH_MSG exists + conflictedFiles > 0), status is NOT stale
    git.isSquashMergeInProgress = vi.fn().mockResolvedValue(true);
    git.getConflictedFiles = vi.fn().mockResolvedValue(['src/auth.ts']);

    const statusUseCase = new StatusUseCase(git, configRepo, stateRepo);
    const activeStatus = await statusUseCase.execute();
    expect(activeStatus.staleFlow).toBe(false);
    expect(activeStatus.recommendedAction).toBe('gfc continue --json');
    expect(activeStatus.pendingFlow?.remainingSteps).toEqual([
      'SQUASH:main',
      'DELETE_LOCAL_BRANCH:feature/auth',
    ]);

    // Continue while conflicts remain -> re-emits CONFLICT
    const continueUseCase = new ContinueUseCase(git, stateRepo);
    const stillConflicted = await continueUseCase.execute();
    expect(stillConflicted.exitCode).toBe(2);
    expect(git.commitSquashMerge).not.toHaveBeenCalled();

    // Resolve and stage -> continue commits using persisted commitMessage and force-deletes branch
    git.getConflictedFiles = vi.fn().mockResolvedValue([]);
    git.hasStagedChanges = vi.fn().mockResolvedValue(true);

    const completed = await continueUseCase.execute();
    expect(git.commitSquashMerge).toHaveBeenCalledWith(
      'feat(auth): custom squash title',
    );
    expect(git.deleteLocalBranch).toHaveBeenCalledWith('feature/auth', {
      force: true,
    });
    expect(completed).toEqual({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'FEATURE_FINISH',
      currentBranch: 'main',
      deletedBranch: 'feature/auth',
      message:
        "Squashed and merged 'feature/auth' into 'main' and deleted local branch 'feature/auth'.",
    });

    // Trigger conflict again on a new feature branch and abort -> runs abortSquashMerge + resets snapshot + restores branch
    setCurrentBranch('feature/retry');
    await finishUseCase.execute({
      workType: 'feature',
      squash: true,
      message: 'feat(auth): retry',
    });
    git.isSquashMergeInProgress = vi.fn().mockResolvedValue(true);

    const abortUseCase = new AbortUseCase(git, stateRepo);
    const aborted = await abortUseCase.execute();
    expect(git.abortSquashMerge).toHaveBeenCalled();
    expect(git.abortMerge).not.toHaveBeenCalled();
    expect(git.resetBranchToCommit).toHaveBeenCalledWith(
      'main',
      'sha-main-before',
    );
    expect(aborted.currentBranch).toBe('feature/retry');
  });

  it('prevents branch data loss (STALE_FLOW_STATE) when user manually ran git reset HEAD leaving orphan SQUASH_MSG, and reconciles manual IDE commits', async () => {
    const initialSquashState: FlowState = {
      version: 1,
      pendingAction: 'FEATURE_FINISH',
      strategy: 'oneflow',
      workBranch: 'feature/auth',
      originalBranch: 'feature/auth',
      operation: 'SQUASH',
      commitMessage: 'feat: auth',
      snapshots: { main: 'sha-main-before' },
      completedSteps: [],
      remainingSteps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'feature/auth' },
      ],
    };

    // Case 1: Orphan SQUASH_MSG with 0 conflicts, 0 staged changes, and unchanged SHA (manual git reset HEAD && git checkout -- .)
    const { git, configRepo, stateRepo } = createStubs({
      initialState: initialSquashState,
      git: {
        isSquashMergeInProgress: vi.fn().mockResolvedValue(true),
        getConflictedFiles: vi.fn().mockResolvedValue([]),
        hasStagedChanges: vi.fn().mockResolvedValue(false),
        getBranchCommit: vi.fn().mockResolvedValue('sha-main-before'),
      },
    });

    const statusUseCase = new StatusUseCase(git, configRepo, stateRepo);
    const staleStatus = await statusUseCase.execute();
    expect(staleStatus.staleFlow).toBe(true);
    expect(staleStatus.recommendedAction).toBe('gfc abort --json');

    const continueUseCase = new ContinueUseCase(git, stateRepo);
    await expect(continueUseCase.execute()).rejects.toMatchObject({
      code: 'STALE_FLOW_STATE',
      recommendedAction: 'gfc abort --json',
    });
    expect(git.deleteLocalBranch).not.toHaveBeenCalled();

    // Case 2: User resolved conflict and clicked "Commit" in IDE (SQUASH_MSG gone, main SHA advanced!)
    git.isSquashMergeInProgress = vi.fn().mockResolvedValue(false);
    git.getBranchCommit = vi
      .fn()
      .mockResolvedValue('sha-main-after-ide-commit');

    const ideStatus = await statusUseCase.execute();
    expect(ideStatus.staleFlow).toBe(false);
    expect(ideStatus.recommendedAction).toBe('gfc continue --json');

    const resumed = await continueUseCase.execute();
    expect(resumed.status).toBe('SUCCESS');
    expect(git.commitSquashMerge).not.toHaveBeenCalled();
    expect(git.deleteLocalBranch).toHaveBeenCalledWith('feature/auth', {
      force: true,
    });
  });

  it('persists squashOnFinish via InitUseCase', async () => {
    const { git, configRepo, getSavedConfig } = createStubs({});
    const initUseCase = new InitUseCase(git, configRepo);

    await initUseCase.execute({ strategy: 'trunk', squash: true });
    expect(getSavedConfig()).toMatchObject({
      strategy: 'trunk',
      squashOnFinish: true,
    });

    await initUseCase.execute({ strategy: 'oneflow' });
    expect(getSavedConfig()).toMatchObject({
      strategy: 'oneflow',
      squashOnFinish: false,
    });
  });
});
