import { isVeiled } from '../veil.ts';
import type { TransactionRule } from './rule.ts';

/** A veiled frame stays as it is, and nothing gets into it. */
export const keepVeiledFrames: TransactionRule = ({ before, after, isOnlyArranged, get }) => {
  if (isOnlyArranged) return null;
  const holder = after?.props.parent ?? null;
  const isIntoVeiled = holder !== null && isVeiled(get(holder));
  return isIntoVeiled || isVeiled(before) ? 'protected' : null;
};
