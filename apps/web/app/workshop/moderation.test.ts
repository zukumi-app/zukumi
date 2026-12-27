import { expect, it } from 'vitest';
import { moderationOf } from './moderation';
import { workshopState } from './test-support';

const mira = { id: 'mira', name: 'Mira', color: 'berry', label: null } as const;
const all = { mayModerate: true, mayControl: true };
const onlyAsk = { mayModerate: true, mayControl: false };

it('WRK-01 AK3: with nobody in charge should offer to take over', () => {
  expect(moderationOf(workshopState(), 'jonas', all)).toEqual({ who: 'nobody', offer: 'take' });
});

it('WRK-01 AK3: with the own person in charge should offer to hand on', () => {
  const state = workshopState({ moderator: { person: mira, isAway: false } });

  expect(moderationOf(state, 'mira', all)).toEqual({ who: 'me', offer: 'hand_on' });
});

it('WRK-01 AK4: with somebody else in charge should only offer to ask', () => {
  const state = workshopState({ moderator: { person: mira, isAway: false } });

  expect(moderationOf(state, 'jonas', onlyAsk)).toMatchObject({ person: mira, offer: 'ask' });
});

it('WRK-01 AK3: with the moderator away should offer to take over', () => {
  const state = workshopState({ moderator: { person: mira, isAway: true } });

  expect(moderationOf(state, 'jonas', all)).toMatchObject({ isAway: true, offer: 'take' });
});
