import { describe, expect, it } from 'bun:test';
import type { TrunkConfig } from '../../../../src/domain/config.model.js';
import { TrunkStrategy } from '../../../../src/domain/strategy/trunk.strategy.js';

const baseConfig: TrunkConfig = {
  version: 1,
  strategy: 'trunk',
  mainBranch: 'main',
  prefixes: {
    feature: 'feature/',
    hotfix: 'hotfix/',
  },
  deleteBranchOnFinish: true,
  squashOnFinish: false,
};

describe('TrunkStrategy', () => {
  it('detects work types from configured prefixes', () => {
    const strategy = new TrunkStrategy(baseConfig);

    expect(strategy.detectWorkType('feature/auth-jwt')).toBe('feature');
    expect(strategy.detectWorkType('hotfix/1.2.1')).toBe('hotfix');
    expect(strategy.detectWorkType('main')).toBeNull();
    expect(strategy.detectWorkType('release/1.0.0')).toBeNull();
  });

  it('plans start branches from main and rejects release', () => {
    const strategy = new TrunkStrategy(baseConfig);

    expect(strategy.planStart('feature', 'auth-jwt')).toEqual({
      workType: 'feature',
      baseBranch: 'main',
      branchName: 'feature/auth-jwt',
    });
    expect(strategy.planStart('hotfix', '1.0.1')).toEqual({
      workType: 'hotfix',
      baseBranch: 'main',
      branchName: 'hotfix/1.0.1',
    });

    expect(() => strategy.planStart('release', '1.0.0')).toThrowError(
      expect.objectContaining({
        code: 'UNSUPPORTED_WORK_TYPE',
      }),
    );
  });

  it('plans finish steps with and without branch deletion', () => {
    const strategy = new TrunkStrategy(baseConfig);

    expect(strategy.planFinish('feature', 'feature/auth-jwt')).toEqual({
      pendingAction: 'FEATURE_FINISH',
      workType: 'feature',
      workBranch: 'feature/auth-jwt',
      targetBranches: ['main'],
      finalBranch: 'main',
      operation: 'MERGE',
      steps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'feature/auth-jwt' },
      ],
    });

    expect(
      strategy.planFinish('feature', 'feature/auth-jwt', { keepBranch: true })
        .steps,
    ).toEqual([{ type: 'MERGE', targetBranch: 'main' }]);

    const keepByConfig = new TrunkStrategy({
      ...baseConfig,
      deleteBranchOnFinish: false,
    });
    expect(keepByConfig.planFinish('hotfix', 'hotfix/1.0.1').steps).toEqual([
      { type: 'MERGE', targetBranch: 'main' },
    ]);
  });

  it('resolves SQUASH vs MERGE operation from config, CLI overrides, and validates message', () => {
    const defaultMerge = new TrunkStrategy(baseConfig);
    expect(
      defaultMerge.planFinish('feature', 'feature/auth-jwt', { squash: true })
        .operation,
    ).toBe('SQUASH');
    expect(
      defaultMerge.planFinish('hotfix', 'hotfix/1.0.1', {
        squash: true,
        message: 'fix(auth): token leak',
      }).operation,
    ).toBe('SQUASH');

    const defaultSquash = new TrunkStrategy({
      ...baseConfig,
      squashOnFinish: true,
    });
    expect(
      defaultSquash.planFinish('feature', 'feature/auth-jwt').operation,
    ).toBe('SQUASH');
    expect(defaultSquash.planFinish('hotfix', 'hotfix/1.0.1').operation).toBe(
      'SQUASH',
    );
    expect(
      defaultSquash.planFinish('feature', 'feature/auth-jwt', { squash: false })
        .operation,
    ).toBe('MERGE');

    expect(() =>
      defaultMerge.planFinish('feature', 'feature/auth-jwt', {
        message: 'feat: without squash',
      }),
    ).toThrowError(
      expect.objectContaining({
        code: 'MISSING_REQUIRED_ARGUMENT',
      }),
    );

    expect(() =>
      defaultMerge.planFinish('feature', 'feature/auth-jwt', {
        squash: true,
        message: '   ',
      }),
    ).toThrowError(
      expect.objectContaining({
        code: 'MISSING_REQUIRED_ARGUMENT',
      }),
    );
  });

  it('throws BRANCH_TYPE_MISMATCH with recommendedAction when finishing wrong branch type', () => {
    const strategy = new TrunkStrategy(baseConfig);

    expect(() =>
      strategy.planFinish('hotfix', 'feature/auth-jwt'),
    ).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
        recommendedAction: 'gfc feature finish --json',
      }),
    );
    expect(() => strategy.planFinish('feature', 'main')).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
      }),
    );
    expect(() => strategy.planFinish('release', 'feature/x')).toThrowError(
      expect.objectContaining({
        code: 'UNSUPPORTED_WORK_TYPE',
      }),
    );
  });

  it('plans sync from main for feature and hotfix and rejects base/unknown branches', () => {
    const strategy = new TrunkStrategy(baseConfig);

    expect(strategy.planSync('feature/auth-jwt')).toEqual({
      pendingAction: 'SYNC',
      workType: 'feature',
      workBranch: 'feature/auth-jwt',
      sourceBranch: 'main',
      steps: [
        {
          type: 'MERGE',
          targetBranch: 'feature/auth-jwt',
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
    expect(() => strategy.planSync('release/1.0.0')).toThrowError(
      expect.objectContaining({
        code: 'BRANCH_TYPE_MISMATCH',
      }),
    );
  });
});
