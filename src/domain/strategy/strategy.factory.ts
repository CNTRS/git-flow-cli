import type { GfcConfig } from '../config.model.js';
import { AppError } from '../errors.js';
import type { GitStrategy } from './git-strategy.interface.js';
import { TrunkStrategy } from './trunk.strategy.js';

export function createStrategy(config: GfcConfig): GitStrategy {
  switch (config.strategy) {
    case 'trunk':
      return new TrunkStrategy(config);
    case 'gitflow':
    case 'oneflow':
      throw new AppError(
        'INVALID_CONFIG',
        `Strategy '${config.strategy}' is not yet implemented.`,
      );
  }
}
