import type { Figure } from '@zukumi/engine';
import type { ExportTarget } from '@zukumi/engine/export';
import type { DocumentView, Id, ObjectOf } from '@zukumi/model';
import type { BoardDetails, PeopleOnBoard } from '@zukumi/model/service';
import { languages, sourceLanguage } from '~~/i18n/languages';
import { dismissTopic, showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { readStill } from '~/reading/text-readings';
import { isPluginOn } from '~/session/plugins';
import { rememberPerson } from '~/session/same-person';
import { alternativeOf } from './alternative';
import { openBoardExport, type OpenedExport } from './board-export';
import type { Format, Look } from './choices';
import { csvFile } from './csv-file';
import { makeFiles, type ExportWish, type ShownExport } from './make-files';
import { hasLost, isOutdated, remainingOf, stillNow, type StillBoard } from './still-board';

export interface ExportedBoard {
  readonly board: BoardDetails;
  /** As it is now, also after the component has gone. */
  readonly view: () => DocumentView;
  /** Result of the last vote. Empty as long as people are voting. */
  readonly votes: ReadonlyMap<Id, number>;
  /** Whether people may be named now, also after the component has gone. */
  readonly mayName: () => boolean;
  /** Whether the board may be taken along now, also after the component has gone. */
  readonly mayExport: () => boolean;
  readonly nameOf: (account: Id) => string | null;
  /** Without anything that must not leave the house. */
  readonly figureOf: (account: Id) => Figure | null;
  /** Nobody while nobody may be named. */
  readonly loadPeople: () => Promise<PeopleOnBoard>;
  readonly loadPicture: (media: Id) => Promise<ImageBitmap>;
}

export interface BoardSaving {
  /** Null until fonts and code are there. */
  readonly source: Readonly<ShallowRef<OpenedExport | null>>;
  /** What the source shows. Never has anything again that has been taken away since. */
  readonly still: () => DocumentView;
  readonly hasFailed: ShallowRef<boolean>;
  /** The file that is being made. */
  readonly working: Readonly<ShallowRef<Format | null>>;
  /** Whether what the source shows may still be taken along. */
  mayTake: () => boolean;
  decimal: (value: number) => string;
  fail: (error: unknown) => void;
  /** Answers whether the browser has got everything. */
  save: (
    format: Format,
    targets: readonly ExportTarget[],
    look: Look,
    /** The only object in it, whose rows and columns then make up the file. */
    table?: ObjectOf<'table'> | null,
  ) => Promise<boolean>;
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

  /** Lets go of the one before. Of several on their way, only the last one counts. */
  async take(coming: Promise<OpenedExport>): Promise<void> {
    const { value: former } = this.source;
    this.source.value = null;
    if (this.working.value === null) former?.close();
    this.#attempts += 1;
    const attempt = this.#attempts;
    try {
      const opened = await coming;
      if (this.#isClosed || attempt !== this.#attempts) opened.close();
      else this.source.value = opened;
    } catch (error) {
      if (attempt === this.#attempts) throw error;
      reportError(error);
    }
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

/** Opens the board as it is now, and again without whatever may no longer be seen. */
function useStill(
  { view, mayName }: ExportedBoard,
  open: (still: StillBoard) => void,
): { readonly still: Readonly<ShallowRef<StillBoard>>; readonly start: () => void } {
  const still = shallowRef(stillNow(view(), mayName()));
  const isLessThere = computed(() => hasLost(still.value, view()));
  watch([isLessThere, mayName], ([isLost, isNamed], [, wasNamed]) => {
    if (!isLost && isNamed === wasNamed) return;
    still.value = remainingOf(still.value, view(), isNamed);
    open(still.value);
  });
  const start = (): void => {
    open(still.value);
  };
  return { still, start };
}

/**
 * Files of the board as it is when the component appears, without what has been taken away since.
 * One that is being made outlives it.
 */
export function useBoardExport(exported: ExportedBoard): BoardSaving {
  const text = useText();
  const region = useFormats();
  const state = new OpenExport();
  const open = useOpening(exported, state, decimal);
  const isSamePerson = rememberPerson();
  // Nothing of the board is left behind for whoever comes next.
  const mayExport = (): boolean => isSamePerson() && exported.mayExport();
  const make = useMaking({ ...exported, mayExport }, state, open, isSamePerson);
  const { source, working } = state;
  const hasFailed = shallowRef(false);

  function decimal(value: number): string {
    return new Intl.NumberFormat(region.value, { maximumFractionDigits: 1 }).format(value);
  }

  function fail(error: unknown): void {
    reportError(error);
    hasFailed.value = true;
  }

  const save: BoardSaving['save'] = async (format, targets, look, table = null) => {
    const { value: opened } = source;
    if (state.hasClosed() || working.value !== null || opened === null) return false;
    const begun = { opened, still: still.value };
    const wish = { format, targets, look, table };
    working.value = format;
    hasFailed.value = false;
    // People have to see that something happens before the work begins.
    await nextTick();
    try {
      return await make(begun, wish);
    } catch (error) {
      fail(error);
      // The dialog that would say so is gone.
      if (state.hasClosed()) showNotice({ text: text('exporting.failed'), topic: 'export' });
      return false;
    } finally {
      state.finish(opened);
    }
  };

  const { still, start } = useStill(exported, (board) => {
    state.take(open(board.view)).catch(fail);
  });
  onMounted(start);
  onBeforeUnmount(() => {
    if (!state.close()) return;
    showNotice({ text: text('exporting.working'), stays: true, topic: 'export' });
  });

  return {
    ...{ source, hasFailed, working, decimal, fail, save },
    still: () => still.value.view,
    mayTake: () => mayExport() && !isOutdated(still.value, exported.view(), exported.mayName()),
  };
}

/** What plugins read in the board as it is at first. Less of it needs no other readings. */
function useReadings(): (view: DocumentView) => ReturnType<typeof readStill> {
  let readings: ReturnType<typeof readStill> | undefined;
  return (view) => {
    readings ??= readStill(view, isPluginOn);
    return readings;
  };
}

function useOpening(
  { board, votes, nameOf, figureOf, loadPicture }: ExportedBoard,
  state: OpenExport,
  decimal: (value: number) => string,
): (view: DocumentView) => Promise<OpenedExport> {
  const text = useText();
  const { locale } = useI18n();
  const readingsOf = useReadings();
  return async (view) => {
    const spoken = languages.find(({ code }) => code === locale.value)?.code ?? sourceLanguage;
    const results = [...votes].map(([object, count]) => {
      const alternative = { text: text('exporting.votes', { count }), language: spoken };
      return [object, { text: decimal(count), alternative }] as const;
    });
    return openBoardExport({
      view,
      name: board.name,
      language: board.language,
      votes: new Map(results),
      personName: nameOf,
      figureOf,
      readings: await readingsOf(view),
      describe: (object) =>
        alternativeOf(object, view, text, { board: board.language, names: spoken }),
      loadPicture,
      writeTable: (objects) =>
        csvFile(
          objects,
          { get: (id) => view.get(id), votes },
          text,
          (person) => state.names.get(person) ?? '',
        ),
      onError: reportError,
    });
  };
}

/** Makes the files and tells how it went. Answers whether the browser has got everything. */
function useMaking(
  { board, view, mayName, mayExport, loadPeople }: ExportedBoard,
  state: OpenExport,
  open: (view: DocumentView) => Promise<OpenedExport>,
  isSamePerson: () => boolean,
): (begun: ShownExport, wish: ExportWish) => Promise<boolean> {
  const text = useText();
  const personName = usePersonName();
  const learnNames = async (): Promise<void> => {
    const { people } = await loadPeople();
    state.names = new Map(people.map((person) => [person.id, personName(person)]));
  };
  const source = { name: board.name, view, mayName, mayExport, open, learnNames };

  return async (begun, wish) => {
    const hasSaved = await makeFiles(source, begun, wish);
    if (hasSaved) showNotice({ text: text('exporting.finished'), topic: 'export' });
    else if (isSamePerson() && !mayExport())
      showNotice({ text: text('board.exportRefused'), topic: 'export' });
    else dismissTopic('export');
    return hasSaved;
  };
}
