import { languages, type Id } from '@zukumi/model';
import { createBoard } from '~/api/routes';
import { isFree } from '~/keyboard/free-focus';
import { carry } from './carried';
import { newSentence, unfinishedSentence } from './kept-sentence';
import { refusesPaste } from '~/writing/refused-paste';
import { useFullNotice } from '~/writing/use-full-notice';
import { SentenceField } from './sentence-field';

export interface FirstSentence {
  /** Something is written. */
  readonly isBegun: Readonly<ShallowRef<boolean>>;
  /** Why there is no board yet. */
  readonly problem: Readonly<ShallowRef<unknown>>;
  readonly tryAgain: () => void;
}

type Place = Readonly<Ref<HTMLElement | null>>;

/** Writing on the overview. The first character creates the board, and the field goes along to it. */
export function useFirstSentence(person: Id, boards: readonly Id[], place: Place): FirstSentence {
  const text = useText();
  const isBegun = shallowRef(false);
  const field = new SentenceField({
    person,
    sentence: unfinishedSentence(person, boards) ?? newSentence(),
  });
  watchEffect(() => {
    field.speak({ question: text('overview.first.question'), ready: text('overview.first.ready') });
  });
  const { element } = field;
  const { problem, create } = useCreation(field);

  function written(): void {
    isBegun.value = element.value !== '';
    // Half a character may still be taken back. After a failure the person decides.
    if (element.value.trim() !== '' && !field.isComposing && problem.value === null) void create();
  }

  const listening = new AbortController();
  const { signal } = listening;
  element.addEventListener('input', written, { signal });
  element.addEventListener('compositionend', written, { signal });
  const full = useFullNotice();
  // Also on the way to the board, where the field goes on without this page.
  element.addEventListener('paste', (event) => {
    refusesPaste(element, event, full);
  });
  globalThis.addEventListener(
    'online',
    () => {
      if (problem.value !== null) void create();
    },
    { signal },
  );
  onBeforeUnmount(() => {
    listening.abort();
  });
  useTabOrder(element, place, signal);
  usePlace(field, place);
  onMounted(() => {
    if (isFree(document.activeElement)) element.focus({ preventScroll: true });
    written();
  });

  return {
    isBegun,
    problem,
    tryAgain: () => {
      element.focus({ preventScroll: true });
      void create();
    },
  };
}

/** Creates the board and leads to it, together with the field. */
function useCreation(field: SentenceField): {
  problem: ShallowRef<unknown>;
  create: () => Promise<void>;
} {
  const { locale } = useI18n();
  const text = useText();
  const router = useRouter();
  const problem = shallowRef<unknown>(null);
  const now = { isCreating: false, isLeft: false };

  async function createEmpty(): Promise<Id> {
    const language = languages.find((offered) => offered === locale.value) ?? 'en';
    const name = text('board.untitled');
    const { id } = await createBoard({ name, language }, field.sentence.key);
    field.createdAs({ id, name });
    return id;
  }

  async function open(): Promise<void> {
    const id = field.sentence.board?.id ?? (await createEmpty());
    if (!now.isLeft) await navigateTo(`/boards/${id}`);
  }

  async function create(): Promise<void> {
    if (now.isCreating || now.isLeft) return;
    now.isCreating = true;
    problem.value = null;
    try {
      await open();
    } catch (error) {
      problem.value = error;
    } finally {
      now.isCreating = false;
    }
  }

  onBeforeUnmount(() => {
    now.isLeft = true;
    const { board } = field.sentence;
    if (board === null || router.currentRoute.value.params['id'] !== board.id) {
      field.close();
      return;
    }
    field.stay();
    carry(field);
  });

  return { problem, create };
}

/** The field hangs at the end of the document, but the keyboard finds it where the note is. */
function useTabOrder(element: HTMLElement, place: Place, signal: AbortSignal): void {
  let isPassing = false;
  element.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Tab' || event.isComposing) return;
      // The browser goes on from here.
      isPassing = true;
      place.value?.focus({ preventScroll: true });
      isPassing = false;
    },
    { signal },
  );
  onMounted(() => {
    place.value?.addEventListener(
      'focus',
      () => {
        if (!isPassing) element.focus();
      },
      { signal },
    );
  });
}

/** Keeps the field over its place in the page. */
function usePlace(field: SentenceField, place: Place): void {
  const show = (): void => {
    if (place.value?.isConnected === true) field.show(place.value.getBoundingClientRect());
  };
  const following = new ResizeObserver(show);
  onMounted(() => {
    // Whatever moves the note also changes the size of the page or of what is around the note.
    for (const moved of [document.body, place.value?.parentElement, place.value?.closest('main')]) {
      if (moved instanceof HTMLElement) following.observe(moved);
    }
    show();
    // The words decide about the size, so their typeface has to be there.
    void document.fonts.load(`16px Figtree`).then(show);
  });
  onUpdated(show);
  onBeforeUnmount(() => {
    following.disconnect();
  });
}
