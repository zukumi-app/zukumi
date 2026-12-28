import { afterEach, expect, it } from 'vitest';
import { mountSetup } from '../board/test-support';
import { dismissNotices, notices } from './notices';
import { useProblem } from './use-problem';

afterEach(() => {
  dismissNotices();
});

const mount = () => mountSetup(() => useProblem((error) => `Refused: ${String(error)}`));

it('with the dialog open should leave it to the dialog to say what went wrong', () => {
  const { result, unmount } = mount();

  result.tell('last owner');

  expect(result.problem.value).toBe('last owner');
  expect(notices.value).toEqual([]);
  unmount();
});

it('with the dialog closed meanwhile should say it in a notice', () => {
  const { result, unmount } = mount();
  unmount();

  result.tell('last owner');

  expect(notices.value.map(({ text }) => text)).toEqual(['Refused: last owner']);
});
