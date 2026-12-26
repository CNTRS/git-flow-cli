import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ConfigRepositoryPort } from '../../application/ports/config.repository.port.js';
import type { GitPort } from '../../application/ports/git.port.js';
import {
  ConfigSchema,
  type GfcConfig,
  type GfcConfigInput,
} from '../../domain/config.model.js';
import { AppError } from '../../domain/errors.js';
import { atomicWriteFile } from './atomic-write.js';

const CONFIG_FILENAME = '.gfc.json';

function isEnoent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}

export class ConfigRepository implements ConfigRepositoryPort {
  constructor(private readonly git: GitPort) {}

  async getConfigPath(): Promise<string> {
    const root = await this.git.getRepoRoot();
    return path.join(root, CONFIG_FILENAME);
  }

  async exists(): Promise<boolean> {
    const configPath = await this.getConfigPath();
    try {
      await access(configPath);
      return true;
    } catch (error) {
      if (isEnoent(error)) {
        return false;
      }
      throw error;
    }
  }

  async load(): Promise<GfcConfig> {
    const configPath = await this.getConfigPath();
    let raw: string;
    try {
      raw = await readFile(configPath, 'utf8');
    } catch (error) {
      if (isEnoent(error)) {
        throw new AppError(
          'NOT_INITIALIZED',
          `Configuration file '${CONFIG_FILENAME}' not found in repository root.`,
          { recommendedAction: 'gfc init --json', cause: error },
        );
      }
      throw error;
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      throw new AppError(
        'INVALID_CONFIG',
        `Configuration file '${CONFIG_FILENAME}' contains invalid JSON.`,
        { recommendedAction: 'gfc init --json', cause: error },
      );
    }

    const parsed = ConfigSchema.safeParse(json);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ');
      throw new AppError(
        'INVALID_CONFIG',
        `Configuration file '${CONFIG_FILENAME}' is invalid: ${details}`,
        { recommendedAction: 'gfc init --json', cause: parsed.error },
      );
    }

    return parsed.data;
  }

  async save(config: GfcConfigInput): Promise<string> {
    const parsed = ConfigSchema.safeParse(config);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ');
      throw new AppError(
        'INVALID_CONFIG',
        `Cannot save invalid configuration: ${details}`,
        { cause: parsed.error },
      );
    }

    const configPath = await this.getConfigPath();
    await atomicWriteFile(
      configPath,
      `${JSON.stringify(parsed.data, null, 2)}\n`,
    );
    return configPath;
  }
}
