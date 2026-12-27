import {
  endingIn,
  type AgendaStep,
  type RoundInfo,
  type VoteInfo,
  type WorkshopState,
} from '@zukumi/model';
import { vi } from 'vitest';

export const noon = Date.parse('2026-12-23T12:00:00.000Z');
export const minute = 60_000;

export function workshopState(changes: Partial<WorkshopState> = {}): WorkshopState {
  return {
    version: 1,
    serverTime: new Date(noon).toISOString(),
    moderator: null,
    facilitators: { mode: 'editors', named: [] },
    isOpenForEditing: false,
    brief: null,
    tools: null,
    timer: null,
    agenda: { current: null, steps: [] },
    round: null,
    incognito: null,
    vote: null,
    presentation: null,
    turns: null,
    ...changes,
  };
}

export function runningTimer(rest: number, durationMs = rest): NonNullable<WorkshopState['timer']> {
  return { ...endingIn(rest, noon), durationMs };
}

export function pausedTimer(rest: number): NonNullable<WorkshopState['timer']> {
  return { endsAt: null, remainingMs: rest, durationMs: rest };
}

export function runningRound(rest: number): RoundInfo {
  return {
    id: 'round',
    ...endingIn(rest, noon),
    area: { type: 'view', rect: { x: 0, y: 0, width: 100, height: 100 } },
    durationMs: rest,
    names: 'shown',
    others: 'sheets',
    look: null,
    startsAt: new Date(noon - minute).toISOString(),
    shownAt: null,
  };
}

export function openVote(rest: number): VoteInfo {
  return {
    id: 'vote',
    ...endingIn(rest, noon),
    question: 'What comes first?',
    perPerson: 3,
    perObject: 1,
    guestsMayVote: false,
    frame: null,
    result: null,
  };
}

export function agendaStep(id: string, activity: AgendaStep['activity']): AgendaStep {
  return { id, brief: 'Collect ideas', frame: null, durationMs: null, tools: null, activity };
}

export interface Asked {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
  readonly headers: Readonly<Record<string, string>>;
}

/** Answers the next requests, `null` without content. Returns what the server has been asked for. */
export function answerRequests(...answers: unknown[]): () => Asked[] {
  const fetched = vi.fn<typeof fetch>();
  for (const answer of answers) {
    const response = answer === null ? new Response(null, { status: 204 }) : Response.json(answer);
    fetched.mockResolvedValueOnce(response);
  }
  vi.stubGlobal('fetch', fetched);
  return () =>
    fetched.mock.calls.map(([path, { method = 'GET', body, headers = {} } = {}]) => ({
      method,
      path: path as string,
      body: typeof body === 'string' ? (JSON.parse(body) as unknown) : null,
      headers: headers as Record<string, string>,
    }));
}
