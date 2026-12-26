import type { GfcConfig, GfcConfigInput } from '../../domain/config.model.js';

export interface ConfigRepositoryPort {
  getConfigPath(): Promise<string>;
  exists(): Promise<boolean>;
  load(): Promise<GfcConfig>;
  save(config: GfcConfigInput): Promise<string>;
}
