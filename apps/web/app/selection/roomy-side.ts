import type { Rect } from '@zukumi/model';
import { computed, onScopeDispose, shallowRef, watch, type ComputedRef } from 'vue';

export type PanelSide = 'top' | 'bottom';

type Edges = Pick<Rect, 'y' | 'height'>;

/** Between a panel and its button. */
export const panelOffset = 10;

/** Between a panel and the edge of the board. */
export const panelPadding = 8;

const opposite = { top: 'bottom', bottom: 'top' } as const;

/** Stays on its side if all of the panel fits there. Otherwise it takes the one with more room. */
export function roomySide(side: PanelSide, needed: number, button: Edges, board: Edges): PanelSide {
  const taken = panelOffset + panelPadding;
  const room = {
    top: button.y - board.y - taken,
    bottom: board.y + board.height - button.y - button.height - taken,
  };
  return room[side] < needed && room[opposite[side]] > room[side] ? opposite[side] : side;
}

/** Follows the contents of an open panel, which may load late or unfold. */
export function useRoomySide(
  panel: () => HTMLElement | null,
  button: () => HTMLElement | null,
  wanted: () => PanelSide,
): ComputedRef<PanelSide> {
  const chosen = shallowRef<PanelSide | null>(null);

  function choose(): void {
    const [content, opener] = [panel(), button()];
    const board = document.querySelector('[data-area="canvas"]');
    if (content === null || opener === null || board === null) return;
    // The whole height, also of what has to scroll so far.
    const needed = content.scrollHeight;
    chosen.value = roomySide(
      chosen.value ?? wanted(),
      needed,
      opener.getBoundingClientRect(),
      board.getBoundingClientRect(),
    );
  }

  const observer = new ResizeObserver(choose);
  watch(panel, (content) => {
    observer.disconnect();
    chosen.value = null;
    if (content !== null) observer.observe(content);
  });
  onScopeDispose(() => {
    observer.disconnect();
  });
  return computed(() => chosen.value ?? wanted());
}
