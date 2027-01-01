import { describe, expect, it } from 'bun:test';
import { GitflowStrategy } from '../../../../src/domain/strategy/gitflow.strategy.js';
import { OneflowStrategy } from '../../../../src/domain/strategy/oneflow.strategy.js';
import { createStrategy } from '../../../../src/domain/strategy/strategy.factory.js';
import { TrunkStrategy } from '../../../../src/domain/strategy/trunk.strategy.js';

describe('createStrategy', () => {
  it('returns the matching strategy instance for each config type', () => {
    expect(
      createStrategy({
        version: 1,
        strategy: 'trunk',
        mainBranch: 'main',
        prefixes: { feature: 'feature/', hotfix: 'hotfix/' },
        deleteBranchOnFinish: true,
        squashOnFinish: false,
      }),
    ).toBeInstanceOf(TrunkStrategy);

    expect(
      createStrategy({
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
      }),
    ).toBeInstanceOf(GitflowStrategy);

    expect(
      createStrategy({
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
      }),
    ).toBeInstanceOf(OneflowStrategy);
  });
});
