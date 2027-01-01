import { z } from 'zod';

export const StrategyTypeSchema = z.enum(['trunk', 'gitflow', 'oneflow']);
export type StrategyType = z.infer<typeof StrategyTypeSchema>;

export const WorkTypeSchema = z.enum(['feature', 'hotfix', 'release']);
export type WorkType = z.infer<typeof WorkTypeSchema>;

const TrunkPrefixesSchema = z.strictObject({
  feature: z.string().min(1).default('feature/'),
  hotfix: z.string().min(1).default('hotfix/'),
});

const FullPrefixesSchema = z.strictObject({
  feature: z.string().min(1).default('feature/'),
  hotfix: z.string().min(1).default('hotfix/'),
  release: z.string().min(1).default('release/'),
});

export const TrunkConfigSchema = z.strictObject({
  version: z.literal(1),
  strategy: z.literal('trunk'),
  mainBranch: z.string().min(1),
  prefixes: TrunkPrefixesSchema.default({
    feature: 'feature/',
    hotfix: 'hotfix/',
  }),
  deleteBranchOnFinish: z.boolean().default(true),
  squashOnFinish: z.boolean().default(false),
});

export const GitflowConfigSchema = z.strictObject({
  version: z.literal(1),
  strategy: z.literal('gitflow'),
  mainBranch: z.string().min(1),
  developBranch: z.string().min(1),
  prefixes: FullPrefixesSchema.default({
    feature: 'feature/',
    hotfix: 'hotfix/',
    release: 'release/',
  }),
  versionTagPrefix: z.string().default('v'),
  deleteBranchOnFinish: z.boolean().default(true),
  squashOnFinish: z.boolean().default(false),
});

export const OneflowConfigSchema = z.strictObject({
  version: z.literal(1),
  strategy: z.literal('oneflow'),
  mainBranch: z.string().min(1),
  prefixes: FullPrefixesSchema.default({
    feature: 'feature/',
    hotfix: 'hotfix/',
    release: 'release/',
  }),
  versionTagPrefix: z.string().default('v'),
  deleteBranchOnFinish: z.boolean().default(true),
  squashOnFinish: z.boolean().default(false),
});

export const ConfigSchema = z.discriminatedUnion('strategy', [
  TrunkConfigSchema,
  GitflowConfigSchema,
  OneflowConfigSchema,
]);

export type TrunkConfig = z.infer<typeof TrunkConfigSchema>;
export type GitflowConfig = z.infer<typeof GitflowConfigSchema>;
export type OneflowConfig = z.infer<typeof OneflowConfigSchema>;
export type GfcConfig = z.infer<typeof ConfigSchema>;
export type GfcConfigInput = z.input<typeof ConfigSchema>;
