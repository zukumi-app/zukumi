import type { Id } from '@zukumi/model';
import type { BoardView, PersonRef, WorkshopPatch, WorkshopState } from '@zukumi/model/service';
import { computed, shallowRef, watch, type Ref } from 'vue';
import type { BoardHandle } from '../follow/gathering';
import { slideAfter, type Slide } from './slides';
import { useInvitation, type InvitationState } from './use-invitation';

export interface PresentationPorts {
  readonly state: Readonly<Ref<WorkshopState | null>>;
  /** Asked for only while somebody presents or wants to. */
  readonly slides: Readonly<Ref<readonly Slide[]>>;
  readonly mayControl: Readonly<Ref<boolean>>;
  own: () => Id | null;
  board: () => Pick<BoardHandle, 'view' | 'show' | 'isBusy'> | null;
  /** Whether an invitation reaches the person now. */
  isInvitationSeen: () => boolean;
  change: (patch: WorkshopPatch) => Promise<void>;
  failed: (error: unknown) => void;
  /** The person looks at the slides from now on. */
  joined: () => void;
  /** The slides are over for somebody who looked at them. */
  ended: () => void;
  /** Leaves the full screen and runs something once the board has the size it had before. */
  afterFullScreen: (run: () => void) => void;
  /** Somebody else turns the pages for the people who look at the slides. */
  handedOver: (presenter: PersonRef) => void;
}

export interface Presentation {
  /** The frame this person should see now. */
  readonly slide: Readonly<Ref<Id | null>>;
  /** The slide everybody is at, also for somebody who does not look. */
  readonly frame: Readonly<Ref<Id | null>>;
  readonly presenter: Readonly<Ref<PersonRef | null>>;
  /** Counts from one, `null` once the frame is gone. */
  readonly number: Readonly<Ref<number | null>>;
  readonly count: Readonly<Ref<number>>;
  readonly title: Readonly<Ref<string | null>>;
  readonly call: Readonly<Ref<InvitationState | null>>;
  readonly isWatching: Readonly<Ref<boolean>>;
  readonly isPresenting: Readonly<Ref<boolean>>;
  readonly isStartedHere: Readonly<Ref<boolean>>;
  join: () => void;
  leave: () => void;
  /** The person has moved the view. Whoever presents may do that. */
  strayed: () => void;
  /** Begins with the first slide, or takes over where somebody else is. */
  start: () => Promise<void>;
  turn: (step: 1 | -1) => Promise<void>;
  end: () => Promise<void>;
}

/** Shows the slides to everybody who wants to see them, and lets one person turn the pages. */
export function usePresentation(ports: PresentationPorts): Presentation {
  const { state, slides, mayControl, own } = ports;
  const running = computed(() => state.value?.presentation ?? null);
  const isStartedHere = shallowRef(false);
  const { wanted, present } = useTurning(ports);
  const frame = computed(() =>
    running.value === null ? null : (wanted.value ?? running.value.frame),
  );
  const { index, lastPlace } = usePlace(frame, slides);
  const { isWatching, join, leave, call } = useWatching(ports, () => {
    wanted.value = null;
    isStartedHere.value = false;
  });
  const isPresenting = computed(() => mayControl.value && running.value?.presenter.id === own());

  return {
    slide: computed(() => (isWatching.value ? frame.value : null)),
    frame,
    presenter: computed(() => running.value?.presenter ?? null),
    number: computed(() => (index.value === -1 ? null : index.value + 1)),
    count: computed(() => (running.value === null ? 0 : slides.value.length)),
    title: computed(() => slides.value[index.value]?.name ?? null),
    call,
    isWatching,
    isPresenting,
    isStartedHere,
    join,
    leave,
    strayed: () => {
      if (!isPresenting.value) leave();
    },
    start: async () => {
      // Without any slide left, somebody still has to be able to end what is running.
      const place = index.value === -1 ? (slides.value[0]?.id ?? frame.value) : frame.value;
      if (place === null) return;
      isStartedHere.value = true;
      await present(place, running.value !== null && !isPresenting.value);
      if (!isPresenting.value) return;
      // Somebody who takes over may not have looked so far.
      join();
      if (index.value === -1 && slides.value[0] !== undefined) await present(slides.value[0].id);
    },
    turn: async (step) => {
      if (!isPresenting.value) return;
      const next = slideAfter(slides.value, frame.value, step, lastPlace());
      if (next !== undefined) await present(next.id);
    },
    end: async () => {
      wanted.value = null;
      await ports.change({ presentation: null }).catch(ports.failed);
    },
  };
}

