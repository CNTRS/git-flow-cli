import { describe, expect, it } from 'bun:test';
import { z } from 'zod';
import {
  ConfigSchema,
  GitflowConfigSchema,
  OneflowConfigSchema,
  TrunkConfigSchema,
} from '../../../src/domain/config.model.js';

describe('ConfigSchema', () => {
  it('parses minimal trunk config and applies defaults', () => {
    const parsed = ConfigSchema.parse({
      version: 1,
      strategy: 'trunk',
      mainBranch: 'main',
    });

    expect(parsed).toEqual({
      version: 1,
      strategy: 'trunk',
      mainBranch: 'main',
      prefixes: {
        feature: 'feature/',
        hotfix: 'hotfix/',
      },
      deleteBranchOnFinish: true,
      squashOnFinish: false,
    });
  });

  it('parses full trunk config', () => {
    const parsed = TrunkConfigSchema.parse({
      version: 1,
      strategy: 'trunk',
      mainBranch: 'master',
      prefixes: {
        feature: 'feat/',
        hotfix: 'fix/',
      },
      deleteBranchOnFinish: false,
      squashOnFinish: true,
    });

    expect(parsed.mainBranch).toBe('master');
    expect(parsed.prefixes.feature).toBe('feat/');
    expect(parsed.deleteBranchOnFinish).toBe(false);
    expect(parsed.squashOnFinish).toBe(true);
  });

  it('parses minimal gitflow config and applies defaults', () => {
    const parsed = ConfigSchema.parse({
      version: 1,
      strategy: 'gitflow',
      mainBranch: 'main',
      developBranch: 'develop',
    });

    expect(parsed).toEqual({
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
    });
  });

  it('parses minimal oneflow config and applies defaults', () => {
    const parsed = ConfigSchema.parse({
      version: 1,
      strategy: 'oneflow',
      mainBranch: 'main',
    });

    expect(parsed).toEqual({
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
    });
  });

  it('rejects non-boolean squashOnFinish values', () => {
    expect(
      ConfigSchema.safeParse({
        version: 1,
        strategy: 'oneflow',
        mainBranch: 'main',
        squashOnFinish: 'yes',
      }).success,
    ).toBe(false);
  });

  it('rejects disallowed fields on trunk strategy', () => {
    expect(
      ConfigSchema.safeParse({
        version: 1,
        strategy: 'trunk',
        mainBranch: 'main',
        developBranch: 'develop',
      }).success,
    ).toBe(false);

    expect(
      ConfigSchema.safeParse({
        version: 1,
        strategy: 'trunk',
        mainBranch: 'main',
        versionTagPrefix: 'v',
      }).success,
    ).toBe(false);

    expect(
      ConfigSchema.safeParse({
        version: 1,
        strategy: 'trunk',
        mainBranch: 'main',
        prefixes: {
          feature: 'feature/',
          hotfix: 'hotfix/',
          release: 'release/',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects developBranch on oneflow strategy', () => {
    expect(
      OneflowConfigSchema.safeParse({
        version: 1,
        strategy: 'oneflow',
        mainBranch: 'main',
        developBranch: 'develop',
      }).success,
    ).toBe(false);
  });

  it('requires developBranch on gitflow strategy', () => {
    expect(
      GitflowConfigSchema.safeParse({
        version: 1,
        strategy: 'gitflow',
        mainBranch: 'main',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown strategy, wrong version, and extra fields', () => {
    expect(
      ConfigSchema.safeParse({
        version: 2,
        strategy: 'trunk',
        mainBranch: 'main',
      }).success,
    ).toBe(false);

    expect(
      ConfigSchema.safeParse({
        version: 1,
        strategy: 'githubflow',
        mainBranch: 'main',
      }).success,
    ).toBe(false);

    expect(
      ConfigSchema.safeParse({
        version: 1,
        strategy: 'gitflow',
        mainBranch: 'main',
        developBranch: 'develop',
        extraField: true,
      }).success,
    ).toBe(false);
  });

  it('generates a JSON Schema via Zod v4 z.toJSONSchema()', () => {
    const schema = z.toJSONSchema(ConfigSchema);
    expect(schema).toBeTypeOf('object');
    expect(schema).toBeTruthy();
  });
});
