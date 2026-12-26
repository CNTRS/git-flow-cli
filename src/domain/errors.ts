import { z } from 'zod';

export const ERROR_CODES = [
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

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export interface AppErrorOptions {
  recommendedAction?: string;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly exitCode = 1 as const;
  readonly recommendedAction?: string;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(
      message,
      options.cause !== undefined ? { cause: options.cause } : undefined,
    );
    this.name = 'AppError';
    this.code = code;
    if (options.recommendedAction !== undefined) {
      this.recommendedAction = options.recommendedAction;
    }
  }
}
