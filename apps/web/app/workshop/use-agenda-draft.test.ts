import type { WorkshopState } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { ApiError } from '../api/request';
import { newStep } from './agenda';
import { workshopState } from './test-support';
import { useAgendaDraft } from './use-agenda-draft';
import type { Workshop } from './use-workshop';

const [first, second, foreign] = [newStep('first'), newStep('second'), newStep('foreign')];
const state = shallowRef<WorkshopState | null>(null);
const saveAgenda = vi.fn<Workshop['saveAgenda']>();

const withSteps = (steps: WorkshopState['agenda']['steps'], version: number): WorkshopState =>
  workshopState({ version, agenda: { current: null, steps } });

beforeEach(() => {
  state.value = withSteps([], 1);
  saveAgenda.mockReset().mockResolvedValue();
});

const open = () => useAgendaDraft({ state, saveAgenda }, null);

it('with a step added while the agenda is being saved should keep it as not saved', async () => {
  const answer = Promise.withResolvers<undefined>();
  saveAgenda.mockReturnValue(answer.promise);
  const { steps, send, unsaved } = open();
  steps.value = [first];
  const sent = send(1);
  steps.value = [first, second];

  state.value = withSteps([first], 2);
  answer.resolve(undefined);
  await sent;

  expect(saveAgenda).toHaveBeenCalledExactlyOnceWith([first], 1);
  expect(unsaved()).toEqual({ steps: [first, second], basis: [first] });
});

it('with nothing changed since saving should have nothing left to save', async () => {
  const { steps, send, unsaved } = open();
  steps.value = [first];

  await send(1);

  expect(unsaved()).toBeNull();
});

it('with somebody else faster should keep the own steps on top of theirs', async () => {
  saveAgenda.mockImplementation(() => {
    state.value = withSteps([foreign], 2);
    return Promise.reject(new ApiError('version_mismatch'));
  });
  const { steps, send, unsaved } = open();
  steps.value = [first];

  await expect(send(1)).rejects.toThrow('version_mismatch');

  expect(unsaved()).toEqual({ steps: [first], basis: [foreign] });
});

it('with other steps saved by somebody else should say so once', () => {
  const { isOutdated } = open();
  state.value = withSteps([foreign], 2);

  const answers = [isOutdated(), isOutdated()];

  expect(answers).toEqual([true, false]);
});
