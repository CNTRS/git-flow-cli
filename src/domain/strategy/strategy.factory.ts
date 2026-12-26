import type { GfcConfig } from '../config.model.js';
import type { GitStrategy } from './git-strategy.interface.js';
import { GitflowStrategy } from './gitflow.strategy.js';
import { OneflowStrategy } from './oneflow.strategy.js';
import { TrunkStrategy } from './trunk.strategy.js';

export function createStrategy(config: GfcConfig): GitStrategy {
  switch (config.strategy) {
    case 'trunk':
      return new TrunkStrategy(config);
    case 'gitflow':
      return new GitflowStrategy(config);
    case 'oneflow':
      return new OneflowStrategy(config);
  }
}
