import { sql } from 'kysely';
import { expect, it, onTestFinished } from 'vitest';
import { AuditLog } from '../src/audit/audit-log.ts';
import { connect } from '../src/database/database.ts';
import { admitAccount } from '../src/identity/admit-account.ts';
import { asApplication } from './database.ts';
import { createDemoDatabase } from './support/server.ts';

const first = new Date('2026-12-01T10:00:00.000Z');
const next = new Date('2026-12-02T10:00:00.000Z');

it.each([
  ['the same address again', 'tarek@example.org', false, next],
  ['another address', 'other@example.org', false, next],
  ['no address', null, false, first],
  ['a word that the address is not verified', null, true, null],
])(
  'ZUG-05: with %s at the next sign-in should know when it was last confirmed',
  async (...[, email, isEmailRefuted, expected]) => {
    const databaseUrl = await createDemoDatabase();
    const [owner, server] = [connect(databaseUrl), connect(asApplication(databaseUrl))];
    onTestFinished(async () => {
      await Promise.all([owner.destroy(), server.destroy()]);
    });
    const signIn = (address: string | null, isRefuted: boolean, now: Date) =>
      server.transaction().execute((transaction) =>
        admitAccount(
          transaction,
          new AuditLog({ now: () => now }),
          {
            ...{ issuer: 'https://id.example.org', subject: 'tarek', displayName: 'Tarek' },
            profile: {
              ...{ isNamed: true, email: address, isEmailRefuted: isRefuted },
              ...{ admission: 'granted', role: null, refreshToken: null },
            },
          },
          now,
        ),
      );

    await signIn('tarek@example.org', false, first);
    await signIn(email, isEmailRefuted, next);

    const { rows } = await sql<{ at: Date | null }>`
    select email_confirmed_at as at from account where subject = 'tarek'
  `.execute(owner);
    expect(rows).toEqual([{ at: expected }]);
  },
);