/** Where the frame is among the slides, and where it was if it is gone. */
function usePlace(
  frame: Readonly<Ref<Id | null>>,
  slides: PresentationPorts['slides'],
): { readonly index: Readonly<Ref<number>>; lastPlace: () => number } {
  const index = computed(() =>
    frame.value === null ? -1 : slides.value.findIndex(({ id }) => id === frame.value),
  );
  let last = 0;
  watch(index, (place) => {
    if (place !== -1) last = place;
  });
  return { index, lastPlace: () => last };
}

function useTurning({
  state,
  own,
  change,
  failed,
}: Pick<PresentationPorts, 'state' | 'own' | 'change' | 'failed'>): {
  /** Turned to here, while the server does not know yet. */
  readonly wanted: Ref<Id | null>;
  present: (slide: Id, takesOver?: boolean) => Promise<void>;
} {
  const wanted = shallowRef<Id | null>(null);
  let isSending = false;
  watch(
    () => state.value?.presentation?.presenter.id,
    (presenter) => {
      // Somebody else turns the pages now, so an answer on its way must not hold this person back.
      if (presenter !== undefined && presenter !== own()) wanted.value = null;
    },
    { flush: 'sync' },
  );

  async function sendAll(takesOver: boolean): Promise<void> {
    let sent: Id | null = null;
    while (wanted.value !== null && wanted.value !== sent) {
      const isTakingOver = takesOver && sent === null;
      sent = wanted.value;
      await change({
        presentation: { frame: sent, ...(isTakingOver && { takesOver: true }) },
      });
    }
  }

  return {
    wanted,
    /** Fast steps do not wait for each other, only the last one counts. */
    present: async (slide, takesOver = false) => {
      wanted.value = slide;
      if (isSending) return;
      isSending = true;
      try {
        await sendAll(takesOver);
      } catch (error) {
        failed(error);
      } finally {
        isSending = false;
        wanted.value = null;
      }
    },
  };
}

type Running = NonNullable<WorkshopState['presentation']>;

/** Whether this person looks at the slides, and what they saw before. */
function useWatching(
  ports: PresentationPorts,
  /** Nobody presents any more. */
  over: () => void,
): Pick<Presentation, 'isWatching' | 'join' | 'leave' | 'call'> {
  const { state, own, board, joined, ended, afterFullScreen, handedOver } = ports;
  const isWatching = shallowRef(false);
  /** What the person saw before the first slide. */
  let before: BoardView | null = null;
  const invitation = useInvitation({
    isBusy: () => board()?.isBusy() ?? false,
    isSeen: ports.isInvitationSeen,
    join,
  });

  function join(): void {
    if (isWatching.value || (state.value?.presentation ?? null) === null) return;
    invitation.settle();
    before = board()?.view() ?? null;
    isWatching.value = true;
    joined();
  }

  function leave(): void {
    invitation.settle();
    isWatching.value = false;
  }

  function finish(): void {
    const hasWatched = isWatching.value;
    leave();
    over();
    if (!hasWatched) return;
    const view = before;
    afterFullScreen(() => {
      // Nobody is moved in the middle of a sentence, or away from slides that have begun since.
      if (view === null || isWatching.value || board()?.isBusy() !== false) return;
      board()?.show(view);
    });
    ended();
  }

  function begin({ presenter }: Running): void {
    if (presenter.id === own()) join();
    else invitation.invite(presenter);
  }

  function goOn({ presenter }: Running, last: Running): void {
    if (presenter.id === last.presenter.id) return;
    // The next step of the agenda can put somebody in charge who has not looked so far.
    if (presenter.id === own()) join();
    else if (isWatching.value) handedOver(presenter);
    // The name in the invitation is another one, so the time to decide begins anew.
    else if (invitation.state.value?.type === 'announced') invitation.invite(presenter);
  }

  watchCourse(state, { arrive: join, begin, goOn, finish });

  return { isWatching, join, leave, call: invitation.state };
}

interface Course {
  /** The first state known here already has a presentation. */
  arrive: () => void;
  begin: (now: Running) => void;
  goOn: (now: Running, last: Running) => void;
  finish: () => void;
}

function watchCourse(
  state: PresentationPorts['state'],
  { arrive, begin, goOn, finish }: Course,
): void {
  watch(
    state,
    (current, previous) => {
      const [now, last] = [presentationIn(current), presentationIn(previous)];
      if (last !== null && last.id === now?.id) {
        goOn(now, last);
        return;
      }
      // The end of the one before may have got lost with the connection.
      if (last !== null) finish();
      if (now === null) return;
      if (isFirst(previous)) arrive();
      else begin(now);
    },
    { flush: 'sync', immediate: true },
  );
}

function presentationIn(state: WorkshopState | null | undefined): Running | null {
  return state?.presentation ?? null;
}

function isFirst(previous: WorkshopState | null | undefined): boolean {
  return previous === null || previous === undefined;
}
