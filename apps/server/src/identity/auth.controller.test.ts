import type { FastifyReply, FastifyRequest } from 'fastify';
import { expect, it, vi } from 'vitest';
import type { RequestLimits } from '../http/request-limits.ts';
import { AuthController } from './auth.controller.ts';
import type { IdentityProvider } from './identity-provider.ts';
import { SessionCookie } from './session-cookie.ts';
import type { Sessions } from './sessions.ts';

const mira = '00000000-0000-4000-8000-000000000001';
const jonas = '00000000-0000-4000-8000-000000000002';

/** Signs out while Jonas is signed in. */
function signOut(sender: Record<string, string>) {
  const end = vi.fn(() => Promise.resolve());
  const header = vi.fn();
  const cookie = new SessionCookie(new URL('http://localhost'));
  vi.spyOn(cookie, 'read').mockReturnValue('token');
  const controller = new AuthController(
    {} as IdentityProvider,
    { end, resolve: () => Promise.resolve({ person: { id: jonas } }) } as unknown as Sessions,
    cookie,
    {} as unknown as RequestLimits,
  );
  const request = { method: 'POST', headers: sender } as unknown as FastifyRequest;
  const done = controller.signOut(request, { header } as unknown as FastifyReply);
  return { done, end, header };
}

it('ZUG-03 AK2: with signing out in the tab of the person before should keep the session', async () => {
  const { done, end, header } = signOut({ 'x-zukumi-person': mira });

  await expect(done).rejects.toMatchObject({ code: 'signed_out' });
  expect(end).not.toHaveBeenCalled();
  expect(header).not.toHaveBeenCalled();
});

it.each([
  ['the own tab', { 'x-zukumi-person': jonas }],
  ['a tab that names nobody', {}],
])('ZUG-03 AK1: with signing out in %s should end the session', async (_case, sender) => {
  const { done, end, header } = signOut(sender);

  await done;

  expect(end).toHaveBeenCalledExactlyOnceWith('token');
  expect(header).toHaveBeenCalledExactlyOnceWith(
    'set-cookie',
    expect.stringMatching(/^zukumi_session=; Max-Age=0;/),
  );
});
