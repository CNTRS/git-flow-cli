import type { StrategyType, WorkType } from '../domain/config.model.js';
import type { ErrorCode } from '../domain/errors.js';
import type { PendingAction } from '../domain/flow-state.model.js';

export interface InitResponse {
  status: 'SUCCESS';
  exitCode: 0;
  action: 'INIT';
  configPath: string;
  strategy: StrategyType;
  message: string;
}

export interface PendingFlowSummary {
  action: PendingAction;
  workBranch: string;
  completedSteps: string[];
  remainingSteps: string[];
}

export interface StatusResponse {
  status: 'SUCCESS';
  exitCode: 0;
  action: 'STATUS';
  initialized: boolean;
  strategy: StrategyType | null;
  currentBranch: string | null;
  workType: WorkType | null;
  isDirty: boolean;
  pendingFlow: PendingFlowSummary | null;
  staleFlow: boolean;
  recommendedAction: string | null;
}

export type StartAction = 'FEATURE_START' | 'HOTFIX_START' | 'RELEASE_START';

export interface StartWorkResponse {
  status: 'SUCCESS';
  exitCode: 0;
  action: StartAction;
  strategy: StrategyType;
  baseBranch: string;
  currentBranch: string;
  message: string;
}

export interface FinishSuccessResponse {
  status: 'SUCCESS';
  exitCode: 0;
  action: PendingAction;
  currentBranch: string;
  deletedBranch?: string;
  createdTag?: string;
  message: string;
}

export interface ConflictResponse {
  status: 'CONFLICT';
  exitCode: 2;
  action: PendingAction;
  pendingStateFile: string;
  conflictedFiles: string[];
  completedSteps: string[];
  remainingSteps: string[];
  message: string;
  recommendedAction: string;
}

export interface AbortResponse {
  status: 'SUCCESS';
  exitCode: 0;
  action: 'ABORT';
  abortedAction: PendingAction;
  currentBranch: string | null;
  restoredBranches: string[];
  removedTag?: string;
  message: string;
}

export interface ErrorResponse {
  status: 'ERROR';
  exitCode: 1;
  errorCode: ErrorCode;
  message: string;
  recommendedAction?: string;
}

export type CliResponse =
  | InitResponse
  | StatusResponse
  | StartWorkResponse
  | FinishSuccessResponse
  | ConflictResponse
  | AbortResponse
  | ErrorResponse;
