import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import {
  workshopStateSchema,
  type HiddenNoteDraft,
  type HiddenResult,
  type RoundInfo,
  type RoundSettings,
} from '@zukumi/model/service';
import { richText } from './changes.ts';
import type { Client } from './client.ts';
import type { LiveConnection } from './live.ts';

export const wholeView: RoundSettings = {
  center: { x: 600, y: 400 },
  area: { type: 'view', rect: { x: 0, y: 0, width: 1_200, height: 800 } },
  durationMs: null,
  names: 'shown',
  others: 'sheets',
  look: null,
};

export async function startRound(
  client: Client,
  board: Id,
  settings: Partial<RoundSettings> = {},
): Promise<RoundInfo> {
  const { status, body } = await client.request('POST', `/api/boards/${board}/rounds`, {
    body: { ...wholeView, ...settings },
  });
  if (status !== 201) throw new Error(`Starting the round failed with ${String(status)}`);
  const { round } = workshopStateSchema.parse(body);
  if (round === null) throw new Error('The workshop does not know the round');
  return round;
}

export function hiddenNote(round: Id, overrides: Partial<HiddenNoteDraft> = {}): HiddenNoteDraft {
  return {
    round,
    id: randomUUID(),
    version: 1,
    place: { x: 100, y: 100 },
    look: { format: 'normal', scale: 1, color: 'mint' },
    content: richText('Only for me'),
    ...overrides,
  };
}

/** Sends a hidden note and waits for the answer to this version. */
export async function save(
  connection: LiveConnection,
  note: HiddenNoteDraft,
): Promise<HiddenResult> {
  connection.send({ type: 'hidden_note', note });
  const isAnswer = ({ id, version }: HiddenResult): boolean =>
    id === note.id && version === note.version;
  const { results } = await connection.next('hidden_results', (message) =>
    message.results.some(isAnswer),
  );
  const result = results.find(isAnswer);
  if (result === undefined) throw new Error('The answer is about another note');
  return result;
}
