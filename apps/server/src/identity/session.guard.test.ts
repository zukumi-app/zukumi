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
  awaitsLanguage: false,
};

/** Sends a request while Jonas is signed in. */
function requestOf(method: string, headers: Record<string, string>, url?: string) {
  const [take, takePicture] = [vi.fn(() => true), vi.fn(() => true)];
  const guard = new SessionGuard(
    { read: () => 'token' },
    { resolve: () => Promise.resolve(session) },
    { perPerson: { take }, peoplePicturesPerPerson: { take: takePicture } },
  );
  const request = { method, headers, routeOptions: { url } };
  return { passed: guard.canActivate(new ExecutionContextHost([request])), take, takePicture };
}

it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])(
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
  ['a reading request from the own tab', 'GET', { 'x-zukumi-person': jonas }],
  ['a reading request that names nobody', 'GET', {}],
])('with %s should let it through', async (_case, method, headers) => {
  await expect(requestOf(method, headers).passed).resolves.toBe(true);
});

it('ZUG-03 AK2: with the tab of somebody else asking who is signed in should answer', async () => {
  const { passed } = requestOf('GET', { 'x-zukumi-person': mira }, '/api/me');

  await expect(passed).resolves.toBe(true);
});

it('ZUG-01: with a picture of a person should count it apart from everything else', async () => {
  const { passed, take, takePicture } = requestOf(
    'GET',
    {},
    '/api/accounts/:account/picture/:picture',
  );
  await passed;

  expect(takePicture).toHaveBeenCalledExactlyOnceWith(jonas);
  expect(take).not.toHaveBeenCalled();
});

it('with any other request should count it for everything', async () => {
  const { passed, take, takePicture } = requestOf('GET', {}, '/api/me');
  await passed;

  expect(take).toHaveBeenCalledExactlyOnceWith(jonas);
  expect(takePicture).not.toHaveBeenCalled();
});
