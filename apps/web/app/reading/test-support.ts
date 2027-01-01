import type { TextReading } from '@zukumi/engine';
import type { BoardObject, Id } from '@zukumi/model';
import type { PluginName } from '@zukumi/model/service';
import { readers } from '@zukumi/plugins';
import { boardObject } from '../board/test-support';
import type { TextToRead } from '../worker/plugin-jobs';
import { TextReadings } from './text-readings';

/** The text in which a plugin stumbles. */
export const BROKEN = 'Broken';

/** What a worker gives back. */
export function answerTo(texts: readonly TextToRead[]): { content: string[]; items: never[] } {
  const content = texts.map(({ readAs, language, text }) =>
    text === BROKEN ? 'nonsense' : JSON.stringify(readers[readAs](text, language)),
  );
  return { content, items: [] };
}

export const markdown = (id: Id, text: string): BoardObject =>
  boardObject('text', { readAs: 'markdown' }, { id, text });

interface BoardOfTexts {
  readonly readings: TextReadings;
  readonly person: { writesIn: Id | null };
  readonly shown: readonly ReadonlyMap<Id, TextReading>[];
  readonly change: (...changed: BoardObject[]) => void;
  readonly remove: (...ids: Id[]) => void;
  readonly switchOn: (...names: PluginName[]) => void;
  /** The words of a text in place of its characters, undefined if it shows these. */
  readonly wordsOf: (id: Id) => string[] | undefined;
}

/** A board with these texts, and what it shows of them. */
export function setUp(...objects: BoardObject[]): BoardOfTexts {
  const board = new Map(objects.map((object) => [object.id, object]));
  const person: { writesIn: Id | null } = { writesIn: null };
  const shown: ReadonlyMap<Id, TextReading>[] = [];
  let plugins: readonly PluginName[] = ['markdown', 'code'];
  const readings = new TextReadings({
    objectOf: (id) => board.get(id),
    isOn: (plugin) => plugins.includes(plugin),
    written: () => person.writesIn,
    show: (next) => {
      shown.push(next);
    },
  });
  return {
    ...{ readings, person, shown },
    change: (...changed) => {
      for (const object of changed) board.set(object.id, object);
      readings.changed(changed.map(({ id }) => id));
    },
    remove: (...ids) => {
      for (const id of ids) board.delete(id);
      readings.changed(ids);
    },
    switchOn: (...names) => {
      plugins = names;
      readings.changed(board.keys());
    },
    wordsOf: (id) => wordsIn(shown.at(-1)?.get(id)),
  };
}

export function wordsIn(reading: TextReading | undefined): string[] | undefined {
  if (reading === undefined || reading.isOutdated === true) return undefined;
  return reading.parts.flatMap((part) =>
    'paragraphs' in part ? part.paragraphs.map(({ text }) => text) : [],
  );
}
