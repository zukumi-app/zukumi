import type { GridSession } from '../contract.ts';
import type { GridChoice } from './grid-choice.ts';

/** A grid on the board, until the person confirms it or gives up. */
interface ShownGrid {
  readonly isShown: () => boolean;
  readonly show: () => void;
  readonly changed: () => void;
  readonly zoom: () => number;
  readonly save: () => void;
  readonly giveUp: () => void;
}

/** What the page can do with the grid while it is shown. */
export function gridSession(grid: GridChoice, shown: ShownGrid): GridSession {
  const ifOpen = (act: () => void): void => {
    if (shown.isShown()) act();
    shown.changed();
  };
  const choose = (act: () => void): void => {
    ifOpen(() => {
      const before = grid.columns;
      act();
      if (grid.columns !== before) shown.show();
    });
  };
  return {
    get columns() {
      return grid.columns;
    },
    step: (by) => {
      choose(() => {
        grid.step(by);
      });
    },
    widen: (by) => {
      choose(() => {
        grid.widen(by / shown.zoom());
      });
    },
    finish: () => {
      ifOpen(() => {
        shown.save();
      });
    },
    cancel: () => {
      ifOpen(() => {
        shown.giveUp();
      });
    },
  };
}
