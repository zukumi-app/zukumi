import { expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.ts';
import { SessionCookie } from './session-cookie.ts';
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
  awaitsLanguage: false,
};

/** Signs out while Jonas is signed in. */
function signOut(sender: Record<string, string>) {
  const end = vi.fn(() => Promise.resolve());
  const header = vi.fn();
  const cookie = new SessionCookie(new URL('http://localhost'));
  vi.spyOn(cookie, 'read').mockReturnValue('token');
  const unused = (): Promise<never> => Promise.reject(new Error('Nobody signs in here'));
  const limiter = { take: () => true, isExhausted: () => false };
  const controller = new AuthController(
    { persons: [], identify: unused },
    { end, resolve: () => Promise.resolve(session), start: unused, endAll: unused },
    cookie,
    { signInsPerAddress: limiter, failedSignInsPerAddress: limiter },
  );
  const done = controller.signOut({ method: 'POST', headers: sender }, { header });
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
