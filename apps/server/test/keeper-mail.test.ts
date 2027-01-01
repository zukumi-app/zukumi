import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { expect, it, onTestFinished } from 'vitest';
import { connect } from '../src/database/database.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { asKeeper, demoBoard } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const dayMs = 24 * 60 * 60_000;

it('VWC-05 AK1: with mails sent a day ago or withdrawn should forget whom they went to and keep the others', async () => {
  const databaseUrl = await createDemoDatabase();
  const [owner, keeper] = [connect(databaseUrl), connect(asKeeper(databaseUrl))];
  onTestFinished(async () => {
    await Promise.all([owner.destroy(), keeper.destroy()]);
  });
  const now = new Date();
  const [old, recent, left, waiting] = Array.from({ length: 4 }, () => randomUUID());
  await sql`
    insert into sent_mail (mail_id, person_id, board_id, sent_at)
    select mail, ${accountOf('emil')}::uuid, ${demoBoard}::uuid, sent
    from unnest(
      ${[old, recent, left, waiting]}::uuid[],
      ${[new Date(now.getTime() + -1.01 * dayMs), new Date(now.getTime() + -0.99 * dayMs), null, null]}::timestamptz[]
    ) as given (mail, sent)
  `.execute(owner);
  await sql`
    with told as (
      insert into notification (id, person_id, kind, board_id, created_at)
      values (gen_random_uuid(), ${accountOf('emil')}, 'invited', ${demoBoard}, now())
      returning id
    )
    insert into outgoing_mail (id, notification_id, created_at, next_attempt_at)
    select ${waiting}::uuid, id, now(), now() from told
  `.execute(owner);

  const result = await runRetentionIfDue(keeper, now);

  const kept = await owner.selectFrom('sent_mail').select('mail_id').execute();
  expect(result?.counts['sent_mails']).toBe(2);
  expect(new Set(kept.map(({ mail_id: mail }) => mail))).toEqual(new Set([recent, waiting]));
});
