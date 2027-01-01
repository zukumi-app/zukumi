import type { PersonRef } from '@zukumi/model/service';
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  type ComputedRef,
  type Ref,
} from 'vue';

export interface Suggestions {
  /** Only while there is somebody to suggest. */
  readonly isShown: ComputedRef<boolean>;
  readonly active: ComputedRef<PersonRef | undefined>;
  /** With `isAsked` the first one is active, so that Enter takes them. Otherwise nobody is. */
  open: (isAsked: boolean) => void;
  close: () => void;
  onKeydown: (event: KeyboardEvent) => void;
}

/** People below a field that a click into it shows. The focus stays in the field. */
export function useSuggestions(
  root: Readonly<Ref<HTMLElement | null>>,
  field: () => HTMLElement | null,
  persons: () => readonly PersonRef[],
  choose: (person: PersonRef) => void,
): Suggestions {
  const isOpen = shallowRef(false);
  const index = shallowRef(-1);
  const isShown = computed(() => isOpen.value && persons().length > 0);
  const active = computed(() => (isShown.value ? persons()[index.value] : undefined));

  function open(isAsked: boolean): void {
    isOpen.value = true;
    index.value = isAsked ? 0 : -1;
  }
  function close(): void {
    isOpen.value = false;
  }

  function move(step: 1 | -1): void {
    const { length } = persons();
    if (length === 0) return;
    if (!isShown.value) open(false);
    const from = step === 1 ? index.value : Math.max(index.value, 0);
    index.value = (from + step + length) % length;
    void nextTick(() => {
      root.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    });
  }

  function onArrow(event: KeyboardEvent): void {
    event.preventDefault();
    move(event.key === 'ArrowDown' ? 1 : -1);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') onArrow(event);
    else if (event.key === 'Tab') close();
    else if (event.key === 'Enter' && active.value !== undefined) {
      event.preventDefault();
      choose(active.value);
    } else if (event.key === 'Escape' && isShown.value) {
      // The dialog around it stays.
      event.stopPropagation();
      close();
    }
  }

  onAnyClick((target) => {
    if (target !== null && target === field()) open(false);
    else if (root.value?.contains(target) !== true) close();
  });
  return { isShown, active, open, close, onKeydown };
}

/** Only after the click has reached its target, which would move away otherwise. */
function onAnyClick(react: (target: Node | null) => void): void {
  const onClick = ({ target }: MouseEvent): void => {
    react(target instanceof Node ? target : null);
  };
  onMounted(() => {
    document.addEventListener('click', onClick);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('click', onClick);
  });
}
