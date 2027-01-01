import { strokeStyles } from '@zukumi/model';
import { expect, it } from 'vitest';
import { isOffered } from '../settings/option-levels';
import { lineStylesFor } from './line-style-choice';

const usual = ['solid', 'dashed', 'dotted'];

it.each([
  ['a lower level', 'dashed', 'advanced', usual],
  ['a lower level and a line that is double', 'double', 'advanced', [...usual, 'double']],
  ['lines that differ', undefined, 'advanced', usual],
  ['the highest level', 'solid', 'expert', strokeStyles],
] as const)(
  'OBJ-04 AK5: with %s should offer the right styles',
  (_case, chosen, level, expected) => {
    const styles = lineStylesFor(chosen, (option, isInUse) => isOffered(option, level, isInUse));

    expect(styles).toEqual(expected);
  },
);
