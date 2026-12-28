import type { Me } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { powersOf } from './control';
import { isWorkshop } from './workshop-kind';
import { agendaStep, runningTimer, workshopState } from './test-support';

const jonas = { id: 'jonas', name: 'Jonas', color: 'ocean', label: null } as const;
const mira = { id: 'mira', name: 'Mira', color: 'berry', label: null } as const;
const member: Pick<Me, 'person' | 'role'> = { person: jonas, role: 'member' };
const guest: Pick<Me, 'person' | 'role'> = { person: jonas, role: 'guest' };

it('WRK-01 AK1: with the right to edit should let a member moderate', () => {
  expect(powersOf(workshopState(), member, { right: 'edit', isVisit: false })).toEqual({
    mayModerate: true,
    mayControl: true,
  });
});

it('WRK-01 AK1: with a guest who is not named should offer nothing', () => {
  expect(powersOf(workshopState(), guest, { right: 'edit', isVisit: false })).toEqual({
    mayModerate: false,
    mayControl: false,
  });
});

it('WRK-01 AK1: with a guest named for this board should let them moderate', () => {
  const state = workshopState({ facilitators: { mode: 'named', named: ['jonas'] } });

  expect(powersOf(state, guest, { right: 'edit', isVisit: false }).mayControl).toBe(true);
});

it('WRK-01 AK4: with somebody else moderating should only allow to ask', () => {
  const state = workshopState({ moderator: { person: mira, isAway: false } });

  expect(powersOf(state, member, { right: 'edit', isVisit: false })).toEqual({
    mayModerate: true,
    mayControl: false,
  });
});

it('WRK-01 AK3: with the moderator away should give the control to others', () => {
  const state = workshopState({ moderator: { person: mira, isAway: true } });

  expect(powersOf(state, member, { right: 'edit', isVisit: false }).mayControl).toBe(true);
});

it('WRK-01 AK2: with the right to comment should offer nothing', () => {
  expect(powersOf(workshopState(), member, { right: 'comment', isVisit: false })).toEqual({
    mayModerate: false,
    mayControl: false,
  });
});

it('ZUG-10 AK5: with a visit for the administration should offer nothing', () => {
  expect(powersOf(workshopState(), member, { right: 'edit', isVisit: true })).toEqual({
    mayModerate: false,
    mayControl: false,
  });
});

it.each([
  ['nothing planned', {}, false],
  [
    'an agenda',
    { agenda: { current: null, steps: [agendaStep('start', { type: 'open' })] } },
    true,
  ],
  ['a timer', { timer: runningTimer(60_000) }, true],
  ['somebody in charge', { moderator: { person: jonas, isAway: false } }, true],
])('ZUG-04: with %s should tell whether it is a workshop: %s', (_case, changes, expected) => {
  expect(isWorkshop(workshopState(changes))).toBe(expected);
});
