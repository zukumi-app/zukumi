import { prefersWebGpu } from '~/settings/web-gpu';
import type { Engine } from '@zukumi/engine';
import { saveVisit } from '~/api/routes';
import { openBoard } from '~/connection/open-board';
import { recallCarried } from '~/first-sentence/carried';
import { isMac } from '~/keyboard/platform';
import { useAskAgain } from '~/loading/use-ask-again';
import { untilLoaded } from '~/loading/retry';
import { showNotice } from '~/notice/notices';
import { currentMe, refreshSession } from '~/session/session';
import { templatesFrom, type ToolDefaults } from '~/toolbar/templates';
import { Desk, type DeskOptions } from '../desk';
import { linkedObject, openingOf } from '../opening';
import { emptyView } from '../readable';
import type { Pictures } from '~/media/use-pictures';
import type { CreateEngine, EngineLook, EngineRules } from '~/board/view/types';
import type { BoardCore } from './core';

export interface BoardConnectionPart {
  readonly requiredDefaults: () => ToolDefaults;
  readonly askAgainForParts: ReturnType<typeof useAskAgain>;
  readonly sendPictureAgain: (picture: Parameters<Pictures['sendAgain']>[0]) => Promise<void>;
  readonly applyLanguage: () => Promise<void>;
  readonly reconnect: () => void;
  readonly onVisibilityChange: () => void;
}

/** Goes on after an interruption. */
export function useBoardConnection(core: BoardCore): BoardConnectionPart {
  const { props } = core;

  function reconnect(): void {
    // After signing in again, the new session has an end of its own.
    if (core.phase.ended.value === 'signed_out') void refreshSession();
    core.desk?.session?.reconnect();
  }

  /** The person may have signed in again in the other window. */
  function onVisibilityChange(): void {
    // Whoever closes or reloads the page also hides it, and keeps the last characters.
    if (document.visibilityState === 'hidden') core.writing.writing.save();
    else if (core.phase.ended.value === 'signed_out') reconnect();
  }

  const askAgainForParts = useAskAgain();

  async function sendPictureAgain(picture: Parameters<Pictures['sendAgain']>[0]): Promise<void> {
    if (!(await core.contents.pictures.sendAgain(picture)))
      showNotice({ text: core.tellers.text('picture.gone') });
  }

  /** The language and its patterns change together, or people would see different lines. */
  async function applyLanguage(): Promise<void> {
    const boardLanguage = props.board.language;
    const { loadHyphenate } = await import('@zukumi/engine');
    const hyphenate = await loadHyphenate(boardLanguage);
    // Another language may have been chosen while the patterns were loading.
    if (boardLanguage === props.board.language)
      core.desk?.engine.update({ boardLanguage, hyphenate });
  }

  function requiredDefaults(): ToolDefaults {
    if (core.habits.defaults.value === null) throw new Error('A board needs a signed-in person');
    return core.habits.defaults.value;
  }

  return {
    requiredDefaults,
    askAgainForParts,
    sendPictureAgain,
    applyLanguage,
    reconnect,
    onVisibilityChange,
  };
}

export interface BoardLookPart {
  readonly engineLook: () => EngineLook;
  readonly engineRules: () => EngineRules;
}

/** How the canvas looks and works from the start. */
export function useBoardLook(core: BoardCore): BoardLookPart {
  const { props } = core;

  function engineLook(): EngineLook {
    return {
      load: (load) => untilLoaded(load, core.connection.askAgainForParts)(),
      loadMedia: core.contents.pictures.load,
      theme: core.tellers.colorMode.value === 'dark' ? 'dark' : 'light',
      reducedMotion: core.habits.isMotionReduced.value,
      laser: core.pointers.laserColor.value,
      wheel: core.habits.wheel.value,
      notePaper: core.habits.notePaper.value,
      prefersWebGpu: prefersWebGpu.value,
      authors: core.authorship.shownAuthors.value,
      figures: core.figures.figures.value,
      mayProtect: core.habits.mayProtect.value,
      ...core.toolbar.snapping.value,
    };
  }

  function engineRules(): EngineRules {
    return {
      addKey: isMac ? 'meta' : 'control',
      eraser: core.state.eraser.value,
      asksAssignee: core.naming.assigningState.value === 'on',
      isFixed: core.search.wouldBeRefused,
      closedPads: core.pads.closed.value,
      apart: core.objects.apart,
      slide: core.slide.shownSlide.value,
      // What somebody draws before the board is there would have nowhere to go.
      readOnly: true,
      boardLanguage: props.board.language,
      hyphenate: null,
      templates: templatesFrom(core.connection.requiredDefaults()),
      labels: core.labels.labels.value,
      newId: () => crypto.randomUUID(),
      ...core.readings.atStart,
    };
  }

  return { engineLook, engineRules };
}

