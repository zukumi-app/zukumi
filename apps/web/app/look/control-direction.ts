import { computed, inject, type ComputedRef, type Ref } from 'vue';
import { controlTextsKey, type ControlTexts } from './control-texts';

type Direction = ControlTexts['dir'];

/**
 * Stands in for the function by which menus, lists and other controls of the library learn from which
 * side they run. It follows the language of the person.
 */
export function useDirection(own?: Readonly<Ref<Direction | undefined>>): ComputedRef<Direction> {
  const texts = inject(controlTextsKey, undefined);
  return computed(() => own?.value ?? texts?.value.dir ?? 'ltr');
}
