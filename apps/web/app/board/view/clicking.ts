import type { BoardObject, Point, Rect } from '@zukumi/model';
import { announce } from '~/announce/announcer';
import { textIn } from '~/outline/words';
import { useNoticeRoom } from '~/notice/use-notice-room';
import type { Press } from '~/selection/click-origin';
import { rectOnCanvas } from '~/rounds/visible-rect';
import type { BoardCore } from './core';

export interface BoardClickPart {
  readonly written: ComputedRef<BoardObject | null>;
  readonly pressed: ShallowRef<Press | null>;
  readonly rememberClick: (event: PointerEvent) => void;
  readonly clicked: ComputedRef<Point | null>;
}

/** Where the person has clicked. */
export function useBoardClick(core: BoardCore): BoardClickPart {
  /** Where the pointer was used last. It moves with the board, as the selection does. */
  const clickedAt = shallowRef<Point | null>(null);
  const clicked = computed<Point | null>(() => {
    const state = core.state.engineState.value;
    if (clickedAt.value === null || state === null || state.selectedBy === 'keyboard') return null;
    return rectOnCanvas(
      { ...clickedAt.value, width: 0, height: 0 },
      state.view,
      core.elements.canvasSize.value,
    );
  });
  const pressed = shallowRef<Press | null>(null);

  /** Has to know before the canvas selects something. */
  function rememberClick(event: PointerEvent): void {
    const { type, clientX, clientY } = event;
    if (type === 'pointerdown') pressed.value = event;
    clickedAt.value = core.actionParts.pointerPlace.boardPoint({ x: clientX, y: clientY }) ?? null;
  }

  /** The object being written in, once it is on the board. */
  const written = computed<BoardObject | null>(() => {
    toValue(core.state.revision);
    const id = core.writing.writing.object.value;
    return id === null ? null : (core.desk?.session?.view.get(id) ?? null);
  });

  return { written, pressed, rememberClick, clicked };
}

export interface BoardBarPlacePart {
  readonly selectionBar: ShallowRef<{ readonly rect: Rect } | null>;
  readonly obstaclesWithBar: ComputedRef<readonly Rect[]>;
}

/** What the bar for the selection covers. */
export function useBoardBarPlace(core: BoardCore): BoardBarPlacePart {
  const selectionBar = shallowRef<{ readonly rect: Rect } | null>(null);

  /** For what stands at the selection next to its bar. */
  const obstaclesWithBar = computed(() =>
    selectionBar.value !== null
      ? [...core.elements.obstacles.value, selectionBar.value.rect]
      : core.elements.obstacles.value,
  );
  useNoticeRoom({
    canvas: core.elements.canvasSize,
    bars: core.elements.obstacles,
    engineState: core.state.engineState,
    selectionBar: () => selectionBar.value?.rect ?? null,
    isWriting: () => core.click.written.value !== null,
  });

  /** The frame around it only says something to those who see it. */
  watch(
    () => core.state.engineState.value?.chosenCaption ?? null,
    (field) => {
      const [connector] = core.objects.selected.value;
      if (field === null || connector === undefined) return;
      announce(core.tellers.text('connector.caption.chosen', { text: textIn(connector, field) }));
    },
  );

  return { selectionBar, obstaclesWithBar };
}
