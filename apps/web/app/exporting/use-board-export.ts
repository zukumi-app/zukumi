import { tableCells, toCsv, type DocumentView, type Id, type ObjectOf } from '@zukumi/model';
import type { BoardDetails, PeopleOnBoard } from '@zukumi/model/service';
import { languages, sourceLanguage } from '~~/i18n/languages';
import { saveFile } from '~/api/save-file';
import { dismissTopic, showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { rememberPerson } from '~/session/same-person';
import { alternativeOf } from './alternative';
import { openBoardExport, type OpenedExport } from './board-export';
import { fileNameOf, filesOf, type Format, type Look } from './choices';
import { csvFile } from './csv-file';

type Drawings = Awaited<ReturnType<OpenedExport['draw']>>;

export interface ExportedBoard {
  readonly board: BoardDetails;
  /** As it is now. */
  readonly view: () => DocumentView;
  /** Result of the last vote. Empty as long as people are voting. */
  readonly votes: ReadonlyMap<Id, number>;
  /** Whether people may be named now. */
  readonly mayName: () => boolean;
  readonly nameOf: (account: Id) => string | null;
  /** Nobody while nobody may be named. */
  readonly loadPeople: () => Promise<PeopleOnBoard>;
  readonly loadPicture: (media: Id) => Promise<ImageBitmap>;
}

export interface BoardSaving {
  /** Null until fonts and code are there. */
  readonly source: Readonly<ShallowRef<OpenedExport | null>>;
  readonly hasFailed: ShallowRef<boolean>;
  /** The file that is being made. */
  readonly working: Readonly<ShallowRef<Format | null>>;
  decimal: (value: number) => string;
  fail: (error: unknown) => void;
  /** Answers whether the browser has got everything. */
  save: (
    format: Format,
    /** Those that are there, or how to draw them. */
    wanted: Drawings | (() => Promise<Drawings>),
    look: Look,
    /** The only object in it, whose rows and columns then make up the file. */
    table?: ObjectOf<'table'> | null,
  ) => Promise<boolean>;
}

interface Wish {
  readonly format: Format;
  readonly wanted: Drawings | (() => Promise<Drawings>);
  readonly look: Look;
  readonly table: ObjectOf<'table'> | null;
}

/** What outlives the component as long as a file is being made. */
class OpenExport {
  readonly source = shallowRef<OpenedExport | null>(null);
  readonly working = shallowRef<Format | null>(null);
  /** Of people in charge of cards, also of those who have left. */
  names: ReadonlyMap<Id, string> = new Map();
  #isClosed = false;
  #attempts = 0;

  hasClosed(): boolean {
    return this.#isClosed;
  }

  /** Lets go of the one before, and answers how to hand over the next one. */
  begin(): (opened: OpenedExport) => void {
    const { value: former } = this.source;
    this.source.value = null;
    if (this.working.value === null) former?.close();
    this.#attempts += 1;
    const attempt = this.#attempts;
    return (opened) => {
      if (this.#isClosed || attempt !== this.#attempts) opened.close();
      else this.source.value = opened;
    };
  }

  /** Answers whether something is still being made. */
  close(): boolean {
    this.#isClosed = true;
    if (this.working.value !== null) return true;
    this.source.value?.close();
    return false;
  }

  finish(opened: OpenedExport): void {
    this.working.value = null;
    const { value: current } = this.source;
    if (opened !== current) opened.close();
    if (this.#isClosed) current?.close();
  }
}

/** Stays the same, whatever happens on the board. */
function stillOf(view: DocumentView): DocumentView {
  const objects = new Map(
    [...view.ids()].flatMap((id) => view.get(id) ?? []).map((object) => [object.id, object]),
  );
  return { size: objects.size, get: (id) => objects.get(id), ids: () => objects.keys() };
}

/** Opens the board as it is now, and again once something in it may no longer be seen. */
function useStill(
  { view, mayName }: ExportedBoard,
  open: (still: DocumentView) => void,
): () => void {
  const still = shallowRef(stillOf(view()));
  const hasLost = computed(() => {
    const now = view();
    return [...still.value.ids()].some((id) => now.get(id) === undefined);
  });
  function start(): void {
    still.value = stillOf(view());
    open(still.value);
  }
  watch([hasLost, mayName], ([isLost, isNamed], [, wasNamed]) => {
    if (isLost || isNamed !== wasNamed) start();
  });
  return start;
}

/**
 * Files of the board as it is when the component appears, without what has been taken away since.
 * One that is being made outlives it.
 */
export function useBoardExport(exported: ExportedBoard): BoardSaving {
  const text = useText();
  const region = useFormats();
  const make = useMaking(exported);
  const open = useOpening(exported, decimal);
  const state = new OpenExport();
  const { source, working } = state;
  const hasFailed = shallowRef(false);

  function decimal(value: number): string {
    return new Intl.NumberFormat(region.value, { maximumFractionDigits: 1 }).format(value);
  }

  function fail(error: unknown): void {
    reportError(error);
    hasFailed.value = true;
  }

  const save: BoardSaving['save'] = async (format, wanted, look, table = null) => {
    const { value: opened } = source;
    if (state.hasClosed() || working.value !== null || opened === null) return false;
    const isSamePerson = rememberPerson();
    working.value = format;
    hasFailed.value = false;
    // People have to see that something happens before the work begins.
    await nextTick();
    try {
      return await make(state, opened, { format, wanted, look, table }, isSamePerson);
    } catch (error) {
      fail(error);
      // The dialog that would say so is gone.
      if (state.hasClosed()) showNotice({ text: text('exporting.failed'), topic: 'export' });
      return false;
    } finally {
      state.finish(opened);
    }
  };

  const start = useStill(exported, (still) => {
    open(state, still).catch(fail);
  });
  onMounted(start);
  onBeforeUnmount(() => {
    if (!state.close()) return;
    showNotice({ text: text('exporting.working'), stays: true, topic: 'export' });
  });

  return { source, hasFailed, working, decimal, fail, save };
}

function useOpening(
  { board, votes, nameOf, loadPicture }: ExportedBoard,
  decimal: (value: number) => string,
): (into: OpenExport, view: DocumentView) => Promise<void> {
  const text = useText();
  const { locale } = useI18n();
  return async (into, view) => {
    const take = into.begin();
    const spoken = languages.find(({ code }) => code === locale.value)?.code ?? sourceLanguage;
    const results = [...votes].map(([object, count]) => {
      const alternative = { text: text('exporting.votes', { count }), language: spoken };
      return [object, { text: decimal(count), alternative }] as const;
    });
    const opened = await openBoardExport({
      view,
      name: board.name,
      language: board.language,
      votes: new Map(results),
      personName: nameOf,
      describe: (object) =>
        alternativeOf(object, view, text, { board: board.language, names: spoken }),
      loadPicture,
      writeTable: (objects) =>
        csvFile(
          objects,
          { get: (id) => view.get(id), votes },
          text,
          (person) => into.names.get(person) ?? '',
        ),
      onError: reportError,
    });
    take(opened);
  };
}

/** Makes the files and hands them to the browser. Answers whether it has got everything. */
function useMaking({
  board,
  loadPeople,
}: ExportedBoard): (
  state: OpenExport,
  opened: OpenedExport,
  wish: Wish,
  isSamePerson: () => boolean,
) => Promise<boolean> {
  const text = useText();
  const personName = usePersonName();

  return async (state, opened, { format, wanted, look, table }, isSamePerson) => {
    const drawings = typeof wanted === 'function' ? await wanted() : wanted;
    if (drawings.length === 0) {
      dismissTopic('export');
      return false;
    }
    if (format === 'csv' && table === null) {
      const { people } = await loadPeople();
      state.names = new Map(people.map((person) => [person.id, personName(person)]));
    }
    for (const file of filesOf(format, drawings)) {
      const content =
        format === 'csv' && table !== null
          ? new Blob([toCsv(tableCells(table))], { type: 'text/csv' })
          : await opened.create(format, file.drawings, look);
      // Nothing of the board is left behind for whoever comes next.
      if (!isSamePerson()) {
        dismissTopic('export');
        return false;
      }
      saveFile(content, fileNameOf([board.name, file.title ?? ''].join(' '), format));
    }
    showNotice({ text: text('exporting.finished'), topic: 'export' });
    return true;
  };
}
