import type { Ref } from 'vue';
import type { BoardHandle, Gathering } from '~/follow/gathering';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import type { Powers } from '~/workshop/control';
import { useWorkshopProblemText } from '~/workshop/use-attempt';
import type { Workshop } from '~/workshop/use-workshop';
import { slideActionOf, slideKeyOf } from './slide-keys';
import { useFullScreen } from './use-full-screen';
import type { Slide } from './slides';
import { usePresentation, type Presentation } from './use-presentation';

interface PresentedBoard {
  readonly workshop: Workshop;
  readonly powers: Readonly<Ref<Powers>>;
  readonly gathering: Pick<Gathering, 'stop'>;
  readonly board: Readonly<Ref<BoardHandle | null>>;
  isLive: () => boolean;
}

interface BoardPresentation {
  readonly presentation: Presentation;
  readonly slides: Readonly<Ref<readonly Slide[]>>;
  readonly fullScreen: ReturnType<typeof useFullScreen>;
}

/** Joins the presentation with the open board, its keys and the full screen. */
export function useBoardPresentation({
  workshop,
  powers,
  gathering,
  board,
  isLive,
}: PresentedBoard): BoardPresentation {
  const text = useText();
  const explain = useWorkshopProblemText();
  const personName = usePersonName();
  const slides = computed(() => board.value?.frames() ?? []);
  const fullScreen = useFullScreen();
  const presentation = usePresentation({
    state: workshop.state,
    slides,
    mayControl: computed(() => powers.value.mayControl),
    own: () => currentMe.value?.person.id ?? null,
    board: () => board.value,
    // The bar is loaded later, and a page in the background shows nothing.
    isInvitationSeen: () =>
      isLive() &&
      document.visibilityState === 'visible' &&
      document.querySelector('[data-area="presentation"]') !== null,
    change: workshop.change,
    failed: (error) => {
      showNotice({ text: explain(error) });
    },
    joined: gathering.stop,
    ended: () => {
      showNotice({ text: text('presentation.ended') });
    },
    afterFullScreen: fullScreen.exitBefore,
    handedOver: (presenter) => {
      showNotice({ text: text('presentation.handedOver', { name: personName(presenter) }) });
    },
  });
  watch(presentation.slide, (shown) => {
    if (shown === null) fullScreen.exit();
  });
  useSlideKeys({ presentation, fullScreen }, board);

  return { presentation, slides, fullScreen };
}

/** The keys turn the pages wherever the focus is, unless something else needs them. */
function useSlideKeys(
  { presentation, fullScreen }: Omit<BoardPresentation, 'slides'>,
  board: PresentedBoard['board'],
): void {
  function actionFor(event: KeyboardEvent): ReturnType<typeof slideActionOf> {
    const canvas = document.querySelector<HTMLElement>('[data-area="canvas"]');
    if (presentation.slide.value === null || canvas === null) return null;
    if (board.value?.isBusy() === true) return null;
    const key = slideKeyOf(event, canvas);
    if (key === null) return null;
    return slideActionOf(key, {
      isFull: fullScreen.isOn.value,
      isPresenting: presentation.isPresenting.value,
    });
  }

  function onKeydown(event: KeyboardEvent): void {
    const action = actionFor(event);
    if (action === null) return;
    event.preventDefault();
    // The canvas would move the board or the selection as well.
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (action === 'leave_full_screen') fullScreen.exit();
    else if (action !== 'end') void presentation.turn(action === 'next' ? 1 : -1);
    else if (!fullScreen.isLeavingAt(event.timeStamp)) void presentation.end();
  }
  // Whoever drags something of the page listens at the window and takes escape first.
  document.addEventListener('keydown', onKeydown, { capture: true });
  onBeforeUnmount(() => {
    document.removeEventListener('keydown', onKeydown, { capture: true });
  });
}
