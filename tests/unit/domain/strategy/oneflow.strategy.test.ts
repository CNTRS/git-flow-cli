import { describe, expect, it } from 'bun:test';
import type { OneflowConfig } from '../../../../src/domain/config.model.js';
import { OneflowStrategy } from '../../../../src/domain/strategy/oneflow.strategy.js';

const baseConfig: OneflowConfig = {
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

describe('OneflowStrategy', () => {
  it('detects work types from configured prefixes', () => {
    const strategy = new OneflowStrategy(baseConfig);

    expect(strategy.detectWorkType('feature/ui')).toBe('feature');
    expect(strategy.detectWorkType('release/1.0.0')).toBe('release');
    expect(strategy.detectWorkType('hotfix/1.0.1')).toBe('hotfix');
    expect(strategy.detectWorkType('main')).toBeNull();
  });

  it('plans start branches from main for all work types', () => {
    const strategy = new OneflowStrategy(baseConfig);

    expect(strategy.planStart('feature', 'ui')).toEqual({
      workType: 'feature',
      baseBranch: 'main',
      branchName: 'feature/ui',
    });
    expect(strategy.planStart('release', '1.0.0')).toEqual({
      workType: 'release',
      baseBranch: 'main',
      branchName: 'release/1.0.0',
    });
    expect(strategy.planStart('hotfix', '1.0.1')).toEqual({
      workType: 'hotfix',
      baseBranch: 'main',
      branchName: 'hotfix/1.0.1',
    });
  });

  it('plans finish steps with tags only for release and hotfix', () => {
    const strategy = new OneflowStrategy(baseConfig);

    expect(strategy.planFinish('feature', 'feature/ui')).toEqual({
      pendingAction: 'FEATURE_FINISH',
      workType: 'feature',
      workBranch: 'feature/ui',
      targetBranches: ['main'],
      finalBranch: 'main',
      operation: 'MERGE',
      steps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'feature/ui' },
      ],
    });

    expect(strategy.planFinish('release', 'release/1.0.0')).toEqual({
      pendingAction: 'RELEASE_FINISH',
      workType: 'release',
      workBranch: 'release/1.0.0',
      targetBranches: ['main'],
      finalBranch: 'main',
      operation: 'MERGE',
      tagName: 'v1.0.0',
      steps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'CREATE_TAG', tagName: 'v1.0.0' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'release/1.0.0' },
      ],
    });

    expect(
      strategy.planFinish('hotfix', 'hotfix/1.0.1', { keepBranch: true }),
    ).toEqual({
      pendingAction: 'HOTFIX_FINISH',
      workType: 'hotfix',
      workBranch: 'hotfix/1.0.1',
      targetBranches: ['main'],
      finalBranch: 'main',
      operation: 'MERGE',
      tagName: 'v1.0.1',
      steps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'CREATE_TAG', tagName: 'v1.0.1' },
      ],
    });
  });

  it('supports SQUASH across feature, release, and hotfix with --no-squash override', () => {
    const squashStrategy = new OneflowStrategy({
      ...baseConfig,
      squashOnFinish: true,
    });

    expect(squashStrategy.planFinish('feature', 'feature/ui').operation).toBe(
      'SQUASH',
    );
    expect(
      squashStrategy.planFinish('release', 'release/1.0.0').operation,
    ).toBe('SQUASH');
    expect(squashStrategy.planFinish('hotfix', 'hotfix/1.0.1').operation).toBe(
      'SQUASH',
    );
    expect(
      squashStrategy.planFinish('release', 'release/1.0.0', { squash: false })
        .operation,
    ).toBe('MERGE');
  });

  it('throws BRANCH_TYPE_MISMATCH with recommendedAction on mismatch', () => {
    const strategy = new OneflowStrategy(baseConfig);

    expect(() => strategy.planFinish('feature', 'release/1.0.0')).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
        recommendedAction: 'gfc release finish --json',
      }),
    );
  });

  it('plans sync from main for feature, release, and hotfix branches', () => {
    const strategy = new OneflowStrategy(baseConfig);

    expect(strategy.planSync('feature/ui')).toEqual({
      pendingAction: 'SYNC',
      workType: 'feature',
      workBranch: 'feature/ui',
      sourceBranch: 'main',
      steps: [
        {
          type: 'MERGE',
          targetBranch: 'feature/ui',
          sourceBranch: 'main',
        },
      ],
    });

    expect(strategy.planSync('release/1.0.0')).toEqual({
      pendingAction: 'SYNC',
      workType: 'release',
      workBranch: 'release/1.0.0',
      sourceBranch: 'main',
      steps: [
        {
          type: 'MERGE',
          targetBranch: 'release/1.0.0',
          sourceBranch: 'main',
        },
      ],
    });

    expect(strategy.planSync('hotfix/1.0.1')).toEqual({
      pendingAction: 'SYNC',
      workType: 'hotfix',
      workBranch: 'hotfix/1.0.1',
      sourceBranch: 'main',
      steps: [
        {
          type: 'MERGE',
          targetBranch: 'hotfix/1.0.1',
          sourceBranch: 'main',
        },
      ],
    });

    expect(() => strategy.planSync('main')).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
      }),
    );
  });
});
