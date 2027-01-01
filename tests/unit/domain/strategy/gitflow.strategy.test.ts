import { describe, expect, it } from 'bun:test';
import type { GitflowConfig } from '../../../../src/domain/config.model.js';
import { GitflowStrategy } from '../../../../src/domain/strategy/gitflow.strategy.js';

const baseConfig: GitflowConfig = {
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

describe('GitflowStrategy', () => {
  it('detects work types from configured prefixes', () => {
    const strategy = new GitflowStrategy(baseConfig);

    expect(strategy.detectWorkType('feature/auth')).toBe('feature');
    expect(strategy.detectWorkType('release/1.0.0')).toBe('release');
    expect(strategy.detectWorkType('hotfix/1.0.1')).toBe('hotfix');
    expect(strategy.detectWorkType('main')).toBeNull();
    expect(strategy.detectWorkType('develop')).toBeNull();
  });

  it('plans start base branches according to Gitflow rules', () => {
    const strategy = new GitflowStrategy(baseConfig);

    expect(strategy.planStart('feature', 'login')).toEqual({
      workType: 'feature',
      baseBranch: 'develop',
      branchName: 'feature/login',
    });
    expect(strategy.planStart('release', '1.0.0')).toEqual({
      workType: 'release',
      baseBranch: 'develop',
      branchName: 'release/1.0.0',
    });
    expect(strategy.planStart('hotfix', '1.0.1')).toEqual({
      workType: 'hotfix',
      baseBranch: 'main',
      branchName: 'hotfix/1.0.1',
    });
  });

  it('plans feature finish into develop without tag', () => {
    const strategy = new GitflowStrategy(baseConfig);

    expect(strategy.planFinish('feature', 'feature/login')).toEqual({
      pendingAction: 'FEATURE_FINISH',
      workType: 'feature',
      workBranch: 'feature/login',
      targetBranches: ['develop'],
      finalBranch: 'develop',
      operation: 'MERGE',
      steps: [
        { type: 'MERGE', targetBranch: 'develop' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'feature/login' },
      ],
    });
  });

  it('plans release and hotfix finish with double merge and version tag', () => {
    const strategy = new GitflowStrategy({
      ...baseConfig,
      versionTagPrefix: 'rel-',
    });

    expect(strategy.planFinish('release', 'release/2.1.0')).toEqual({
      pendingAction: 'RELEASE_FINISH',
      workType: 'release',
      workBranch: 'release/2.1.0',
      targetBranches: ['main', 'develop'],
      finalBranch: 'develop',
      operation: 'MERGE',
      tagName: 'rel-2.1.0',
      steps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'CREATE_TAG', tagName: 'rel-2.1.0' },
        { type: 'MERGE', targetBranch: 'develop' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'release/2.1.0' },
      ],
    });

    expect(
      strategy.planFinish('hotfix', 'hotfix/1.2.1', { keepBranch: true }),
    ).toEqual({
      pendingAction: 'HOTFIX_FINISH',
      workType: 'hotfix',
      workBranch: 'hotfix/1.2.1',
      targetBranches: ['main', 'develop'],
      finalBranch: 'develop',
      operation: 'MERGE',
      tagName: 'rel-1.2.1',
      steps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'CREATE_TAG', tagName: 'rel-1.2.1' },
        { type: 'MERGE', targetBranch: 'develop' },
      ],
    });

    const keepByConfig = new GitflowStrategy({
      ...baseConfig,
      deleteBranchOnFinish: false,
    });
    expect(keepByConfig.planFinish('release', 'release/1.0.0').steps).toEqual([
      { type: 'MERGE', targetBranch: 'main' },
      { type: 'CREATE_TAG', tagName: 'v1.0.0' },
      { type: 'MERGE', targetBranch: 'develop' },
    ]);
  });

  it('supports squash on feature but preserves MERGE on release/hotfix and rejects explicit --squash', () => {
    const squashStrategy = new GitflowStrategy({
      ...baseConfig,
      squashOnFinish: true,
    });

    expect(
      squashStrategy.planFinish('feature', 'feature/login').operation,
    ).toBe('SQUASH');
    expect(
      squashStrategy.planFinish('feature', 'feature/login', { squash: false })
        .operation,
    ).toBe('MERGE');

    // Default squashOnFinish: true is ignored on release and hotfix to preserve main <-> develop merge-base
    expect(
      squashStrategy.planFinish('release', 'release/1.0.0').operation,
    ).toBe('MERGE');
    expect(squashStrategy.planFinish('hotfix', 'hotfix/1.0.1').operation).toBe(
      'MERGE',
    );

    // Explicit --squash on release or hotfix fails fast with UNSUPPORTED_WORK_TYPE
    expect(() =>
      squashStrategy.planFinish('release', 'release/1.0.0', { squash: true }),
    ).toThrowError(
      expect.objectContaining({
        code: 'UNSUPPORTED_WORK_TYPE',
        recommendedAction: 'gfc release finish --json',
      }),
    );
    expect(() =>
      squashStrategy.planFinish('hotfix', 'hotfix/1.0.1', { squash: true }),
    ).toThrowError(
      expect.objectContaining({
        code: 'UNSUPPORTED_WORK_TYPE',
        recommendedAction: 'gfc hotfix finish --json',
      }),
    );
  });

  it('throws BRANCH_TYPE_MISMATCH with recommendedAction on mismatch', () => {
    const strategy = new GitflowStrategy(baseConfig);

    expect(() => strategy.planFinish('release', 'feature/login')).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
        recommendedAction: 'gfc feature finish --json',
      }),
    );
    expect(() => strategy.planFinish('hotfix', 'develop')).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
      }),
    );
  });

  it('plans sync from develop for feature and from main for release and hotfix', () => {
    const strategy = new GitflowStrategy(baseConfig);

    expect(strategy.planSync('feature/login')).toEqual({
      pendingAction: 'SYNC',
      workType: 'feature',
      workBranch: 'feature/login',
      sourceBranch: 'develop',
      steps: [
        {
          type: 'MERGE',
          targetBranch: 'feature/login',
          sourceBranch: 'develop',
        },
      ],
    });

    expect(strategy.planSync('release/1.2.0')).toEqual({
      pendingAction: 'SYNC',
      workType: 'release',
      workBranch: 'release/1.2.0',
      sourceBranch: 'main',
      steps: [
        {
          type: 'MERGE',
          targetBranch: 'release/1.2.0',
          sourceBranch: 'main',
        },
      ],
    });

    expect(strategy.planSync('hotfix/1.2.1')).toEqual({
      pendingAction: 'SYNC',
      workType: 'hotfix',
      workBranch: 'hotfix/1.2.1',
      sourceBranch: 'main',
      steps: [
        {
          type: 'MERGE',
          targetBranch: 'hotfix/1.2.1',
          sourceBranch: 'main',
        },
      ],
    });

    expect(() => strategy.planSync('main')).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
      }),
    );
    expect(() => strategy.planSync('develop')).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
      }),
    );
  });
});
