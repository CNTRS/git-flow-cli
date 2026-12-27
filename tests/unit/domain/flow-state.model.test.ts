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

  it('formats all flow step types consistently', () => {
    expect(formatFlowStep({ type: 'MERGE', targetBranch: 'main' })).toBe(
      'MERGE:main',
    );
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
});
