import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { expect, it, vi } from 'vitest';
import { SessionGuard } from './session.guard.ts';
import type { Session } from './sessions.ts';

const mira = '00000000-0000-4000-8000-000000000001';
const jonas = '00000000-0000-4000-8000-000000000002';

/** Jonas is signed in. */
const session: Session = {
  hash: Buffer.alloc(32),
  secret: Buffer.alloc(32),
  person: { id: jonas, name: 'Jonas Perlich', color: 'ocean', label: null },
  role: 'member',
  organization: '00000000-0000-4000-8000-000000000003',
  board: null,
  expiresAt: new Date(0),
};

/** Sends a request while Jonas is signed in. */
function requestOf(method: string, headers: Record<string, string>) {
  const take = vi.fn(() => true);
  const guard = new SessionGuard(
    { read: () => 'token' },
    { resolve: () => Promise.resolve(session) },
    { perPerson: { take } },
  );
  const request = { method, headers, routeOptions: {} };
  return { passed: guard.canActivate(new ExecutionContextHost([request])), take };
}

it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
  'ZUG-03 AK2: with a %s from the tab of somebody else should refuse it',
  async (method) => {
    const { passed, take } = requestOf(method, { 'x-zukumi-person': mira });

    await expect(passed).rejects.toMatchObject({ code: 'signed_out' });
    expect(take).not.toHaveBeenCalled();
  },
);

it.each([
  ['a change from the own tab', 'POST', { 'x-zukumi-person': jonas }],
  ['a change that names nobody', 'POST', {}],
  ['a reading request of somebody else', 'GET', { 'x-zukumi-person': mira }],
])('with %s should let it through', async (_case, method, headers) => {
  await expect(requestOf(method, headers).passed).resolves.toBe(true);
});
