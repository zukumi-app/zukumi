import { useOffered } from '~/settings/use-offered';

/** Whether this person chooses any colour and size, not only the usual ones. Everybody sees them. */
export function useFreeChoice(): ComputedRef<boolean> {
  const offered = useOffered();
  return computed(() => offered('freeChoice'));
}
