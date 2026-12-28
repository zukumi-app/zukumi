import type {
  CanvasTools,
  Drawing,
  ExportTarget,
  VoteResult,
  Paper,
  Sheet,
} from '@zukumi/engine/export';
import type { BoardObject, DocumentView, Id, Language } from '@zukumi/model';
import type * as engineModule from '@zukumi/engine/export';
import type { Format, Look } from './choices';
import { embeddedFonts } from './embedded-fonts';
import { pictureAddress } from './picture-address';

type Engine = typeof engineModule;

export interface ExportSource {
  /** Everything this person sees, and nothing else. */
  readonly view: DocumentView;
  readonly name: string;
  /** Of the texts on the board. */
  readonly language: Language;
  personName: (account: Id) => string | null;
  /** Results of a vote that has ended. */
  readonly votes: ReadonlyMap<Id, VoteResult>;
  /** What people hear in place of an object without text. */
  describe: (object: BoardObject) => { text: string; language: Language } | null;
  loadPicture: (media: Id) => Promise<ImageBitmap>;
  /** The words on the board as a table, for objects in reading order. */
  writeTable: (objects: readonly BoardObject[]) => string;
  onError: (error: unknown) => void;
}

/** More objects take longer to draw than a page may stand still. */
const fewObjects = 500;
/** Without a connection a picture would never arrive. */
const LONGEST_WAIT = 15_000;

/** Turns the board as it is now into files. Nothing of it leaves the browser. */
export class BoardExport {
  readonly #engine: Engine;
  readonly #source: ExportSource;
  readonly #board: InstanceType<Engine['BoardDrawing']>;
  readonly #tools: Omit<CanvasTools, 'images'>;
  readonly #probe: HTMLElement;
  readonly #images = new Map<Id, ImageBitmap | null>();
  /** Missing pictures whose loading has come to an end, so that asking again can help. */
  readonly #lost = new Set<Id>();
  readonly #drawings = new Map<string, Promise<Drawing | null>>();
  #previews = 0;
  #isClosed = false;

