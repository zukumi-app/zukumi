import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { useTitleDraft } from './use-title-draft';

const name = shallowRef('Before');
const rename = vi.fn<(name: string) => void>();

beforeEach(() => {
  name.value = 'Before';
  rename.mockReset();
});

it('BRD-02 AK1: with a new name entered should be unsaved until it is saved', () => {
  const { draft, isUnsaved, save } = useTitleDraft(() => name.value, rename);
  draft.value = ' After ';
  const before = isUnsaved.value;

  save();

  expect(before).toBe(true);
  expect(isUnsaved.value).toBe(false);
  expect(draft.value).toBe('After');
  expect(rename).toHaveBeenCalledExactlyOnceWith('After');
});

it('BRD-02 AK1: with the page hidden and the field left should save only once', () => {
  const { draft, save } = useTitleDraft(() => name.value, rename);
  draft.value = 'After';
  save();

  save();

  expect(rename).toHaveBeenCalledOnce();
});

it('BRD-02 AK1: with the new name discarded should return to the former one', () => {
  const { draft, isUnsaved, discard, save } = useTitleDraft(() => name.value, rename);
  draft.value = 'After';

  discard();
  save();

  expect(draft.value).toBe('Before');
  expect(isUnsaved.value).toBe(false);
  expect(rename).not.toHaveBeenCalled();
});

it('BRD-02 AK1: with an empty name should keep the former one', () => {
  const { draft, isUnsaved, save } = useTitleDraft(() => name.value, rename);
  draft.value = '  ';
  const before = isUnsaved.value;

  save();

  expect(before).toBe(false);
  expect(draft.value).toBe('Before');
  expect(rename).not.toHaveBeenCalled();
});

it('BRD-02 AK1: with a name the server refuses should show the former one', async () => {
  const { draft, save } = useTitleDraft(() => name.value, rename);
  draft.value = 'After';
  save();
  name.value = 'After';
  await nextTick();

  name.value = 'Before';
  await nextTick();

  expect(draft.value).toBe('Before');
});

it('BRD-02 AK1: with the board renamed by somebody else should keep what is being written', async () => {
  const { draft, isUnsaved, discard } = useTitleDraft(() => name.value, rename);
  draft.value = 'Mine';

  name.value = 'Theirs';
  await nextTick();

  expect(draft.value).toBe('Mine');
  expect(isUnsaved.value).toBe(true);
  discard();
  expect(draft.value).toBe('Theirs');
});
