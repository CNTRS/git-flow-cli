import { access, readFile, rm } from 'node:fs/promises';
import type { GitPort } from '../../application/ports/git.port.js';
import type { StateRepositoryPort } from '../../application/ports/state.repository.port.js';
import { AppError } from '../../domain/errors.js';
import {
  type FlowState,
  type FlowStateInput,
  FlowStateSchema,
} from '../../domain/flow-state.model.js';
import { atomicWriteFile } from './atomic-write.js';

const STATE_FILENAME = 'gfc-state';

function isEnoent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}

export class StateRepository implements StateRepositoryPort {
  constructor(private readonly git: GitPort) {}

  async getStatePath(): Promise<string> {
    return this.git.getGitPath(STATE_FILENAME);
  }

  async exists(): Promise<boolean> {
    const statePath = await this.getStatePath();
    try {
      await access(statePath);
      return true;
    } catch (error) {
      if (isEnoent(error)) {
        return false;
      }
      throw error;
    }
  }

  async load(): Promise<FlowState | null> {
    const statePath = await this.getStatePath();
    let raw: string;
    try {
      raw = await readFile(statePath, 'utf8');
    } catch (error) {
      if (isEnoent(error)) {
        return null;
      }
      throw error;
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      throw new AppError(
        'STALE_FLOW_STATE',
        `Flow state file '${STATE_FILENAME}' contains invalid JSON.`,
        { recommendedAction: 'gfc abort --json', cause: error },
      );
    }

    const parsed = FlowStateSchema.safeParse(json);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ');
      throw new AppError(
        'STALE_FLOW_STATE',
        `Flow state file '${STATE_FILENAME}' is invalid: ${details}`,
        { recommendedAction: 'gfc abort --json', cause: parsed.error },
      );
    }

    return parsed.data;
  }

  async save(state: FlowStateInput): Promise<string> {
    const parsed = FlowStateSchema.parse(state);
    const statePath = await this.getStatePath();
    await atomicWriteFile(statePath, `${JSON.stringify(parsed, null, 2)}\n`);
    return statePath;
  }

  async delete(): Promise<void> {
    const statePath = await this.getStatePath();
    await rm(statePath, { force: true });
  }
}
