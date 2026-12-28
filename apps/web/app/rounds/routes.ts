import type { Id } from '@zukumi/model';
import {
  roundPreviewSchema,
  workshopStateSchema,
  type HiddenNoteDraft,
  type RoundPreview,
  type RoundSettings,
  type WorkshopState,
} from '@zukumi/model/service';
import { command, failureCode, request } from '../api/request';
import { whenSaved } from '../connection/saved-objects';

function pathOf(board: Id, rest = ''): string {
  return `/api/boards/${board}/rounds${rest}`;
}

/** What to warn about before a round with these settings starts. */
export function previewRound(board: Id, body: RoundSettings): Promise<RoundPreview> {
  return request(roundPreviewSchema, pathOf(board, '/preview'), { method: 'POST', body });
}

export async function startRound(board: Id, body: RoundSettings): Promise<WorkshopState> {
  if (body.area.type === 'frame') await whenSaved(body.area.frame, 'fails');
  return request(workshopStateSchema, pathOf(board), { method: 'POST', body });
}

/** Stops the countdown. The round goes on without a limit. */
export function continueRound(board: Id, round: Id): Promise<WorkshopState> {
  return request(workshopStateSchema, pathOf(board, `/${round}/continue`), { method: 'POST' });
}

/** Shows names and pointers again, once everybody can read the notes. */
export function turnOffIncognito(board: Id, round: Id): Promise<WorkshopState> {
  return request(workshopStateSchema, pathOf(board, `/${round}/off`), { method: 'POST' });
}

export function tellDone(board: Id, round: Id, isDone: boolean): Promise<void> {
  return command(pathOf(board, `/${round}/done`), { method: isDone ? 'PUT' : 'DELETE' });
}

export type LateOutcome = 'added' | 'too_late';

/**
 * Shows a note that came after the reveal. The server knows whether it may name the writer, and it
 * takes such a note only for a day. Asking again with the same id adds nothing twice.
 */
export async function addLateNote(
  board: Id,
  id: Id,
  { round, place, look, content }: HiddenNoteDraft,
): Promise<LateOutcome> {
  const body = { id, place, look, content };
  try {
    await command(pathOf(board, `/${round}/late`), { method: 'POST', body });
    return 'added';
  } catch (error) {
    if (failureCode(error) === 'round_over') return 'too_late';
    throw error;
  }
}
