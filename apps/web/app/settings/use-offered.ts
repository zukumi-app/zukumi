import { currentMe } from '~/session/session';
import { isOffered, type BarOption } from './option-levels';

/** Tells which options the bars show this person. */
export function useOffered(): (option: BarOption, isInUse?: boolean) => boolean {
  return (option, isInUse) =>
    isOffered(option, currentMe.value?.preferences.level ?? 'simple', isInUse);
}
