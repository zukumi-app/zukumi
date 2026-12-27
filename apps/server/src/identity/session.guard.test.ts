import type { ExecutionContext } from '@nestjs/common';
import { expect, it, vi } from 'vitest';
import type { RequestLimits } from '../http/request-limits.ts';
import type { SessionCookie } from './session-cookie.ts';
import { SessionGuard } from './session.guard.ts';
import type { Sessions } from './sessions.ts';

const mira = '00000000-0000-4000-8000-000000000001';
const jonas = '00000000-0000-4000-8000-000000000002';

/** Sends a request while Jonas is signed in. */
function requestOf(method: string, headers: Record<string, string>) {
  const take = vi.fn(() => true);
  const guard = new SessionGuard(
    { read: () => 'token' } as unknown as SessionCookie,
    {
      resolve: () => Promise.resolve({ person: { id: jonas }, role: 'member' }),
    } as unknown as Sessions,
    { perPerson: { take } } as unknown as RequestLimits,
  );
  const request = { method, headers, routeOptions: {} };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { passed: guard.canActivate(context), take };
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
