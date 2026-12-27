import {
  tableCells,
  toCsv,
  type BoardDetails,
  type DocumentView,
  type Id,
  type ObjectOf,
  type PeopleOnBoard,
} from '@zukumi/model';
import { languages, sourceLanguage } from '~~/i18n/languages';
import { saveFile } from '~/api/save-file';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { alternativeOf } from './alternative';
import { BoardExport } from './board-export';
import { fileNameOf, filesOf, type Format, type Look } from './choices';
import { csvFile } from './csv-file';

type Drawings = Awaited<ReturnType<BoardExport['draw']>>;

export interface ExportedBoard {
  readonly board: BoardDetails;
  readonly view: DocumentView;
  /** Result of the last vote. Empty as long as people are voting. */
  readonly votes: ReadonlyMap<Id, number>;
  readonly nameOf: (account: Id) => string | null;
  /** Nobody while nobody may be named. */
  readonly loadPeople: () => Promise<PeopleOnBoard>;
  readonly loadPicture: (media: Id) => Promise<ImageBitmap>;
}

/** Files of the board as it is when the component appears, until it is gone. */
export function useBoardExport({
  board,
  view,
  votes,
  nameOf,
  loadPeople,
  loadPicture,
}: ExportedBoard) {
  const text = useText();
  const personName = usePersonName();
  const { locale } = useI18n();
  const region = useFormats();

  /** Null until fonts and code are there. */
  const source = shallowRef<BoardExport | null>(null);
  const hasFailed = shallowRef(false);
  /** The file that is being made. */
  const working = shallowRef<Format | null>(null);
  let isClosed = false;
  /** Of people in charge of cards, also of those who have left. */
  let names: ReadonlyMap<Id, string> = new Map();

  function decimal(value: number): string {
    return new Intl.NumberFormat(region.value, { maximumFractionDigits: 1 }).format(value);
  }

  function fail(error: unknown): void {
    reportError(error);
    hasFailed.value = true;
  }

  async function open(): Promise<void> {
    const spoken = languages.find(({ code }) => code === locale.value)?.code ?? sourceLanguage;
    const results = [...votes].map(([object, count]) => {
      const alternative = { text: text('exporting.votes', { count }), language: spoken };
      return [object, { text: decimal(count), alternative }] as const;
    });
    const opened = await BoardExport.open({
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
          (person) => names.get(person) ?? '',
        ),
      onError: reportError,
    });
    if (isClosed) opened.close();
    else source.value = opened;
  }

  /** Answers whether the browser has got everything. */
  async function save(
    format: Format,
    drawings: Drawings,
    look: Look,
    /** The only object in it, whose rows and columns then make up the file. */
    table: ObjectOf<'table'> | null = null,
  ): Promise<boolean> {
    if (working.value !== null || source.value === null || drawings.length === 0) return false;
    working.value = format;
    hasFailed.value = false;
    // People have to see that something happens before the work begins.
    await nextTick();
    try {
      if (format === 'csv' && table === null) {
        const { people } = await loadPeople();
        names = new Map(people.map((person) => [person.id, personName(person)]));
      }
      for (const file of filesOf(format, drawings)) {
        const content =
          format === 'csv' && table !== null
            ? new Blob([toCsv(tableCells(table))], { type: 'text/csv' })
            : await source.value.create(format, file.drawings, look);
        if (isClosed) return false;
        saveFile(content, fileNameOf([board.name, file.title ?? ''].join(' '), format));
      }
      showNotice({ text: text('exporting.finished') });
      return true;
    } catch (error) {
      // Closing takes the pictures away from a file that is still being made.
      if (!isClosed) fail(error);
      return false;
    } finally {
      working.value = null;
    }
  }

  onMounted(() => {
    open().catch(fail);
  });
  onBeforeUnmount(() => {
    isClosed = true;
    source.value?.close();
  });

  return { source, hasFailed, working, decimal, fail, save };
}
