import { moreTeamSigns, teamSigns } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { moreSignPaths } from './more-signs';
import { signGroups } from './sign-groups';
import { loadMoreSigns, markSignOf } from './sign-paths';
import { signPaths } from './signs';

it('ZUG-07 AK5: with every sign on offer should draw each in its own way', () => {
  const paths = [...Object.values(signPaths), ...Object.values(moreSignPaths)];

  expect(new Set(paths).size).toBe(teamSigns.length + moreTeamSigns.length);
  expect(paths.every((path) => /^M[\d .a-zA-Z-]+$/.test(path))).toBe(true);
});

it('ZUG-07 AK5: with the groups of the dialog should offer every sign exactly once', () => {
  const offered = signGroups.flatMap(({ signs }) => signs);

  expect(offered.toSorted()).toEqual([...teamSigns, ...moreTeamSigns].toSorted());
});

it('ZUG-07 AK5: with a team from before the letters should keep its sign', () => {
  expect(markSignOf({ name: 'Club', sign: 'key' })).toEqual({
    type: 'path',
    path: signPaths.key,
    grid: 20,
  });
});

it('ZUG-07 AK5: with letters chosen should take them from the name', () => {
  expect(markSignOf({ name: 'Repair corner', sign: 'leaf', icon: 'letters' })).toEqual({
    type: 'letters',
    letters: 'RC',
  });
});

it('ZUG-07 AK2, ZUS-06 AK1: with an icon this version does not know should show letters', () => {
  const sign = markSignOf({ name: 'Garden', sign: 'leaf', icon: 'rocket' });

  expect(sign).toEqual({ type: 'letters', letters: 'Ga' });
});

it('ZUG-07 AK5: with a further sign should draw it as soon as it has loaded', async () => {
  const team = { name: 'Garden', sign: 'leaf', icon: 'sprout' } as const;
  const before = markSignOf(team);

  await loadMoreSigns();

  expect(before).toEqual({ type: 'path', path: '', grid: 24 });
  expect(markSignOf(team)).toEqual({ type: 'path', path: moreSignPaths.sprout, grid: 24 });
});
