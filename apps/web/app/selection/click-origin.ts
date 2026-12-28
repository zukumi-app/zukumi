/** Where and when a pointer went down on the page. */
export type Press = Pick<PointerEvent, 'clientX' | 'clientY' | 'timeStamp'>;

type PressEvent = Press & Pick<PointerEvent, 'pointerType'>;

/** Like on the board itself. */
const longestDoubleClick = 500;
const reach = { mouse: 5, pen: 8, touch: 22 } as const;

/**
 * - `own`: aimed at the bar
 * - `late`: the click of a finger that has left the board. Browsers send it only afterwards.
 * - `second`: goes on with a double click that began on the board
 */
export type ClickOrigin = 'own' | 'late' | 'second';

/**
 * Tells which clicks on a bar were meant for the board, where a press has only just brought the bar
 * below the pointer. Without a last press on the board, no double click goes on.
 */
export function clickOrigins(lastOnBoard: () => Press | null): {
  press: (event: PressEvent) => void;
  originOf: (click: Pick<MouseEvent, 'detail'>) => ClickOrigin;
} {
  let last: Press | null = null;
  let isForeign = false;
  let followsForeign = false;
  let isQuick = false;

  /** Unless the bar has been pressed since. */
  const pressOnBoard = (): Press | null => {
    const board = lastOnBoard();
    return board !== null && board.timeStamp > (last?.timeStamp ?? -1) ? board : null;
  };

  return {
    press: (event) => {
      const before = pressOnBoard() ?? (isForeign && lastOnBoard() !== null ? last : null);
      followsForeign = before !== null;
      isQuick = before !== null && isRepeated(before, event);
      isForeign = isQuick;
      last = event;
    },
    originOf: ({ detail }) => {
      // The keyboard counts no clicks.
      if (detail === 0) return 'own';
      if (pressOnBoard() !== null) return 'late';
      // Browsers know how slow a double click may be, but do not count the taps of a finger.
      if (!isQuick && !(followsForeign && detail > 1)) return 'own';
      isForeign = true;
      return 'second';
    },
  };
}

function isRepeated(
  before: Press,
  { clientX, clientY, timeStamp, pointerType }: PressEvent,
): boolean {
  const distance = Math.hypot(clientX - before.clientX, clientY - before.clientY);
  const allowed =
    pointerType === 'touch' || pointerType === 'pen' ? reach[pointerType] : reach.mouse;
  return timeStamp - before.timeStamp < longestDoubleClick && distance < allowed;
}
