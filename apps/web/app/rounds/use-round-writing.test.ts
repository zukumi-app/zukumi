import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import type { RoundMoment } from './round-moment';
import { openRound } from './test-support';
import { useRoundWriting, type RoundWritingPorts } from './use-round-writing';

const moveOn = vi.fn<RoundWritingPorts['moveOn']>();
const chooseNote = vi.fn<RoundWritingPorts['chooseNote']>();
const letGoOfNote = vi.fn<RoundWritingPorts['letGoOfNote']>();

beforeEach(() => {
  moveOn.mockClear();
  chooseNote.mockClear();
  letGoOfNote.mockClear();
});

function inPhase(phase: RoundMoment['phase']): RoundMoment {
  return { round: openRound(), phase, count: null, isOverdue: false };
}

function open(changes: Partial<RoundWritingPorts> = {}) {
  const moment = shallowRef<RoundMoment | null>(null);
  const ports: RoundWritingPorts = {
    moment: () => moment.value,
    leads: () => false,
    hasRight: () => true,
    own: () => 'mira',
    moveOn,
    isBusy: () => false,
    chooseNote,
    letGoOfNote,
    ...changes,
  };
  const { mayEdit } = effectScope().run(() => useRoundWriting(ports)) ?? { mayEdit: null };
  return { moment, mayEdit };
}

it('with the round beginning should go on hidden and take the note tool', async () => {
  const { moment } = open();

  moment.value = inPhase('running');
  await nextTick();

  expect(moveOn).toHaveBeenCalledExactlyOnceWith('mira');
  expect(chooseNote).toHaveBeenCalledOnce();
});

it('WRK-07 AK2: with the reveal should let go of the note tool once', async () => {
  const { moment } = open();
  moment.value = inPhase('running');
  await nextTick();
  moment.value = inPhase('countdown');
  await nextTick();
  expect(letGoOfNote).not.toHaveBeenCalled();

  moment.value = inPhase('revealing');
  await nextTick();
  moment.value = null;
  await nextTick();

  expect(letGoOfNote).toHaveBeenCalledOnce();
});

it('with the note tool chosen by the person before the round should leave it to them', async () => {
  const { moment } = open({ isBusy: () => true });
  moment.value = inPhase('running');
  await nextTick();

  moment.value = null;
  await nextTick();

  expect(letGoOfNote).not.toHaveBeenCalled();
});

it('with somebody who leads the round should leave the tool alone', async () => {
  const { moment } = open({ leads: () => true });

  moment.value = inPhase('running');
  await nextTick();
  moment.value = null;
  await nextTick();

  expect(chooseNote).not.toHaveBeenCalled();
  expect(letGoOfNote).not.toHaveBeenCalled();
});

it('with somebody who may only look should change nothing', async () => {
  const { moment } = open({ hasRight: () => false });

  moment.value = inPhase('running');
  await nextTick();

  expect(moveOn).not.toHaveBeenCalled();
  expect(chooseNote).not.toHaveBeenCalled();
});

it('with the countdown stopped should let the person go on in the same note', async () => {
  const { moment } = open();
  moment.value = inPhase('countdown');
  await nextTick();

  moment.value = inPhase('running');
  await nextTick();

  expect(moveOn).not.toHaveBeenCalled();
});

it('WRK-06 AK2: with the countdown should still let everybody write', () => {
  const { moment, mayEdit } = open();

  moment.value = inPhase('countdown');

  expect(mayEdit?.value).toBe(true);
});

it('WRK-06 AK2: with the countdown over should let nobody write until the reveal', () => {
  const { moment, mayEdit } = open();

  moment.value = inPhase('revealing');

  expect(mayEdit?.value).toBe(false);
});
