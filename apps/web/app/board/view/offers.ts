import type { BoardCore } from './core';
import { panelRoom } from './panel-room';

type Elements = 'toolbar' | 'offers' | 'zoomBar' | 'panel' | 'canvasSize' | 'measure';

interface Offering {
  readonly inserting: {
    readonly inserting: Pick<BoardCore['inserting']['inserting'], 'menu' | 'list' | 'closeList'>;
  };
  readonly state: Pick<BoardCore['state'], 'isShapePickerOpen'>;
  readonly tools: Pick<BoardCore['tools'], 'chooseTool'>;
  readonly models: Pick<BoardCore['models'], 'isSearchOpen' | 'isFrameListOpen' | 'isOutlineOpen'>;
  readonly elements: Pick<BoardCore['elements'], Elements>;
  readonly toolbar: {
    readonly arrangement: {
      readonly value: Pick<BoardCore['toolbar']['arrangement']['value'], 'toolbarSide'>;
    };
  };
}

export interface BoardOffersPart {
  /** Somebody goes on elsewhere. The tool stays. */
  readonly leaveOffers: () => void;
  /** Closes what lies on top, the list last. Says whether something was open. */
  readonly closeOffers: () => boolean;
  /** Height a panel can have in addition while something is open beside it. */
  readonly gained: ComputedRef<number>;
  /** On a narrow display only one of both is shown. What is in the panel stays. */
  readonly isPanelAway: ComputedRef<boolean>;
}

/** What opens at the toolbar, and what that means for a panel. */
export function useBoardOffers(core: Offering): BoardOffersPart {
  const { menu, list, closeList } = core.inserting.inserting;
  const { isShapePickerOpen } = core.state;
  const room = usePanelRoom(core);

  function leaveOffers(): void {
    menu.value = null;
    isShapePickerOpen.value = false;
  }

  function closeOffers(): boolean {
    if (menu.value !== null || isShapePickerOpen.value) {
      if (isShapePickerOpen.value) core.tools.chooseTool('select');
      leaveOffers();
      return true;
    }
    if (list.value === null) return false;
    closeList();
    return true;
  }

  const { isSearchOpen, isFrameListOpen, isOutlineOpen } = core.models;
  // Whoever opens a panel wants to see it, also where there is no room for both.
  watch(
    [isSearchOpen, isFrameListOpen, isOutlineOpen, () => list.value !== null],
    (now, before) => {
      if (now.some((isOpen, index) => isOpen && before[index] !== true)) leaveOffers();
    },
  );

  const isPanelAway = computed(
    () => (menu.value !== null || isShapePickerOpen.value) && !room.value.isBeside,
  );
  // It keeps its size, so nothing else would tell that it covers nothing.
  watch(isPanelAway, core.elements.measure, { flush: 'post' });

  return { leaveOffers, closeOffers, gained: computed(() => room.value.gained), isPanelAway };
}

function usePanelRoom({ elements, toolbar }: Offering): ShallowRef<ReturnType<typeof panelRoom>> {
  const room = shallowRef<ReturnType<typeof panelRoom>>({ isBeside: true, gained: 0 });
  const parts = [elements.toolbar, elements.offers, elements.zoomBar, elements.panel] as const;

  function measure(): void {
    const [bar, offers, zoom, panel] = parts.map((part) =>
      (part.value ?? null)?.getBoundingClientRect(),
    );
    const none = new DOMRect();
    const next = panelRoom({
      side: toolbar.arrangement.value.toolbarSide,
      toolbar: bar ?? none,
      offers: offers ?? none,
      zoom: zoom ?? none,
      panel: panel ?? none,
    });
    if (next.gained !== room.value.gained || next.isBeside !== room.value.isBeside)
      room.value = next;
  }

  const observer = new ResizeObserver(measure);
  watch(
    parts,
    (elementsNow, _before, onCleanup) => {
      for (const element of elementsNow) if (element !== null) observer.observe(element);
      onCleanup(() => {
        observer.disconnect();
      });
    },
    { immediate: true, flush: 'post' },
  );
  // A wider window moves the parts without changing their size.
  watch(elements.canvasSize, measure, { flush: 'post' });
  return room;
}
