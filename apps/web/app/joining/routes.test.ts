import type { Invitation } from '@zukumi/model';
import { afterEach, expect, it, vi } from 'vitest';
import { answerRequests } from '../workshop/test-support';
import { acceptInvitation, joinAsGuest, openInvitation } from './routes';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const token = 'secret-of-the-link';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each<Invitation>([
  {
    ...{ state: 'open', boardName: 'Tool wall', invitedBy: 'Jonas', right: 'edit' },
    ...{ guests: 'allowed', defaultLanguage: 'de', you: 'unknown' },
  },
  { state: 'ended', contact: 'Jonas' },
])(
  'ZUG-04 AK4: with an invitation that is $state should send the secret in the body only',
  async (invitation) => {
    const asked = answerRequests(invitation);

    const opened = await openInvitation(token);

    expect(opened).toEqual(invitation);
    expect(asked()).toMatchObject([{ method: 'POST', path: '/api/invitations', body: { token } }]);
  },
);

it('ZUG-06 AK1: with a name given should join as a guest and learn the board', async () => {
  const asked = answerRequests({ board });
  const wish = { token, name: 'Robin', language: 'de' } as const;

  const joined = await joinAsGuest(wish);

  expect(joined).toEqual({ board });
  expect(asked()).toMatchObject([
    { method: 'POST', path: '/api/guest', body: wish },
    { method: 'POST', path: '/auth/forget-pictures' },
  ]);
});

it('ZUG-04 AK4: with somebody signed in should accept with the secret in the body only', async () => {
  const asked = answerRequests({ board });

  const joined = await acceptInvitation(token);

  expect(joined).toEqual({ board });
  expect(asked()).toMatchObject([
    { method: 'POST', path: '/api/invitations/accept', body: { token } },
  ]);
});
