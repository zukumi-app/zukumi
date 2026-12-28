import type { Engine, EngineOptions } from '../contract.ts';
import { Board } from './board.ts';

export function createEngine(options: EngineOptions): Engine {
  return new Board(options);
}
