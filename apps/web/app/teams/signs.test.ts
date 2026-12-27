import { teamSigns } from '@zukumi/model';
import { expect, it } from 'vitest';
import { signPaths } from './signs';

it('ZUG-07 AK2: with every sign on offer should draw each in its own way', () => {
  const drawn = new Set(teamSigns.map((sign) => signPaths[sign]));

  expect(drawn.size).toBe(teamSigns.length);
});
