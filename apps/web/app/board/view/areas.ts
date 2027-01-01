import { focusArea, focusKind, nextArea, shownAreas } from '~/keyboard/areas';
import type { BoardCore } from './core';

export interface BoardAreasPart {
  readonly leaveForNextArea: () => boolean;
}

/** Goes from one area of the page to the next. */
export function useBoardAreas(core: BoardCore): BoardAreasPart {
  /** While the bar measures itself nobody sees it, and nothing in it takes the focus. */
  const awaitsBar = computed(
    () =>
      core.bar.barBounds.value !== null &&
      !core.line.showsVotesOnly.value &&
      (core.barPlace.selectionBar.value === null ||
        core.barPlace.selectionBar.value.rect.width === 0),
  );

  function isOnCanvas(): boolean {
    return (
      core.elements.host.value !== null &&
      focusKind(document.activeElement, core.elements.host.value) === 'canvas'
    );
  }

  /** Says whether there is one. */
  function leaveForNextArea(): boolean {
    if (!isOnCanvas()) return goToNextArea();
    // The bar for what has just been selected appears with the next picture.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        goOnFromCanvas();
      });
    });
    return true;
  }

  function goOnFromCanvas(): void {
    // Meanwhile the person may have gone elsewhere.
    if (!isOnCanvas()) return;
    if (awaitsBar.value) watch(awaitsBar, goOnFromCanvas, { once: true, flush: 'post' });
    else goToNextArea();
  }

  function goToNextArea(): boolean {
    const area = nextArea(shownAreas(document), document.activeElement);
    if (area === null) return false;
    if (area === core.elements.host.value) core.desk?.engine.focus();
    else focusArea(area);
    return true;
  }

  return { leaveForNextArea };
}

/** The part of the page that holds an element. */
function areaOf(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return undefined;
  return target.closest<HTMLElement>('[data-area]')?.dataset['area'];
}

export interface BoardPressesPart {
  readonly onKeyup: (event: KeyboardEvent) => void;
  readonly onBlur: () => void;
  readonly onPointerdown: (event: PointerEvent) => void;
  readonly onFocusin: (event: FocusEvent) => void;
  readonly onCanvasClick: () => void;
  readonly cropSelected: () => void;
}

/** What clicks and released keys do. */
export function useBoardPresses(core: BoardCore): BoardPressesPart {
  const { releaseKey } = core.keys;

  /** A press on the object takes the focus from the field that waits for the next character. */
  function onCanvasClick(): void {
    // A key held for this click does not choose a tool as well.
    releaseKey.cancel();
    if (core.elements.host.value === null || !core.writing.writing.isReady()) return;
    if (focusKind(document.activeElement, core.elements.host.value) === 'canvas')
      core.writing.writing.resume();
  }

  /** What a double click does to texts, it does to pictures with their part shown. */
  function cropSelected(): void {
    const [only, other] = core.movable.movable.value;
    if (core.phase.mayEdit.value && other === undefined && only?.kind === 'image')
      core.movable.cropped.value = only;
  }

  function onKeyup(event: KeyboardEvent): void {
    releaseKey.release(event.code, event.timeStamp);
    core.keys.roomKey.release(event.code);
    if (event.key === ' ')
      core.keys.space.release(event.timeStamp, event.shiftKey, core.hasDraggedWithSpace);
  }

  function onBlur(): void {
    releaseKey.cancel();
    core.keys.roomKey.cancel();
    core.keys.space.cancel();
  }

  function onPointerdown({ target }: PointerEvent): void {
    core.wishes.mute.end();
    // Whoever drags holds the key, however short that is.
    releaseKey.cancel();
    const area = areaOf(target);
    if (area === 'canvas' || area === 'panel' || area === 'header') core.offers.leaveOffers();
    if (area === 'canvas') core.inserting.inserting.leaveList();
  }

  /** A panel opened from there needs the room. */
  function onFocusin({ target }: FocusEvent): void {
    if (areaOf(target) === 'header') core.offers.leaveOffers();
  }

  return { onKeyup, onBlur, onPointerdown, onFocusin, onCanvasClick, cropSelected };
}
