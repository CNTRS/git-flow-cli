import type {
  FlowState,
  FlowStateInput,
} from '../../domain/flow-state.model.js';

export interface StateRepositoryPort {
  getStatePath(): Promise<string>;
  exists(): Promise<boolean>;
  load(): Promise<FlowState | null>;
  save(state: FlowStateInput): Promise<string>;
  delete(): Promise<void>;
}
