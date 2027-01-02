import { describe, expect, it } from 'bun:test';
import {
  FlowStateSchema,
  formatFlowStep,
} from '../../../src/domain/flow-state.model.js';

describe('FlowStateSchema', () => {
  it('parses a multi-step flow state and applies default operation', () => {
    const parsed = FlowStateSchema.parse({
      version: 1,
      pendingAction: 'HOTFIX_FINISH',
      strategy: 'gitflow',
      workBranch: 'hotfix/1.2.1',
      originalBranch: 'hotfix/1.2.1',
      tagName: 'v1.2.1',
      snapshots: {
        main: 'a1b2c3d4',
        develop: 'f6e5d4c3',
      },
      completedSteps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'CREATE_TAG', tagName: 'v1.2.1' },
      ],
      remainingSteps: [
        { type: 'MERGE', targetBranch: 'develop' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'hotfix/1.2.1' },
      ],
    });

    expect(parsed.operation).toBe('MERGE');
    expect(parsed.tagName).toBe('v1.2.1');
    expect(parsed.completedSteps).toHaveLength(2);
    expect(parsed.remainingSteps).toHaveLength(2);
  });

  it('rejects unknown step types and extra fields', () => {
    const invalidStep = FlowStateSchema.safeParse({
      version: 1,
      pendingAction: 'FEATURE_FINISH',
      strategy: 'trunk',
      workBranch: 'feature/auth',
      originalBranch: 'feature/auth',
      snapshots: { main: 'abc123' },
      completedSteps: [],
      remainingSteps: [{ type: 'PUSH', targetBranch: 'main' }],
    });
    expect(invalidStep.success).toBe(false);

    const extraField = FlowStateSchema.safeParse({
      version: 1,
      pendingAction: 'FEATURE_FINISH',
      strategy: 'trunk',
      workBranch: 'feature/auth',
      originalBranch: 'feature/auth',
      snapshots: { main: 'abc123' },
      completedSteps: [],
      remainingSteps: [],
      unexpected: 'value',
    });
    expect(extraField.success).toBe(false);
  });

  it('formats all flow step types consistently across MERGE and SQUASH operations', () => {
    expect(formatFlowStep({ type: 'MERGE', targetBranch: 'main' })).toBe(
      'MERGE:main',
    );
    expect(
      formatFlowStep({ type: 'MERGE', targetBranch: 'main' }, 'SQUASH'),
    ).toBe('SQUASH:main');
    expect(
      formatFlowStep({
        type: 'MERGE',
        targetBranch: 'feature/auth',
        sourceBranch: 'main',
      }),
    ).toBe('MERGE:main->feature/auth');
    expect(formatFlowStep({ type: 'CREATE_TAG', tagName: 'v1.2.1' })).toBe(
      'CREATE_TAG:v1.2.1',
    );
    expect(
      formatFlowStep({
        type: 'DELETE_LOCAL_BRANCH',
        branch: 'hotfix/1.2.1',
      }),
    ).toBe('DELETE_LOCAL_BRANCH:hotfix/1.2.1');
  });

  it('parses a SQUASH flow state with persisted commitMessage', () => {
    const parsed = FlowStateSchema.parse({
      version: 1,
      pendingAction: 'FEATURE_FINISH',
      strategy: 'trunk',
      workBranch: 'feature/auth-jwt',
      originalBranch: 'feature/auth-jwt',
      operation: 'SQUASH',
      commitMessage: 'feat(auth): add JWT refresh rotation',
      snapshots: {
        main: 'abc1234',
      },
      completedSteps: [],
      remainingSteps: [
        { type: 'MERGE', targetBranch: 'main' },
        { type: 'DELETE_LOCAL_BRANCH', branch: 'feature/auth-jwt' },
      ],
    });

    expect(parsed.operation).toBe('SQUASH');
    expect(parsed.commitMessage).toBe('feat(auth): add JWT refresh rotation');
    expect(formatFlowStep(parsed.remainingSteps[0]!, parsed.operation)).toBe(
      'SQUASH:main',
    );
  });

  it('parses a SYNC flow state with sourceBranch', () => {
    const parsed = FlowStateSchema.parse({
      version: 1,
      pendingAction: 'SYNC',
      strategy: 'gitflow',
      workBranch: 'release/1.2.0',
      originalBranch: 'release/1.2.0',
      sourceBranch: 'main',
      snapshots: {
        'release/1.2.0': 'abc1234',
      },
      completedSteps: [
        {
          type: 'MERGE',
          targetBranch: 'release/1.2.0',
          sourceBranch: 'origin/release/1.2.0',
        },
      ],
      remainingSteps: [
        {
          type: 'MERGE',
          targetBranch: 'release/1.2.0',
          sourceBranch: 'main',
        },
      ],
    });

    expect(parsed.pendingAction).toBe('SYNC');
    expect(parsed.sourceBranch).toBe('main');
    expect(parsed.operation).toBe('MERGE');
    expect(formatFlowStep(parsed.completedSteps[0]!)).toBe(
      'MERGE:origin/release/1.2.0->release/1.2.0',
    );
    expect(formatFlowStep(parsed.remainingSteps[0]!)).toBe(
      'MERGE:main->release/1.2.0',
    );
  });

  it('parses optional pauseReason values and rejects invalid ones', () => {
    const baseState = {
      version: 1 as const,
      pendingAction: 'FEATURE_FINISH' as const,
      strategy: 'oneflow' as const,
      workBranch: 'feature/auth',
      originalBranch: 'feature/auth',
      snapshots: { main: 'abc123' },
      completedSteps: [],
      remainingSteps: [],
    };

    expect(FlowStateSchema.parse(baseState).pauseReason).toBeUndefined();
    expect(
      FlowStateSchema.parse({ ...baseState, pauseReason: 'CONFLICT' })
        .pauseReason,
    ).toBe('CONFLICT');
    expect(
      FlowStateSchema.parse({ ...baseState, pauseReason: 'ERROR' }).pauseReason,
    ).toBe('ERROR');
    expect(
      FlowStateSchema.safeParse({ ...baseState, pauseReason: 'UNKNOWN' })
        .success,
    ).toBe(false);
  });
});
