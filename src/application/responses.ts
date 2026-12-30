import { z } from 'zod';
import { StrategyTypeSchema, WorkTypeSchema } from '../domain/config.model.js';
import { ErrorCodeSchema } from '../domain/errors.js';
import { PendingActionSchema } from '../domain/flow-state.model.js';

export const InitResponseSchema = z.object({
  status: z.literal('SUCCESS'),
  exitCode: z.literal(0),
  action: z.literal('INIT'),
  configPath: z.string(),
  strategy: StrategyTypeSchema,
  message: z.string(),
});

export const PendingFlowSummarySchema = z.object({
  action: PendingActionSchema,
  workBranch: z.string(),
  completedSteps: z.array(z.string()),
  remainingSteps: z.array(z.string()),
});

export const StatusResponseSchema = z.object({
  status: z.literal('SUCCESS'),
  exitCode: z.literal(0),
  action: z.literal('STATUS'),
  initialized: z.boolean(),
  strategy: StrategyTypeSchema.nullable(),
  currentBranch: z.string().nullable(),
  workType: WorkTypeSchema.nullable(),
  isDirty: z.boolean(),
  pendingFlow: PendingFlowSummarySchema.nullable(),
  staleFlow: z.boolean(),
  recommendedAction: z.string().nullable(),
});

export const StartActionSchema = z.enum([
  'FEATURE_START',
  'HOTFIX_START',
  'RELEASE_START',
]);

export const StartWorkResponseSchema = z.object({
  status: z.literal('SUCCESS'),
  exitCode: z.literal(0),
  action: StartActionSchema,
  strategy: StrategyTypeSchema,
  baseBranch: z.string(),
  currentBranch: z.string(),
  message: z.string(),
});

export const FinishSuccessResponseSchema = z.object({
  status: z.literal('SUCCESS'),
  exitCode: z.literal(0),
  action: PendingActionSchema,
  currentBranch: z.string(),
  sourceBranch: z.string().optional(),
  deletedBranch: z.string().optional(),
  createdTag: z.string().optional(),
  message: z.string(),
});

export const SyncSuccessResponseSchema = z.object({
  status: z.literal('SUCCESS'),
  exitCode: z.literal(0),
  action: z.literal('SYNC'),
  strategy: StrategyTypeSchema,
  workType: WorkTypeSchema,
  sourceBranch: z.string(),
  currentBranch: z.string(),
  pulledCurrentBranch: z.boolean(),
  pulledSourceBranch: z.boolean(),
  upToDate: z.boolean(),
  message: z.string(),
});

export const ConflictResponseSchema = z.object({
  status: z.literal('CONFLICT'),
  exitCode: z.literal(2),
  action: PendingActionSchema,
  pendingStateFile: z.string(),
  conflictedFiles: z.array(z.string()),
  completedSteps: z.array(z.string()),
  remainingSteps: z.array(z.string()),
  message: z.string(),
  recommendedAction: z.string(),
});

export const AbortResponseSchema = z.object({
  status: z.literal('SUCCESS'),
  exitCode: z.literal(0),
  action: z.literal('ABORT'),
  abortedAction: PendingActionSchema,
  currentBranch: z.string().nullable(),
  restoredBranches: z.array(z.string()),
  removedTag: z.string().optional(),
  message: z.string(),
});

export const ErrorResponseSchema = z.object({
  status: z.literal('ERROR'),
  exitCode: z.literal(1),
  errorCode: ErrorCodeSchema,
  message: z.string(),
  recommendedAction: z.string().optional(),
});

export type InitResponse = z.infer<typeof InitResponseSchema>;
export type PendingFlowSummary = z.infer<typeof PendingFlowSummarySchema>;
export type StatusResponse = z.infer<typeof StatusResponseSchema>;
export type StartAction = z.infer<typeof StartActionSchema>;
export type StartWorkResponse = z.infer<typeof StartWorkResponseSchema>;
export type FinishSuccessResponse = z.infer<typeof FinishSuccessResponseSchema>;
export type SyncSuccessResponse = z.infer<typeof SyncSuccessResponseSchema>;
export type ConflictResponse = z.infer<typeof ConflictResponseSchema>;
export type AbortResponse = z.infer<typeof AbortResponseSchema>;
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export type CliResponse =
  | InitResponse
  | StatusResponse
  | StartWorkResponse
  | FinishSuccessResponse
  | SyncSuccessResponse
  | ConflictResponse
  | AbortResponse
  | ErrorResponse;
