import { describe, expect, it } from 'bun:test';
import {
  AppError,
  ERROR_CODES,
  ErrorCodeSchema,
} from '../../../src/domain/errors.js';

describe('errors catalog', () => {
  it('contains all 14 error codes from ARCHITECTURE.md', () => {
    const expectedCodes = [
      'NOT_A_GIT_REPO',
      'NOT_INITIALIZED',
      'INVALID_CONFIG',
      'DIRTY_WORKING_TREE',
      'FLOW_IN_PROGRESS',
      'NO_FLOW_IN_PROGRESS',
      'STALE_FLOW_STATE',
      'BRANCH_ALREADY_EXISTS',
      'BRANCH_NOT_FOUND',
      'BRANCH_TYPE_MISMATCH',
      'UNSUPPORTED_WORK_TYPE',
      'INVALID_BRANCH_NAME',
      'MISSING_REQUIRED_ARGUMENT',
      'GIT_COMMAND_FAILED',
    ] as const;

    expect(ERROR_CODES).toEqual(expectedCodes);
    expect(ERROR_CODES).toHaveLength(14);
    for (const code of expectedCodes) {
      expect(ErrorCodeSchema.parse(code)).toBe(code);
    }
  });

  it('constructs AppError with expected properties', () => {
    const cause = new Error('underlying failure');
    const error = new AppError('INVALID_CONFIG', 'Config is invalid', {
      recommendedAction: 'gfc init --json',
      cause,
    });

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(AppError);
    expect(error.name).toBe('AppError');
    expect(error.code).toBe('INVALID_CONFIG');
    expect(error.exitCode).toBe(1);
    expect(error.message).toBe('Config is invalid');
    expect(error.recommendedAction).toBe('gfc init --json');
    expect(error.cause).toBe(cause);
  });

  it('omits optional properties when not supplied', () => {
    const error = new AppError('NOT_A_GIT_REPO', 'Not a git repo');

    expect(error.code).toBe('NOT_A_GIT_REPO');
    expect(error.exitCode).toBe(1);
    expect(error.recommendedAction).toBeUndefined();
    expect(error.cause).toBeUndefined();
  });
});
