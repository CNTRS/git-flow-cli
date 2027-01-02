import { z } from 'zod';
import { StrategyTypeSchema } from './config.model.js';

export const PendingActionSchema = z.enum([
  'FEATURE_FINISH',
  'HOTFIX_FINISH',
  'RELEASE_FINISH',
  'SYNC',
]);
export type PendingAction = z.infer<typeof PendingActionSchema>;

export const FlowOperationSchema = z.enum(['MERGE', 'SQUASH', 'REBASE']);
export type FlowOperation = z.infer<typeof FlowOperationSchema>;

export const PauseReasonSchema = z.enum(['CONFLICT', 'ERROR']);
export type PauseReason = z.infer<typeof PauseReasonSchema>;

export const FlowStepSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('MERGE'),
    targetBranch: z.string().min(1),
    sourceBranch: z.string().min(1).optional(),
  }),
  z.strictObject({
    type: z.literal('CREATE_TAG'),
    tagName: z.string().min(1),
  }),
  z.strictObject({
    type: z.literal('DELETE_LOCAL_BRANCH'),
    branch: z.string().min(1),
  }),
]);
export type FlowStep = z.infer<typeof FlowStepSchema>;

export const FlowStateSchema = z.strictObject({
  version: z.literal(1),
  pendingAction: PendingActionSchema,
  strategy: StrategyTypeSchema,
  workBranch: z.string().min(1),
  originalBranch: z.string().min(1),
  sourceBranch: z.string().min(1).optional(),
  operation: FlowOperationSchema.default('MERGE'),
  pauseReason: PauseReasonSchema.optional(),
  commitMessage: z.string().min(1).optional(),
  tagName: z.string().min(1).optional(),
  snapshots: z.record(z.string().min(1), z.string().min(1)),
  completedSteps: z.array(FlowStepSchema),
  remainingSteps: z.array(FlowStepSchema),
});
export type FlowState = z.infer<typeof FlowStateSchema>;
export type FlowStateInput = z.input<typeof FlowStateSchema>;

export function formatFlowStep(
  step: FlowStep,
  operation: FlowOperation = 'MERGE',
): string {
  switch (step.type) {
    case 'MERGE': {
      const verb = operation === 'SQUASH' ? 'SQUASH' : 'MERGE';
      return step.sourceBranch
        ? `${verb}:${step.sourceBranch}->${step.targetBranch}`
        : `${verb}:${step.targetBranch}`;
    }
    case 'CREATE_TAG':
      return `CREATE_TAG:${step.tagName}`;
    case 'DELETE_LOCAL_BRANCH':
      return `DELETE_LOCAL_BRANCH:${step.branch}`;
  }
}
