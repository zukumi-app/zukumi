import { keyAlong, nextIndex } from './roving-focus';

interface Place {
  readonly row: number;
  readonly index: number;
}

/**
 * Where a key leads in a panel with rows of choices. Left and right stay in the row, up and down lead
 * to the next row, there to the chosen one or else to the same place. In a single row all arrows move.
 */
export function nextPlace(
  key: string,
  rows: readonly { readonly size: number; readonly chosen: number }[],
  { row, index }: Place,
): Place | null {
  if (rows.length > 1 && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const next = nextIndex(key, row, rows.length) ?? row;
    const { size, chosen } = rows[next] ?? { size: 1, chosen: 0 };
    return { row: next, index: chosen < 0 ? Math.min(index, size - 1) : chosen };
  }
  const along = nextIndex(key, index, rows[row]?.size ?? 1);
  return along === null ? null : { row, index: along };
}

const chosenChoice = '[aria-pressed="true"]:not(:disabled)';

/** The first chosen one of a panel. */
export function chosenIn(panel: Element | null): HTMLElement | null {
  return panel?.querySelector<HTMLElement>(chosenChoice) ?? null;
}

function rowsIn(panel: Element): HTMLButtonElement[][] {
  return [...panel.querySelectorAll('[role="group"]')]
    .map((row) =>
      [...row.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(
        (button) => button.closest('[role="group"]') === row && button.checkVisibility(),
      ),
    )
    .filter((row) => row.length > 0);
}

function placeIn(rows: readonly HTMLButtonElement[][], target: EventTarget | null): Place | null {
  for (const [row, buttons] of rows.entries()) {
    const index = buttons.findIndex((button) => button === target);
    if (index >= 0) return { row, index };
  }
  return null;
}

/** Moves the focus between the choices of a panel. Says whether the key had a meaning. */
export function moveBetweenChoices(event: KeyboardEvent, panel: Element): boolean {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const rows = rowsIn(panel);
  const place = placeIn(rows, event.target);
  if (place === null) return false;
  const sizes = rows.map((buttons) => ({
    size: buttons.length,
    chosen: buttons.findIndex((button) => button.matches(chosenChoice)),
  }));
  const next = nextPlace(keyAlong(event.key, panel), sizes, place);
  if (next === null) return false;
  rows[next.row]?.[next.index]?.focus();
  return true;
}
