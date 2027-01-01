import type { TextReading } from '@zukumi/engine';
import { Turns } from '@zukumi/engine/turns';
import {
  givenText,
  isReadText,
  isSameText,
  type BoardObject,
  type DocumentView,
  type GivenText,
  type Id,
} from '@zukumi/model';
import type { PluginName } from '@zukumi/model/service';
import type { Block, Language } from '@zukumi/plugins';
import type { TextToRead } from '../worker/plugin-jobs';
import { runPlugin } from '../worker/run-plugin';
import { checkedBlocks } from './checked-blocks';
import { partsOf } from './parts';

/** Counted from the start of a worker. */
const longestRunMs = 5_000;
/** Even a slow device needs only a part of that time to read so many. */
const charactersPerRun = 100_000;
/** Every run starts a worker, and others may write all the time. */
const pauseMs = 300;

/** What the board shows of a text, and what else its plugin has found out. */
export interface BoardReading extends TextReading {
  /** Of the program that the whole text is. */
  readonly language?: Language;
}
type Readings = ReadonlyMap<Id, BoardReading>;
/** Whether it is switched on. */
type IsOn = (plugin: PluginName) => boolean;

export interface TextSource {
  readonly objectOf: (id: Id) => BoardObject | undefined;
  readonly isOn: IsOn;
  /** The object in which the person writes right now. */
  readonly written: () => Id | null;
  readonly show: (readings: Readings) => void;
}

interface Given extends TextToRead, GivenText {
  readonly id: Id;
}
interface Read {
  readonly given: Omit<Given, 'id'>;
  /** Null after a failure, so that nobody tries it again before the text is another one. */
  readonly reading: BoardReading | null;
}

/** Lets plugins read the texts of a board that ask for it, in one run at a time. */
export class TextReadings {
  readonly #source: TextSource;
  readonly #read = new Map<Id, Read>();
  readonly #waiting = new Set<Id>();
  readonly #closing = new AbortController();
  #isWorking = false;

  constructor(source: TextSource) {
    this.#source = source;
  }

  /** These objects are different or gone, by whomever. */
  changed(ids: Iterable<Id>): void {
    let isShownAnew = false;
    for (const id of ids) {
      const given = this.#givenIn(id);
      if (given === null) isShownAnew = this.#read.delete(id) || isShownAnew;
      else if (id !== this.#source.written()) {
        isShownAnew = this.#bringBack(id) || isShownAnew;
        this.#waiting.add(id);
      }
    }
    if (isShownAnew) this.#show();
    if (!this.#isWorking) void this.#work();
  }

  /** Undo can bring back the words that were there before. Returns whether it has. */
  #bringBack(id: Id): boolean {
    const before = this.#read.get(id);
    if (before?.reading?.isOutdated !== true || this.#unread(id) !== null) return false;
    const { given, reading } = before;
    this.#read.set(id, { given, reading: { ...reading, foundIn: given.text, isOutdated: false } });
    return true;
  }

  /** The person no longer writes in a text. What they have just seen does not turn into older words. */
  left(id: Id): void {
    const before = this.#read.get(id);
    const reading = before?.reading ?? null;
    if (before !== undefined && reading !== null && this.#unread(id) !== null) {
      this.#read.set(id, { ...before, reading: { ...reading, isOutdated: true } });
      this.#show();
    }
    this.changed([id]);
  }

  close(): void {
    this.#closing.abort();
  }

  #givenIn(id: Id): Given | null {
    return givenIn(this.#source.objectOf(id), this.#source.isOn);
  }

  /** The server confirms a text with the same words in another object. Nobody has to read them again. */
  #unread(id: Id): Given | null {
    const given = this.#givenIn(id);
    const read = this.#read.get(id);
    return given !== null && read !== undefined && isSame(given, read.given) ? null : given;
  }

  #unreadOf(ids: Iterable<Id>): Given[] {
    return [...ids].flatMap((id) => this.#unread(id) ?? []);
  }

  /**
   * Whether the answer to a text is newer than what people see. Somebody else may go on writing for
   * long, and nobody has to look at their first words until then.
   */
  #isNews(given: Given): boolean {
    const now = this.#unread(given.id);
    // It is known by now, or somebody has chosen another form or language for it.
    if (now?.readAs !== given.readAs || now.language !== given.language) return false;
    const shown = this.#read.get(given.id)?.reading ?? null;
    return isSame(now, given) || (shown !== null && shown.isOutdated !== true);
  }

  #show(): void {
    const shown = [...this.#read].flatMap(([id, { reading }]) =>
      reading === null ? [] : [[id, reading] as const],
    );
    this.#source.show(new Map(shown));
  }

  async #work(): Promise<void> {
    this.#isWorking = true;
    while (!this.#closing.signal.aborted) {
      const texts = this.#unreadOf(this.#waiting);
      this.#waiting.clear();
      if (texts.length === 0) break;
      await this.#readAll(texts);
      await passed(pauseMs);
    }
    this.#isWorking = false;
  }

  /** Once a run takes too long, the texts behind it show their characters. */
  async #readAll(texts: readonly Given[]): Promise<void> {
    let isLate = false;
    for (const some of inRuns(texts)) {
      const ids = some.map(({ id }) => id);
      // While the runs before it took their time, people have gone on writing.
      if (!isLate) isLate = await this.#run(this.#unreadOf(ids));
      else for (const id of ids) this.#read.delete(id);
    }
    if (isLate) this.#show();
  }

  /** Answers whether it has taken too long. */
  async #run(texts: readonly Given[]): Promise<boolean> {
    if (texts.length === 0) return false;
    const { signal } = this.#closing;
    const { answers, isLate } = await answersTo(texts, signal);
    let hasFailed = false;
    const turns = new Turns();
    for (const given of texts) {
      if (signal.aborted) return isLate;
      const reading = readingIn(answers.get(given), given);
      hasFailed ||= reading === null;
      // Whatever has changed meanwhile already waits for the next run.
      if (this.#isNews(given)) this.#read.set(given.id, { given, reading });
      if (!turns.isOver) continue;
      this.#show();
      await turns.pass();
    }
    if (signal.aborted) return isLate;
    this.#show();
    // What has gone wrong could quote a text.
    if (hasFailed) reportError(new Error('A plugin could not read a text'));
    return isLate;
  }
}

