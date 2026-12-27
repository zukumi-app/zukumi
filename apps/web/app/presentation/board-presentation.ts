import type { Ref } from 'vue';
import type { useGathering, BoardHandle } from '~/follow/gathering';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import type { Powers } from '~/workshop/control';
import { useWorkshopProblemText } from '~/workshop/use-attempt';
import type { Workshop } from '~/workshop/use-workshop';
import { slideActionOf, slideKeyOf } from './slide-keys';
import { useFullScreen } from './use-full-screen';
import { usePresentation } from './use-presentation';

/** Joins the presentation with the open board, its keys and the full screen. */
export function useBoardPresentation({
  workshop,
  powers,
  gathering,
  board,
}: {
  readonly workshop: Workshop;
  readonly powers: Readonly<Ref<Powers>>;
  readonly gathering: Pick<ReturnType<typeof useGathering>, 'stop'>;
  readonly board: Readonly<Ref<BoardHandle | null>>;
}) {
  const text = useText();
  const explain = useWorkshopProblemText();
  const personName = usePersonName();
  const slides = computed(() => board.value?.frames() ?? []);
  const presentation = usePresentation({
    state: workshop.state,
    slides,
    mayControl: computed(() => powers.value.mayControl),
    own: () => currentMe.value?.person.id ?? null,
    board: () => board.value,
    change: workshop.change,
    failed: (error) => {
      showNotice({ text: explain(error) });
    },
    joined: gathering.stop,
    ended: () => {
      showNotice({ text: text('presentation.ended') });
    },
    handedOver: (presenter) => {
      showNotice({ text: text('presentation.handedOver', { name: personName(presenter) }) });
    },
  });
  const { isPresenting, slide } = presentation;
  const fullScreen = useFullScreen();
  watch(slide, (shown) => {
    if (shown === null) fullScreen.exit();
  });

  function onKeydown(event: KeyboardEvent): void {
    const canvas = document.querySelector<HTMLElement>('[data-area="canvas"]');
    if (slide.value === null || canvas === null || board.value?.isBusy() === true) return;
    const key = slideKeyOf(event, canvas);
    if (key === null) return;
    const action = slideActionOf(key, {
      isFull: fullScreen.isOn.value,
      isPresenting: isPresenting.value,
    });
    if (action === null) return;
    event.preventDefault();
    // The canvas would move the board or the selection as well.
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (action === 'leave_full_screen') fullScreen.exit();
    else if (action !== 'end') void presentation.turn(action === 'next' ? 1 : -1);
    else if (!fullScreen.isLeavingAt(event.timeStamp)) void presentation.end();
  }
  globalThis.addEventListener('keydown', onKeydown, { capture: true });
  onBeforeUnmount(() => {
    globalThis.removeEventListener('keydown', onKeydown, { capture: true });
  });

  return { presentation, slides, fullScreen };
}
