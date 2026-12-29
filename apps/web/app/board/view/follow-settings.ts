import { hasWebGpuFailed, prefersWebGpu } from '~/settings/web-gpu';
import { showNotice } from '~/notice/notices';
import { currentMe } from '~/session/session';
import { templatesFrom } from '~/toolbar/templates';
import type { PointerChoice } from '../desk';
import type { LaserSwitch } from '~/board/view/types';
import type { BoardCore } from './core';

export interface BoardPointersPart {
  readonly pointers: ComputedRef<PointerChoice>;
  readonly laserColor: ComputedRef<
    | 'ochre'
    | 'ocean'
    | 'violet'
    | 'green'
    | 'copper'
    | 'indigo'
    | 'berry'
    | 'olive'
    | 'umber'
    | 'slate'
    | 'plum'
    | 'graphite'
    | null
  >;
  readonly laser: ComputedRef<LaserSwitch | null>;
}

/** The pointers of the person and of others. */
export function useBoardPointers(core: BoardCore): BoardPointersPart {
  const { props } = core;

  /** Null takes the laser pointer away, also from whoever draws with it right now. */
  const laserColor = computed(() =>
    props.incognito === null ? (currentMe.value?.person.color ?? null) : null,
  );
  const laser = computed(() =>
    laserColor.value === null
      ? null
      : { isOn: core.state.engineState.value?.tool === 'laser', toggle: core.pointing.toggleLaser },
  );
  const pointers = computed<PointerChoice>(() => ({
    showOwn: currentMe.value?.preferences.showOwnPointer ?? true,
    others: core.tellers.otherPointers.areShown.value
      ? (props.incognito?.center ?? 'moving')
      : 'hidden',
  }));

  watch(pointers, (choice) => core.desk?.choosePointers(choice));

  watch(laserColor, (color) => core.desk?.engine.update({ laser: color }), { flush: 'sync' });

  watch(
    () => props.incognito,
    (mode) => core.desk?.setIncognito(mode),
    { flush: 'sync' },
  );

  watch(core.elements.obstacles, (rects) => core.desk?.setObstacles(rects));

  return { pointers, laserColor, laser };
}

export interface BoardKeyboardRoomPart {
  readonly heightBelow: ShallowRef<number>;
  readonly followCaret: () => void;
}

/** Makes room for the keyboard of a touch screen. */
export function useBoardKeyboardRoom(core: BoardCore): BoardKeyboardRoomPart {
  /** Height at the lower edge that is taken while somebody writes on a touch screen. */
  const heightBelow = shallowRef(0);

  watch(
    [core.elements.writingArea, core.elements.obstacles],
    ([area]) => {
      heightBelow.value = area?.offsetHeight ?? 0;
    },
    { flush: 'post' },
  );

  /** Brings what somebody writes in back into sight once there is less room for it. */
  function showWritten(): void {
    // The canvas learns about its own size in between.
    requestAnimationFrame(() => {
      const id = core.writing.writing.object.value;
      const isBesideCanvas = core.elements.panel.value?.contains(document.activeElement) === true;
      if (id === null || isBesideCanvas || core.desk === null) return;
      core.elements.measure();
      core.desk.setObstacles(core.elements.obstacles.value);
      const { camera } = core.desk.engine;
      camera.atOnce(() => {
        camera.ensureVisible(id);
      });
    });
  }

  /** The browser scrolls to the caret, but only the field. The view goes there instead, with everything on it. */
  function followCaret(): void {
    const field = core.elements.page.value;
    if (field === null || core.desk === null) return;
    const { scrollLeft: x, scrollTop: y } = field;
    if (x === 0 && y === 0) return;
    field.scrollTo(0, 0);
    const { camera } = core.desk.engine;
    const { center, zoom } = camera.view;
    camera.jumpTo({ zoom, center: { x: center.x + x / zoom, y: center.y + y / zoom } });
  }

  watch(
    [
      () => core.elements.canvasSize.value.width,
      () => core.elements.canvasSize.value.height,
      core.toolbarPlace.covered,
    ],
    showWritten,
  );

  watch(
    core.elements.writingArea,
    (area) => {
      if (area !== null && area.offsetHeight > 0) showWritten();
    },
    { flush: 'post' },
  );

  return { heightBelow, followCaret };
}

/** Tells the canvas what the person changes. */
export function useBoardEngineSettings(core: BoardCore): void {
  const { props } = core;

  watch(
    () => props.pins,
    (shown) => core.desk?.engine.setPins(shown),
  );

  watch(core.phase.mayEdit, (isAllowed) => {
    // Until the board is there, nobody can change it.
    if (core.desk !== null && core.desk.session !== null)
      core.desk.engine.update({ readOnly: !isAllowed });
  });

  watch(core.state.eraser, (takes) => core.desk?.engine.update({ eraser: takes }));

  watch(core.naming.assigningState, (state) =>
    core.desk?.engine.update({ asksAssignee: state === 'on' }),
  );

  watch(core.habits.wheel, (does) => core.desk?.engine.update({ wheel: does }));

  watch(core.habits.mayProtect, (isAllowed) => core.desk?.engine.update({ mayProtect: isAllowed }));

  watch(core.authorship.shownAuthors, (shown) => core.desk?.engine.update({ authors: shown }));

  watch(core.habits.notePaper, (paper) => core.desk?.engine.update({ notePaper: paper }));

  watch(prefersWebGpu, (isWanted) => core.desk?.engine.update({ prefersWebGpu: isWanted }));
  watch(
    () => core.state.engineState.value?.webGpu,
    (webGpu) => {
      if (webGpu === 'failed') hasWebGpuFailed.value = true;
    },
  );

  watch(core.toolbar.snapping, (changed) => core.desk?.engine.update(changed));

  watch(core.habits.isMotionReduced, (reducedMotion) =>
    core.desk?.engine.update({ reducedMotion }),
  );
  // At once, because a choice can place an object in the same moment.
  watch(
    core.habits.defaults,
    (changed) => {
      if (changed !== null) core.desk?.engine.update({ templates: templatesFrom(changed) });
    },
    { flush: 'sync' },
  );

  watch(
    () => core.state.engineState.value?.tool,
    (tool) => {
      if (tool !== 'shape') core.state.isShapePickerOpen.value = false;
    },
  );

  watch(
    () => core.tellers.colorMode.value,
    (scheme) => core.desk?.engine.update({ theme: scheme === 'dark' ? 'dark' : 'light' }),
  );
}

/** Tells the canvas about language and names. */
export function useBoardLanguage(core: BoardCore): void {
  const { props } = core;

  watch(
    () => props.board.language,
    () => {
      core.connection.applyLanguage().catch((error: unknown) => {
        showNotice({ text: core.tellers.problemText(error) });
      });
    },
  );
  const { locale } = useI18n();

  watch(
    [locale, core.connecting.ballot.badges, core.authorship.authors.names, () => props.incognito],
    () => core.desk?.engine.update({ labels: core.labels.labels.value }),
  );

  watch(
    () => core.authorship.authorDisplay.value,
    () => {
      core.authorship.authors.notice(core.desk?.session?.view.ids() ?? []);
    },
  );
}
