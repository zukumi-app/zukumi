import type { AccessInvitation, InvitedPerson, PersonRef } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { useInviting, type Inviting } from './use-inviting';

const person = (id: string, name: string): PersonRef => ({ id, name, color: 'ocean', label: null });
const paul = person('1', 'Paul');
const otherPaul = person('2', 'Paul');
const mira = person('3', 'mira@example.org');

const send = vi.fn<(invitation: AccessInvitation) => Promise<InvitedPerson>>();
const onInvited = vi.fn<(now: InvitedPerson) => void>();
const onRefused = vi.fn<(error: unknown, sent: string) => void>();
let inviting: Inviting;

beforeEach(() => {
  vi.resetAllMocks();
  inviting = useInviting({
    candidates: () => [paul, otherPaul, mira],
    nameOf: ({ name }) => name ?? '',
    send,
    onInvited,
    onRefused,
  });
});

it('ZUG-05 AK1: with an address that is also the name of somebody should mean the address', () => {
  inviting.type('mira@example.org');

  expect(inviting.wanted()).toEqual({ email: 'mira@example.org', right: 'edit' });
});

it('ZUG-05 AK1: with an address as long as allowed should send all of it, and none that is longer', () => {
  const longest = `${'a'.repeat(242)}@example.org`;

  inviting.type(longest);
  expect(inviting.wanted()).toEqual({ email: longest, right: 'edit' });
  inviting.type(`a${longest}`);
  expect(inviting.wanted()).toBeNull();
  expect(inviting.typed.value).toBe(`a${longest}`);
});

it('ZUG-09 AK2: with such a name picked from the list should mean the person', () => {
  inviting.pick(mira);

  expect(inviting.wanted()).toEqual({ person: mira.id, right: 'edit' });
});

it('ZUG-09 AK2: with a name typed again should forget which of two people was picked', () => {
  inviting.pick(paul);
  inviting.type('');
  inviting.type('Paul');

  expect(inviting.wanted()).toBeNull();
});

it('ZUG-09 AK2: with another right chosen while one is on its way should keep saying what was sent', async () => {
  const answer = Promise.withResolvers<InvitedPerson>();
  send.mockReturnValue(answer.promise);
  inviting.pick(paul);
  const isFree = inviting.invite({ person: paul.id, right: 'edit' });

  inviting.right.value = 'view';

  expect([inviting.sent.value, inviting.rightToCome.value]).toEqual(['Paul', 'edit']);
  answer.resolve({ person: paul, right: 'edit' });
  expect(await isFree).toBe(true);
  expect([inviting.typed.value, inviting.rightToCome.value]).toEqual(['', 'view']);
});

it('ZUG-05 AK1: with the next address typed before a refusal should keep it and name the refused one', async () => {
  const answer = Promise.withResolvers<InvitedPerson>();
  send.mockReturnValue(answer.promise);
  const refusal = new Error('unknown');
  inviting.type('first@example.org');
  const isFree = inviting.invite({ email: 'first@example.org', right: 'edit' });
  inviting.type('second@example.org');

  answer.reject(refusal);

  expect(await isFree).toBe(false);
  expect(onRefused).toHaveBeenCalledExactlyOnceWith(refusal, 'first@example.org');
  expect(inviting.typed.value).toBe('second@example.org');
});
