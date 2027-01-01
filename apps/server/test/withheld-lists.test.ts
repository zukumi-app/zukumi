import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { Notification } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { accountOf } from './support/server.ts';
import { notificationsOf, saying, startThread } from './support/talk.ts';
import { voteListSchema } from './support/votes.ts';
import {
  first,
  aylin,
  jonas,
  mira,
  emil,
  join,
  change,
  boardWithFrame,
  hide,
  show,
  waitUntilShown,
  setUp,
  prepare,
  reset,
  tearDown,
} from './support/withheld.ts';

beforeAll(setUp);

beforeEach(prepare);

afterEach(reset);

afterAll(tearDown);

/** Mira is responsible for the hidden note and mentioned in a comment on it. */
async function boardWithNotices() {
  const { board, frame, note } = await boardWithFrame();
  const props = { assignee: accountOf('mira') };
  await change(aylin, board, { op: 'set', object: note, props });
  const anchor = { type: 'object', object: note } as const;
  await startThread(aylin, board, saying('Look', accountOf('mira')), anchor);
  return { board, frame };
}

async function noticesAt(board: Id): Promise<Notification[]> {
  const { items } = await notificationsOf(mira);
  return items.filter((item) => item.board.id === board);
}

it('WRK-13 AK2, ZUS-08 AK2: with notifications about something hidden should keep them back, unread, until it is shown', async () => {
  const { board, frame } = await boardWithNotices();
  const { unread: before } = await notificationsOf(mira);

  await hide(jonas, board, frame);
  const { unread: during } = await notificationsOf(mira);
  const whileHidden = await noticesAt(board);
  await mira.request('PUT', '/api/me/notifications/read', {
    body: { until: '2100-01-01T00:00:00.000Z' },
  });
  await show(jonas, board, frame);
  waitUntilShown();

  expect(during).toBe(before - 2);
  expect(whileHidden).toEqual([]);
  const later = await noticesAt(board);
  expect(new Map(later.map(({ kind, isRead }) => [kind, isRead]))).toEqual(
    new Map([
      ['assigned', false],
      ['mention', false],
    ]),
  );
});

it('WRK-13 AK2, ZUS-08 AK2: with something hidden and shown should tell open boards how much is unread', async () => {
  const { board, frame } = await boardWithNotices();
  const { unread } = await notificationsOf(mira);
  const observer = await join(mira, board);
  const told = (times: number) =>
    observer.until(`${String(times)} numbers`, () => {
      const numbers = observer.of('notified').map((message) => message.unread);
      return numbers.length < times ? undefined : numbers;
    });
  await told(1);

  await hide(jonas, board, frame);
  await told(2);
  await show(jonas, board, frame);

  expect(await told(3)).toEqual([unread, unread - 2, unread]);
});

it('WRK-13 AK2: with a closed vote about something hidden should page through the others without a trace of it', async () => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);
  const votes = Array.from({ length: 102 }, (_, index) => ({
    id: randomUUID(),
    started_at: new Date(Date.UTC(2026, 0, 1, 0, 200 - index)),
    // The last one on the first page, if it counted.
    frame_id: index === 99 ? frame : null,
  }));
  await first.database
    .insertInto('vote')
    .values(
      votes.map((vote) => ({
        ...vote,
        board_id: board,
        question: 'Earlier?',
        per_person: 1,
        per_object: 1,
        guests_may_vote: true,
        closed_at: new Date(Date.UTC(2026, 0, 2)),
        result: JSON.stringify({ ranking: [], voters: 0 }),
      })),
    )
    .execute();
  const page = (query: string) => emil.get(`/api/boards/${board}/votes${query}`, voteListSchema);

  const start = await page('');
  const rest = await page(`?cursor=${start.next ?? ''}`);

  const open = votes.filter((vote) => vote.frame_id === null).map(({ id }) => id);
  expect(JSON.parse(Buffer.from(start.next ?? '', 'base64url').toString())).toMatchObject({
    id: open[99],
  });
  expect(start.items).toHaveLength(100);
  expect([...start.items, ...rest.items].map(({ id }) => id)).toEqual(open);
  expect(rest.next).toBeNull();
});