export interface BoardOpeningPart {
  readonly deskOptions: (element: HTMLElement, createEngine: CreateEngine) => DeskOptions;
}

/** Joins the canvas with its board. */
export function useBoardOpening(core: BoardCore): BoardOpeningPart {
  const { props } = core;

  function deskOptions(element: HTMLElement, createEngine: CreateEngine): DeskOptions {
    return {
      createEngine: (handlers): Engine => {
        const engine = createEngine({
          host: element,
          ...core.look.engineLook(),
          ...core.look.engineRules(),
          ...handlers,
        });
        engine.camera.jumpTo(emptyView);
        return engine;
      },
      openSession: (events) =>
        openBoard(
          {
            board: props.board.id,
            person: currentMe.value?.person.id ?? '',
            right: props.board.right,
            clock: props.clock,
            loadDocument: props.loadDocument,
            askAgain: core.contents.askAgain,
          },
          events,
        ),
      nameOf: core.tellers.personName,
      linked: linkedObject(core.links.route.hash),
      lastView: openingOf(props.board),
      canvasSize: () => ({ width: element.clientWidth, height: element.clientHeight }),
      // The next visit starts elsewhere if this fails, nothing else is lost.
      saveView: (view) => {
        const size = { width: element.clientWidth, height: element.clientHeight };
        // A canvas that is not laid out has no size worth keeping.
        const visited = size.width > 0 && size.height > 0 ? { ...view, size } : view;
        void saveVisit(props.board.id, visited).catch(() => undefined);
      },
      listener: {
        ...core.changeEvents.changeEvents(),
        ...core.textEvents.textEvents(),
        ...core.textEvents.personEvents(),
        ...core.othersEvents.othersEvents(),
      },
    };
  }

  return { deskOptions };
}

export interface BoardStartPart {
  readonly start: (element: HTMLElement) => Promise<void>;
}

/** Opens the board. */
export function useBoardStart(core: BoardCore): BoardStartPart {
  const { props, later } = core;
  // It reports for the first time once there is a picture.
  watch(core.state.engineState, later.loadSoon, { once: true });

  async function start(element: HTMLElement): Promise<void> {
    // The canvas measures text, which only is right once the typeface is there. It tells about a
    // failure itself, and loads the italic one when a text needs it.
    const [{ createEngine }] = await Promise.all([
      import('@zukumi/engine'),
      document.fonts.load('16px Figtree').catch(() => undefined),
    ]);
    // The page may have been left meanwhile, and then nobody would end what begins here.
    if (core.elements.host.value !== element) return;
    core.desk = new Desk(core.opening.deskOptions(element, createEngine));
    core.desk.setIncognito(props.incognito);
    await core.desk.open();
    await recallFirstSentence(() => core.elements.host.value === element);
    if (core.elements.host.value !== element) return;
    core.desk.engine.update({ readOnly: !core.phase.mayEdit.value });
    core.authorship.authors.notice(core.desk.session?.view.ids() ?? []);
    core.readings.begin();
    core.links.forgetLink();
    void core.contents.pictures.begin(core.desk);
    core.desk.engine.setPins(props.pins);
    core.desk.setObstacles(core.elements.obstacles.value);
    core.desk.engine.setBadges(core.pads.badges.value);
    core.desk.choosePointers(core.pointers.pointers.value);
    await finishOpening(core.desk);
  }

  /** Without its code the text stays stored for the next time. */
  async function recallFirstSentence(isStillOpen: () => boolean): Promise<void> {
    const person = currentMe.value?.person.id ?? '';
    const ready = core.tellers.text('overview.first.ready');
    await recallCarried(person, props.board.id, ready, isStillOpen).catch(() => undefined);
  }

  async function finishOpening(opened: Desk): Promise<void> {
    const prepared = core.writing.writing.prepare(opened);
    try {
      await core.connection.applyLanguage();
    } catch {
      // Without the patterns the board stays of use. A missing text field is told about first.
      void prepared.then(untilLoaded(core.connection.applyLanguage, core.contents.askAgain));
    }
    await prepared;
    later.loadAhead();
    void core.figures.prepareFigures();
  }

  return { start };
}
