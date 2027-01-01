import type { Engine, EngineState } from '@zukumi/engine';
import type { Desk } from '../board/desk';
import type { BoardSession } from '../connection/board-session';

/** The part of the open board that pictures need. */
export interface PictureDesk extends Pick<Desk, 'perform' | 'preview' | 'unnamedBy'> {
  readonly engine: Pick<Engine, 'camera' | 'freePlace'>;
  readonly engineState: Pick<EngineState, 'selection'> | null;
  readonly session: Pick<BoardSession, 'view' | 'isWaitingFor' | 'stored'> | null;
}
