import type { Right } from '@zukumi/model';
import type { AccessList, PersonRef } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { withRight } from './access';
import { loadAccess } from './routes';
import { useAccessList, type AccessListState } from './use-access-list';
import { signedIn, somebody } from '../session/test-support';

vi.mock('./routes');
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const mira: PersonRef = { id: 'mira', name: 'Mira', color: 'ocean', label: null };
const jonas: PersonRef = { id: 'jonas', name: 'Jonas', color: 'berry', label: null };
const empty: AccessList = { memberDefault: null, memberCount: 0, entries: [] };
const give =
  (person: PersonRef, right: Right) =>
  (list: AccessList): AccessList => ({ ...list, entries: withRight(list.entries, person, right) });
const shown = ({ access }: AccessListState): string[] =>
  (access.value?.entries ?? []).map(({ person, right }) => `${person.id} ${right}`);

let state: AccessListState;

beforeEach(() => {
  vi.resetAllMocks();
  signedIn.value = somebody('aylin');
  vi.mocked(loadAccess).mockReturnValue(Promise.withResolvers<never>().promise);
  state = useAccessList('board');
  state.take(empty);
});

it('ZUG-12 AK3: with one of two changes refused should take back only that one', async () => {
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  const refused = state.change('mira', give(mira, 'edit'), () => first.promise);
  void state.change('jonas', give(jonas, 'view'), () => second.promise);
  const before = shown(state);

  first.reject(new Error('refused'));

  await expect(refused).rejects.toThrow('refused');
  expect([before, shown(state)]).toEqual([['mira edit', 'jonas view'], ['jonas view']]);
});

it('ZUG-12 AK3: with a refusal after a change that worked should keep what is saved', async () => {
  void state.change('jonas', give(jonas, 'view'), () => Promise.resolve());

  await expect(
    state.change('mira', give(mira, 'edit'), () => Promise.reject(new Error('refused'))),
  ).rejects.toThrow('refused');

  expect(shown(state)).toEqual(['jonas view']);
});

it('with two changes for the same person should send them one after the other', async () => {
  const first = Promise.withResolvers<undefined>();
  const later = vi.fn(() => Promise.resolve());
  void state.change('mira', give(mira, 'edit'), () => first.promise);
  void state.change('mira', give(mira, 'view'), later);
  await Promise.resolve();
  const early = later.mock.calls.length;

  first.resolve(undefined);

  await vi.waitFor(() => {
    expect(later).toHaveBeenCalledOnce();
  });
  expect([early, shown(state)]).toEqual([0, ['mira view']]);
});

it('with a change saved and the list impossible to load should still show it', async () => {
  vi.mocked(loadAccess).mockRejectedValue(new Error('offline'));

  await expect(state.change('mira', give(mira, 'edit'), () => Promise.resolve())).rejects.toThrow(
    'offline',
  );

  expect(shown(state)).toEqual(['mira edit']);
});

it('with an answer from before the last change should keep the newer list', async () => {
  const older = Promise.withResolvers<AccessList>();
  const newer = give(jonas, 'view')(give(mira, 'edit')(empty));
  vi.mocked(loadAccess).mockReturnValueOnce(older.promise).mockResolvedValueOnce(newer);
  const first = state.change('mira', give(mira, 'edit'), () => Promise.resolve());
  await state.change('jonas', give(jonas, 'view'), () => Promise.resolve());

  older.resolve(give(mira, 'edit')(empty));
  await first;

  expect(shown(state)).toEqual(['mira edit', 'jonas view']);
});

it('ZUG-12 AK3: with a slow answer for one person should already send the change for another', async () => {
  const other = vi.fn(() => Promise.resolve());
  void state.change('mira', give(mira, 'edit'), () => Promise.withResolvers<never>().promise);

  void state.change('jonas', give(jonas, 'view'), other);

  await vi.waitFor(() => {
    expect(other).toHaveBeenCalledOnce();
  });
  expect([state.isSaving('mira'), state.isSaving('jonas'), state.isWaiting()]).toEqual([
    true,
    false,
    true,
  ]);
});

it('ZUG-12 AK3: with a right changed should tell that links may show it, but not if it is refused', async () => {
  const afterChange = vi.fn<() => void>();
  vi.mocked(loadAccess).mockResolvedValue(empty);
  const list = useAccessList('board', afterChange);
  const refused = list.change('mira', give(mira, 'edit'), () =>
    Promise.reject(new Error('refused')),
  );
  await expect(refused).rejects.toThrow('refused');
  const before = afterChange.mock.calls.length;

  await list.change('mira', give(mira, 'edit'), () => Promise.resolve());

  expect([before, afterChange.mock.calls.length]).toEqual([0, 1]);
});

it('ZUG-04 AK3: with rights changed elsewhere should show them once asked again', async () => {
  state.take(give(mira, 'edit')(empty));
  vi.mocked(loadAccess).mockResolvedValue(give(mira, 'view')(empty));

  await state.reload();

  expect(shown(state)).toEqual(['mira view']);
});

it('with the dialog closed before the answer should not ask for the list again', async () => {
  const answer = Promise.withResolvers<undefined>();
  const scope = effectScope();
  const closed = scope.run(() => useAccessList('board')) ?? state;
  const changing = closed.change('mira', give(mira, 'edit'), () => answer.promise);
  scope.stop();

  answer.resolve(undefined);
  await changing;

  expect(loadAccess).not.toHaveBeenCalled();
});

it('with the dialog closed before a refusal should not ask for the list again', async () => {
  const answer = Promise.withResolvers<undefined>();
  const scope = effectScope();
  const closed = scope.run(() => useAccessList('board')) ?? state;
  const changing = closed.change('mira', give(mira, 'edit'), () => answer.promise);
  scope.stop();

  answer.reject(new Error('refused'));

  await expect(changing).rejects.toThrow('refused');
  expect(loadAccess).not.toHaveBeenCalled();
});
