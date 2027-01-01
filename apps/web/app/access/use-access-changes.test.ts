import type { AccessList, PersonRef } from '@zukumi/model/service';
import { computed, shallowRef } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { mountSetup } from '../board/test-support';
import { ApiError } from '../api/request';
import { signedIn, somebody } from '../session/test-support';
import { changeEntry, changeMemberDefault, loadAccess } from './routes';
import { useAccessChanges, type AccessChanges } from './use-access-changes';

vi.mock('./routes');
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const lotte: PersonRef = { id: 'lotte', name: 'Lotte', color: 'berry', label: null };
const mira: PersonRef = { id: 'mira', name: 'Mira', color: 'ocean', label: null };
const entry = {
  person: lotte,
  right: 'edit',
  source: 'board_entry',
  entry: 'full',
  canReturn: true,
  staysWithoutEntry: false,
  linkRight: null,
} as const;
const nobody: AccessList = { memberDefault: null, memberCount: 0, entries: [] };

let changes: AccessChanges;

/** The list is loaded behind the reason of a failure. */
const answered = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

beforeEach(() => {
  vi.resetAllMocks();
  signedIn.value = somebody('aylin');
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'problem');
  const { result, unmount } = mountSetup(() => useAccessChanges('board', () => undefined));
  changes = result;
  changes.take(nobody);
  return () => {
    unmount();
    vi.unstubAllGlobals();
  };
});

it('ZUG-12 AK3: with full access chosen for a guest should say what the server gives', async () => {
  vi.mocked(changeEntry).mockResolvedValue(undefined);
  vi.mocked(loadAccess).mockResolvedValue({ ...nobody, entries: [entry] });

  await changes.setEntry(lotte, 'full');

  expect(changeEntry).toHaveBeenCalledExactlyOnceWith('board', 'lotte', 'full', {
    before: 'no_entry',
  });
  expect(changes.changed.value).toMatchObject({ person: lotte, before: null, now: 'edit' });
});

it('ZUG-12 AK3: with an entry removed should say so, also if some access remains', async () => {
  changes.take({ ...nobody, entries: [entry] });
  vi.mocked(changeEntry).mockResolvedValue(undefined);
  vi.mocked(loadAccess).mockResolvedValue({
    ...nobody,
    entries: [{ ...entry, right: 'view', source: 'link', entry: null, linkRight: 'view' }],
  });

  await changes.setEntry(lotte, null);

  expect(changeEntry).toHaveBeenCalledExactlyOnceWith('board', 'lotte', null, { before: 'full' });
  expect(changes.changed.value).toMatchObject({ person: lotte, before: 'full', now: null });
});

it.each(['offline', 'version_mismatch'] as const)(
  'ZUG-12 AK3: with a change that failed as %s should keep the reason, also if the list fails to load',
  async (code) => {
    const failure = new ApiError(code);
    vi.mocked(changeEntry).mockRejectedValue(failure);
    vi.mocked(loadAccess).mockRejectedValue(new ApiError('timed_out'));

    await changes.setEntry(lotte, 'view');
    await answered();

    expect(changes.problem.value).toBe(failure);
    expect(loadAccess).toHaveBeenCalledOnce();
  },
);

it('ZUG-12 AK3: with a change saved although its answer came too late should show it and the reason', async () => {
  const late = new ApiError('timed_out');
  vi.mocked(changeEntry).mockRejectedValue(late);
  vi.mocked(loadAccess).mockResolvedValue({ ...nobody, entries: [entry] });

  await changes.setEntry(lotte, 'edit');
  await answered();

  expect(changes.access.value?.entries).toEqual([entry]);
  expect(changes.problem.value).toBe(late);
});

it('ZUG-12 AK3: with an entry somebody else has removed already should take it away', async () => {
  const gone = new ApiError('not_found');
  changes.take({ ...nobody, entries: [entry] });
  vi.mocked(changeEntry).mockRejectedValue(gone);
  vi.mocked(loadAccess).mockResolvedValue(nobody);

  await changes.setEntry(lotte, null);
  await answered();

  expect(changes.access.value?.entries).toEqual([]);
  expect(changes.problem.value).toBe(gone);
});

it('ZUG-12 AK3: with a list that fails to load after a saved change should ask for it only once', async () => {
  vi.mocked(changeEntry).mockResolvedValue(undefined);
  vi.mocked(loadAccess).mockRejectedValue(new ApiError('offline'));

  await changes.setEntry(lotte, 'view');
  await answered();

  expect(loadAccess).toHaveBeenCalledOnce();
});

it('ZUG-12 AK3: with an entry somebody else has changed should show it and say so', async () => {
  const mismatch = new ApiError('version_mismatch');
  vi.mocked(changeEntry).mockRejectedValue(mismatch);
  vi.mocked(loadAccess).mockResolvedValue({ ...nobody, entries: [entry] });

  await changes.setEntry(lotte, 'view');
  await answered();

  expect(changes.access.value?.entries).toEqual([entry]);
  expect(changes.problem.value).toBe(mismatch);
});

it('ZUG-12 AK3: with a right for all members that failed should keep the reason', async () => {
  const offline = new ApiError('offline');
  vi.mocked(changeMemberDefault).mockRejectedValue(offline);
  vi.mocked(loadAccess).mockRejectedValue(new ApiError('timed_out'));

  changes.setDefault('view', 'team');
  await answered();

  expect(changes.problem.value).toBe(offline);
  expect(loadAccess).toHaveBeenCalledOnce();
});

it('ZUG-12 AK3: with an invitation answered after another change should still offer to undo that one', async () => {
  vi.mocked(loadAccess).mockResolvedValue(nobody);
  await changes.setEntry(lotte, 'view');

  await changes.showInvited({ person: mira, right: 'edit' });

  expect(changes.changed.value?.person).toEqual(lotte);
  expect(changes.invited.value?.person).toEqual(mira);
});