  private constructor(
    engine: Engine,
    source: ExportSource,
    probe: HTMLElement,
    text: Awaited<ReturnType<Engine['createTextTools']>>,
  ) {
    this.#engine = engine;
    this.#source = source;
    this.#probe = probe;
    this.#tools = { document, measure: text.measure };
    this.#board = new engine.BoardDrawing(source.view, {
      text,
      language: source.language,
      votes: source.votes,
      personName: (account) => source.personName(account),
      describe: (object) => source.describe(object),
      onError: (error) => {
        source.onError(error);
      },
    });
  }

  static async open(source: ExportSource): Promise<BoardExport> {
    const [engine, { loadHyphenate }] = await Promise.all([
      import('@zukumi/engine/export'),
      import('@zukumi/engine'),
    ]);
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;';
    probe.setAttribute('aria-hidden', 'true');
    document.body.append(probe);
    try {
      const hyphenate = await loadHyphenate(source.language);
      const text = await engine.createTextTools(probe, source.language, hyphenate);
      return new BoardExport(engine, source, probe, text);
    } catch (error) {
      probe.remove();
      throw error;
    }
  }

  /** One for each target that contains something, with all pictures at hand. */
  async draw(targets: readonly ExportTarget[]): Promise<Drawing[]> {
    const drawn = await Promise.all(
      targets.map((target) => {
        const key = JSON.stringify(target);
        const known = this.#drawings.get(key) ?? this.#board.draw(target);
        this.#drawings.set(key, known);
        return known;
      }),
    );
    const drawings = drawn.filter((drawing) => drawing !== null);
    await Promise.all(this.#engine.picturesIn(drawings).map((media) => this.#load(media)));
    return drawings;
  }

  /** Pictures that stay blank because they could not be loaded. */
  missingIn(drawings: readonly Drawing[]): number {
    return this.#engine.picturesIn(drawings).filter((media) => this.#images.get(media) === null)
      .length;
  }

  /** Fills the canvas at once, or with many objects when all of them are drawn. */
  async preview(
    canvas: HTMLCanvasElement,
    drawing: Drawing,
    look: Look,
    room: number,
  ): Promise<void> {
    this.#previews += 1;
    const number = this.#previews;
    const { width, height } = drawing.view;
    const scale = (room * devicePixelRatio) / Math.max(width, height);
    const options = {
      ...look,
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      scale,
    };
    if (drawing.groups.length <= fewObjects) {
      this.#engine.drawOn(canvas, drawing, options, this.#canvasTools);
      return;
    }
    const hidden = document.createElement('canvas');
    try {
      await this.#engine.drawInTurns(hidden, drawing, options, this.#canvasTools);
    } catch (error) {
      // Closing takes the pictures away from a preview nobody looks at any more.
      if (this.#isClosed) return;
      throw error;
    }
    // The person may have chosen something else meanwhile.
    if (this.#isClosed || number !== this.#previews) return;
    canvas.width = options.width;
    canvas.height = options.height;
    canvas.getContext('2d')?.drawImage(hidden, 0, 0);
  }

  smallestText(drawings: readonly Drawing[]): number | null {
    const sizes = drawings
      .map((drawing) => this.#engine.smallestTextInPoints(drawing))
      .filter((size) => size !== null);
    return sizes.length === 0 ? null : Math.min(...sizes);
  }

  isHardToRead(points: number): boolean {
    return this.#engine.isHardToRead(points);
  }

  /** The sizes that differ for this drawing, with their pixels. */
  sizesOf({ view }: Drawing): { scale: Look['scale']; width: number; height: number }[] {
    return this.#engine.usefulScales(view).map((scale) => {
      const { width, height } = this.#engine.pictureSize(view, scale);
      return { scale, width, height };
    });
  }

  /** One sheet for each drawing, or as many as they need to be as large as on the screen. */
  sheetsOf(drawings: readonly Drawing[], paper: Paper, isSpread: boolean): Sheet[] {
    return drawings.flatMap((drawing) =>
      isSpread
        ? this.#engine.onSeveralSheets(drawing, paper)
        : this.#engine.onOneSheet(drawing, paper),
    );
  }

  smallestPrintedText(sheets: readonly Sheet[]): number | null {
    return this.#engine.smallestPrintedText(sheets);
  }

  drawSheet(sheet: Sheet, look: Look): Promise<Blob> {
    return this.#engine.toSheetPicture(sheet, look, this.#canvasTools);
  }

  async create(format: Format, drawings: readonly Drawing[], look: Look): Promise<Blob> {
    const [first] = drawings;
    if (first === undefined) throw new Error('There is nothing to export.');
    const { name, language, view } = this.#source;
    switch (format) {
      case 'csv': {
        // What lies on the border of two frames belongs to both drawings, but only once in a table.
        const ids = new Set(drawings.flatMap(({ order }) => order));
        const objects = [...ids].flatMap((id) => view.get(id) ?? []);
        return new Blob([this.#source.writeTable(objects)], { type: 'text/csv' });
      }
      case 'png':
        return this.#engine.toPng(first, look, this.#canvasTools);
      case 'svg':
        return this.#createSvg(first, look);
      case 'pdf':
        return this.#engine.toPdf(
          drawings,
          { ...look, title: name, language },
          this.#engine.createPictureTools(look, this.#canvasTools),
        );
    }
  }

  close(): void {
    this.#isClosed = true;
    this.#probe.remove();
    for (const image of this.#images.values()) image?.close();
    this.#images.clear();
  }

  get #canvasTools(): CanvasTools {
    return { ...this.#tools, images: this.#images };
  }

  async #createSvg(drawing: Drawing, look: Look): Promise<Blob> {
    const { name, language } = this.#source;
    const withItalic = [...this.#engine.facesIn([drawing])].some((face) => face.endsWith('italic'));
    const fonts = await embeddedFonts(document.styleSheets, withItalic);
    const svg = this.#engine.toSvg(drawing.groups, {
      view: drawing.view,
      colors: look.scheme,
      background: look.background,
      notePaper: look.notePaper,
      title: drawing.title ?? name,
      language,
      fonts,
      pictureOf: (media) => {
        const image = this.#images.get(media) ?? null;
        return image === null ? null : pictureAddress(image);
      },
    });
    return new Blob([svg], { type: 'image/svg+xml' });
  }

  async #load(media: Id): Promise<void> {
    if (this.#images.has(media) && !this.#lost.delete(media)) return;
    const loading = this.#source.loadPicture(media);
    const image = await Promise.race([loading, afterWaiting()]).catch(() => null);
    this.#images.set(media, image);
    // What arrives too late is freed. The next drawing finds it nearby.
    if (image === null)
      void loading
        .then(
          (late) => {
            late.close();
          },
          () => undefined,
        )
        .then(() => this.#lost.add(media));
  }
}

function afterWaiting(): Promise<null> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(null);
    }, LONGEST_WAIT);
  });
}

/** An export without what only the class itself knows. */
export type OpenedExport = Pick<BoardExport, keyof BoardExport>;

export function openBoardExport(source: ExportSource): Promise<OpenedExport> {
  return BoardExport.open(source);
}
