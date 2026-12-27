import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import type { Client } from '../test/support/client.ts';
import { signIn } from '../test/support/server.ts';
import { createFilledBoard } from './prepare.ts';
import { report, times } from './report.ts';

const boards = 50;
let database: Database;
let mira: Client;

beforeAll(async () => {
  database = connect(inject('measuredDatabase'));
  mira = await signIn(inject('instances')[0] ?? '', 'mira');
});

afterAll(async () => {
  await database.destroy();
});

it('BRD-01 AK5: previews of boards nobody has open, 500 notes each', async () => {
  const ids: string[] = [];
  while (ids.length < boards) ids.push(await createFilledBoard(database, 500));
  const tags = new Map<string, string>();
  const load = async (id: string): Promise<{ status: number; milliseconds: number }> => {
    const startedAt = performance.now();
    const tag = tags.get(id);
    const { status, headers } = await mira.request('GET', `/api/boards/${id}/preview`, {
      ...(tag !== undefined && { headers: { 'if-none-match': tag } }),
    });
    tags.set(id, headers.get('etag') ?? '');
    return { status, milliseconds: performance.now() - startedAt };
  };
  const loadAll = async (): Promise<{ total: number; single: number[]; statuses: number[] }> => {
    const startedAt = performance.now();
    const answers = await Promise.all(ids.map(load));
    return {
      total: performance.now() - startedAt,
      single: answers.map(({ milliseconds }) => milliseconds),
      statuses: answers.map(({ status }) => status),
    };
  };

  const first = await loadAll();
  const again = await loadAll();

  report(`Previews of ${String(boards)} boards at once`, {
    'first time, all ms': first.total,
    ...times('first time, each', first.single),
    'known tag, all ms': again.total,
    ...times('known tag, each', again.single),
  });
  expect(new Set(first.statuses)).toEqual(new Set([200]));
  expect(new Set(again.statuses)).toEqual(new Set([304]));
});
