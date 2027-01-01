import type { Rect } from '@zukumi/model';
import type { ToolbarSide } from '~/layout/slots';

/** Kept free between the toolbar and what it offers. */
const gap = 12;

export interface PanelRoom {
  /** What the toolbar offers lies beside the panel and takes nothing from it. */
  readonly isBeside: boolean;
  /** Height the panel can have in addition, next to what the toolbar offers. */
  readonly gained: number;
}

interface Measured {
  readonly side: ToolbarSide;
  readonly toolbar: Rect;
  /** What the chosen tool or a menu shows at the toolbar. */
  readonly offers: Rect;
  readonly zoom: Rect;
  readonly panel: Rect;
}

const areBeside = (a: Rect, b: Rect): boolean => a.x + a.width <= b.x || b.x + b.width <= a.x;

/** A panel ends at the toolbar, which grows with what it offers, also where nothing is in the way. */
export function panelRoom({ side, toolbar, offers, zoom, panel }: Measured): PanelRoom {
  const isShown = offers.height > 0 && panel.width > 0;
  if (!isShown) return { isBeside: true, gained: 0 };
  if (!areBeside(offers, panel)) return { isBeside: false, gained: 0 };
  if (side === 'left' || side === 'right') return { isBeside: true, gained: 0 };
  const isAboveZoom = side === 'bottom' && zoom.width > 0 && !areBeside(zoom, panel);
  // The view stands below the panel and can be higher than the bar, with its map.
  const free = isAboveZoom ? toolbar.height - zoom.height : Infinity;
  return { isBeside: true, gained: Math.max(0, Math.min(offers.height + gap, free)) };
}
