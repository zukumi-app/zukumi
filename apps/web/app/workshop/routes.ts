import type { Id, Point } from '@zukumi/model';
import {
  workshopStateSchema,
  type AgendaStep,
  type TimeChange,
  type WorkshopPatch,
  type WorkshopState,
} from '@zukumi/model/service';
import { command, request, type RequestOptions } from '../api/request';

/** Every change answers with the new state. */
function send(board: Id, path: string, options?: RequestOptions): Promise<WorkshopState> {
  return request(workshopStateSchema, `/api/boards/${board}/workshop${path}`, options);
}

export function loadWorkshop(board: Id): Promise<WorkshopState> {
  return send(board, '');
}

export function changeWorkshop(board: Id, body: WorkshopPatch): Promise<WorkshopState> {
  return send(board, '', { method: 'PATCH', body });
}

export function startTimer(board: Id, durationMs: number): Promise<WorkshopState> {
  return send(board, '/timer', { method: 'PUT', body: { durationMs } });
}

export function removeTimer(board: Id): Promise<WorkshopState> {
  return send(board, '/timer', { method: 'DELETE' });
}

/** Acts on the round, else on the vote, else on the timer. */
export function changeTime(board: Id, change: TimeChange): Promise<WorkshopState> {
  return send(board, '/time', { method: 'POST', body: { change } });
}

/** Refused if somebody else has changed the workshop since. */
export function saveAgenda(
  board: Id,
  steps: readonly AgendaStep[],
  version: number,
): Promise<WorkshopState> {
  const headers = { 'if-match': `"${String(version)}"` };
  return send(board, '/agenda', { method: 'PUT', body: { steps }, headers });
}

/** Without a goal the step behind goes on, `null` ends the agenda. */
export interface StepChange {
  readonly from: Id | null;
  readonly to?: Id | null;
}

/**
 * Names the step the person sees, so that two clicks never skip one, and the middle of their view, in
 * case the step hides where people work.
 */
export function startNextStep(
  board: Id,
  change: StepChange,
  center: Point | null,
): Promise<WorkshopState> {
  const body = { ...change, ...(center !== null && { center }) };
  return send(board, '/agenda/next', { method: 'POST', body });
}

/** Takes the moderation over or hands it on. */
export function chooseModerator(board: Id, person: Id): Promise<WorkshopState> {
  return send(board, '/moderator', { method: 'PUT', body: { person } });
}

/** Asks whoever moderates to hand it on. */
export function requestModeration(board: Id): Promise<void> {
  return command(`/api/boards/${board}/workshop/moderator/request`, { method: 'POST' });
}

export function finishWorkshop(board: Id): Promise<WorkshopState> {
  return send(board, '/finish', { method: 'POST' });
}
