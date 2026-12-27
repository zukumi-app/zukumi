import type { BoardView, Id, PersonRef, WorkshopPatch, WorkshopState } from '@zukumi/model';
import { computed, shallowRef, watch, type Ref } from 'vue';
import type { BoardHandle } from '../follow/gathering';
import { slideAfter, type Slide } from './slides';
import { useInvitation } from './use-invitation';

export interface PresentationPorts {
  readonly state: Readonly<Ref<WorkshopState | null>>;
  /** Asked for only while somebody presents or wants to. */
  readonly slides: Readonly<Ref<readonly Slide[]>>;
  readonly mayControl: Readonly<Ref<boolean>>;
  own(): Id | null;
  board(): Pick<BoardHandle, 'view' | 'show' | 'isBusy'> | null;
  change(patch: WorkshopPatch): Promise<void>;
  failed(error: unknown): void;
  /** The person looks at the slides from now on. */
  joined(): void;
  /** The slides are over for somebody who looked at them. */
  ended(): void;
  /** Somebody else turns the pages for the people who look at the slides. */
  handedOver(presenter: PersonRef): void;
}

/** Shows the slides to everybody who wants to see them, and lets one person turn the pages. */
export function usePresentation(ports: PresentationPorts) {
  const { state, slides, mayControl, own, board } = ports;
  const running = computed(() => state.value?.presentation ?? null);
  const isWatching = shallowRef(false);
  const isStartedHere = shallowRef(false);
  /** What the person saw before the first slide. */
  let before: BoardView | null = null;

  /** Turned to here, while the server does not know yet. */
  const wanted = shallowRef<Id | null>(null);
  let isSending = false;
  const frame = computed(() =>
    running.value === null ? null : (wanted.value ?? running.value.frame),
  );
  const index = computed(() =>
    frame.value === null ? -1 : slides.value.findIndex(({ id }) => id === frame.value),
  );
  let lastPlace = 0;
  watch(index, (place) => {
    if (place !== -1) lastPlace = place;
  });

  const invitation = useInvitation({ isBusy: () => board()?.isBusy() ?? false, join });

  function join(): void {
    if (isWatching.value || running.value === null) return;
    invitation.settle();
    before = board()?.view() ?? null;
    isWatching.value = true;
    ports.joined();
  }

  function leave(): void {
    invitation.settle();
    isWatching.value = false;
  }

  const isPresenting = computed(
    () => mayControl.value && running.value !== null && running.value.presenter.id === own(),
  );

  function begin(presenter: PersonRef, hasJustArrived: boolean): void {
    if (hasJustArrived || presenter.id === own()) join();
    else invitation.invite(presenter);
  }

  function finish(): void {
    const hasWatched = isWatching.value;
    leave();
    wanted.value = null;
    isStartedHere.value = false;
    if (!hasWatched) return;
    // Nobody is moved in the middle of a sentence.
    if (before !== null && board()?.isBusy() === false) board()?.show(before);
    ports.ended();
  }

  watch(
    state,
    (current, previous) => {
      const presentation = current?.presentation ?? null;
      const last = previous?.presentation ?? null;
      if (presentation !== null && last === null) begin(presentation.presenter, !previous);
      else if (presentation === null && last !== null) finish();
      else if (presentation !== null && presentation.presenter.id !== last?.presenter.id) {
        if (isWatching.value && presentation.presenter.id !== own()) {
          ports.handedOver(presentation.presenter);
        }
      }
    },
    { flush: 'sync', immediate: true },
  );

  /** Fast steps do not wait for each other, only the last one counts. */
  async function present(slide: Id, takesOver = false): Promise<void> {
    wanted.value = slide;
    if (isSending) return;
    isSending = true;
    let sent: Id | null = null;
    try {
      while (wanted.value !== null && wanted.value !== sent) {
        const isFirst = sent === null;
        sent = wanted.value;
        await ports.change({
          presentation: { frame: sent, ...(isFirst && takesOver && { takesOver: true }) },
        });
      }
    } catch (error) {
      ports.failed(error);
    } finally {
      isSending = false;
      wanted.value = null;
    }
  }

  return {
    /** The frame this person should see now. */
    slide: computed(() => (isWatching.value ? frame.value : null)),
    /** The slide everybody is at, also for somebody who does not look. */
    frame,
    presenter: computed(() => running.value?.presenter ?? null),
    /** Counts from one, `null` once the frame is gone. */
    number: computed(() => (index.value === -1 ? null : index.value + 1)),
    count: computed(() => (running.value === null ? 0 : slides.value.length)),
    title: computed(() => slides.value[index.value]?.name ?? null),
    call: invitation.state,
    isWatching,
    isPresenting,
    isStartedHere,
    join,
    leave,
    /** The person has moved the view. Whoever presents may do that. */
    strayed: () => {
      if (!isPresenting.value) leave();
    },
    /** Begins with the first slide, or takes over where somebody else is. */
    start: async () => {
      const place = index.value === -1 ? slides.value[0]?.id : frame.value;
      if (place === undefined || place === null) return;
      isStartedHere.value = true;
      await present(place, running.value !== null && !isPresenting.value);
      // Somebody who takes over may not have looked so far.
      if (isPresenting.value) join();
    },
    turn: async (step: 1 | -1) => {
      if (!isPresenting.value) return;
      const next = slideAfter(slides.value, frame.value, step, lastPlace);
      if (next !== undefined) await present(next.id);
    },
    end: async () => {
      wanted.value = null;
      try {
        await ports.change({ presentation: null });
      } catch (error) {
        ports.failed(error);
      }
    },
  };
}
export type Presentation = ReturnType<typeof usePresentation>;