/** What plugins read in a board that stands still. Texts that they cannot read in time are missing. */
export async function readStill(
  view: Pick<DocumentView, 'get' | 'ids'>,
  isOn: IsOn,
): Promise<Readings> {
  const texts = [...view.ids()].flatMap((id) => givenIn(view.get(id), isOn) ?? []);
  const readings = new Map<Id, BoardReading>();
  const turns = new Turns();
  for (const some of inRuns(texts)) {
    const { answers, isLate } = await answersTo(some, new AbortController().signal);
    for (const given of some) {
      const reading = readingIn(answers.get(given), given);
      if (reading !== null) readings.set(given.id, reading);
      if (turns.isOver) await turns.pass();
    }
    if (isLate) break;
  }
  return readings;
}

/** Whether a plugin would say the same to both. */
function isSame(a: Read['given'], b: Read['given']): boolean {
  return a.readAs === b.readAs && a.language === b.language && isSameText(a, b);
}

/** Null if no plugin has anything to say about the object. */
function givenIn(object: BoardObject | undefined, isOn: IsOn): Given | null {
  if (object === undefined || !isReadText(object)) return null;
  const { id, props, texts } = object;
  const { readAs, language } = props;
  const content = texts['text']?.content;
  return content === undefined || !isOn(readAs)
    ? null
    : { id, readAs, language, ...givenText(content) };
}

/** Texts that are read together. A run that comes to nothing takes only these along. */
function* inRuns(texts: readonly Given[]): Generator<readonly Given[]> {
  let run: Given[] = [];
  let characters = 0;
  for (const given of texts) {
    characters += given.text.length;
    if (run.length > 0 && characters > charactersPerRun) {
      yield run;
      run = [];
      characters = given.text.length;
    }
    run.push(given);
  }
  if (run.length > 0) yield run;
}

interface Answered {
  /** Nothing for a text that no plugin can read. */
  readonly answers: ReadonlyMap<Given, unknown>;
  /** Whether a worker has taken too long. */
  readonly isLate: boolean;
}

/**
 * What plugins say to texts. One that breaks the worker or keeps it busy does not take the others along,
 * they get another worker without it.
 */
async function answersTo(texts: readonly Given[], stop: AbortSignal): Promise<Answered> {
  const { stuckAt, ...first } = await answersOfWorker(texts, stop);
  const others = texts.filter((given) => given !== stuckAt);
  if (stuckAt === undefined || others.length === 0) return first;
  const { answers, isLate } = await answersOfWorker(others, stop);
  return { answers, isLate: isLate || first.isLate };
}

interface OfWorker extends Answered {
  /** The text over which it has broken down or run out of time. */
  readonly stuckAt?: Given | undefined;
}

async function answersOfWorker(texts: readonly Given[], stop: AbortSignal): Promise<OfWorker> {
  const time = AbortSignal.timeout(longestRunMs);
  let begun: Given | undefined;
  const onProgress = (share: number): void => {
    begun = texts[Math.round(share * texts.length)];
  };
  const content = texts.map(({ readAs, language, text }) => ({ readAs, language, text }));
  const options = { signal: AbortSignal.any([stop, time]), onProgress };
  try {
    const given = await runPlugin('read', { content, items: [] }, options);
    // A plugin can answer anything, also an empty list that claims to be endless. So nobody copies it.
    const answers: readonly unknown[] = Array.isArray(given.content) ? given.content : [];
    return { answers: new Map(texts.map((text, index) => [text, answers[index]])), isLate: false };
  } catch {
    return { answers: new Map(), isLate: time.aborted, stuckAt: begun };
  }
}

/** Null if the answer is none. */
function readingIn(answer: unknown, given: GivenText): BoardReading | null {
  try {
    const blocks = checkedBlocks(answer, given.text);
    return { parts: partsOf(given, blocks), foundIn: given.text, ...languageIn(blocks) };
  } catch {
    return null;
  }
}

function languageIn([first]: readonly Block[]): Pick<BoardReading, 'language'> {
  return first?.type === 'code' && first.language !== undefined ? { language: first.language } : {};
}

function passed(time: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, time);
  });
}
