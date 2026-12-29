import type { BoardView } from '@zukumi/model/service';
import { shallowRef, watch, type Ref } from 'vue';
import type { NotesAhead } from '~/board/view/notes-ahead';
import type { BoardHandle } from '~/follow/gathering';
import type { RoundMoment } from './round-moment';

/** Seconds before the reveal at which the view changes. After that it stays as it is. */
const showsAt = 3;

export interface NotesAheadPorts {
  readonly moment: () => RoundMoment;
  readonly board: Pick<BoardHandle, 'isActing' | 'isBusy' | 'show' | 'view'>;
  loadAhead: () => Promise<NotesAhead>;
  /** Whether somebody else decides what the person sees. */
  isLed: () => boolean;
}

/** Decides during one countdown whether the view goes to the notes, and how the person says no. */
export function useNotesAhead({ moment, board, loadAhead, isLed }: NotesAheadPorts): {
  /** `stay` before the view changes, `back` once it has. */
  offer: Readonly<Ref<'stay' | 'back' | null>>;
  /** Both lead to the own place, so nobody goes wrong who clicks while one becomes the other. */
  keepOwnPlace: () => void;
  focusBoard: () => void;
} {
  const offer = shallowRef<'stay' | 'back' | null>(null);
  const ahead = shallowRef<NotesAhead | null>(null);
  let own: BoardView | null = null;
  let isDecided = false;

  function look({ round, count }: RoundMoment, notes: NotesAhead): void {
    if (isDecided) return;
    const isWanted = count !== null && count >= showsAt && !isLed() && notes.areOutOfView(round);
    offer.value = isWanted ? 'stay' : null;
    if (count !== null && count > showsAt) return;
    isDecided = true;
    if (isWanted) go(round, notes);
  }

  function go(round: RoundMoment['round'], notes: NotesAhead): void {
    offer.value = null;
    // An open field counts as well, because whoever thinks about a word is still writing.
    if (board.isBusy() || board.isActing()) return;
    own = board.view();
    if (own === null) return;
    notes.show(round);
    offer.value = 'back';
  }

  watch(
    [moment, ahead],
    ([now, notes]) => {
      if (notes !== null) look(now, notes);
    },
    { immediate: true },
  );
  void loadAhead().then((notes) => {
    ahead.value = notes;
  });

  return {
    offer,
    keepOwnPlace: () => {
      isDecided = true;
      offer.value = null;
      if (own !== null) board.show(own);
    },
    focusBoard: () => ahead.value?.focusBoard(),
  };
}
