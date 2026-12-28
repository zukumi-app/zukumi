import type { BoardObject, Id } from '@zukumi/model';
import type { AuthorDisplay, PersonRef } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { boardObject } from '../board/test-support';
import { useAuthors } from './use-authors';

const person = (id: Id, name: string): PersonRef => ({ id, name, color: 'ocean', label: null });
const note = (author: Id | null): BoardObject => boardObject('note', { author });

const load = vi.fn<() => Promise<PersonRef[]>>();
const failed = vi.fn<() => void>();

beforeEach(() => {
  vi.resetAllMocks();
  load.mockResolvedValue([person('mira', 'Mira Sand')]);
});

function show(objects: BoardObject[], display: AuthorDisplay = 'always') {
  const chosen = shallowRef(display);
  const authors = useAuthors({
    display: () => chosen.value,
    shared: (id) => objects.find((object) => object.id === id),
    load,
    nameOf: ({ name }) => name ?? '',
    imported: () => 'Import',
    failed,
  });
  return { ...authors, chosen, ids: objects.map(({ id }) => id) };
}

it('NOT-07 AK1: with a note of somebody should know the name', async () => {
  const written = note('mira');
  const { notice, authorOf, ids } = show([written]);

  notice(ids);

  await vi.waitFor(() => {
    expect(authorOf(written)).toBe('Mira Sand');
  });
});

it('NOT-07 AK1: with names switched off should neither load nor name anybody', () => {
  const written = note('mira');
  const { notice, names, authorOf, ids } = show([written], 'never');

  notice(ids);

  expect(load).not.toHaveBeenCalled();
  expect(names.value.size).toBe(0);
  expect(authorOf(written)).toBeNull();
});

it('NOT-07 AK1: with names switched off later should forget them at once', async () => {
  const { notice, names, chosen, ids } = show([note('mira')]);
  notice(ids);
  await vi.waitFor(() => {
    expect(names.value.size).toBe(1);
  });

  chosen.value = 'never';

  expect(names.value.size).toBe(0);
});

it('NOT-07 AK3: with a note from an anonymous round should ask for nobody and name nobody', () => {
  const anonymous = note(null);
  const { notice, authorOf, ids } = show([anonymous]);

  notice(ids);

  expect(load).not.toHaveBeenCalled();
  expect(authorOf(anonymous)).toBeNull();
});

it('NOT-07 AK3: with a draft that is not on the board should name nobody', async () => {
  const { notice, names, authorOf, ids } = show([note('mira')]);
  notice(ids);
  await vi.waitFor(() => {
    expect(names.value.size).toBe(1);
  });

  expect(authorOf(note('mira'))).toBeNull();
});

it('with an author nobody knows any more should ask only once', () => {
  const { notice, ids } = show([note('gone')]);

  notice(ids);
  notice(ids);

  expect(load).toHaveBeenCalledOnce();
});

it('SVE-07 AK3, SPR-04 AK1: with a note from a file should name the import and ask for nobody', () => {
  const taken = boardObject('note', { author: null, imported: true });
  const { notice, authorOf, ids } = show([taken]);

  notice(ids);

  expect(load).not.toHaveBeenCalled();
  expect(authorOf(taken)).toBe('Import');
});

it('NOT-07 AK1: with names switched off should not name the import either', () => {
  const taken = boardObject('note', { author: null, imported: true });
  const { authorOf } = show([taken], 'never');

  expect(authorOf(taken)).toBeNull();
});
