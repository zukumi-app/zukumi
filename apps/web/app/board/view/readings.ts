import type { Engine, EngineSettings } from '@zukumi/engine';
import { isReadText, type BoardObject, type DocumentView, type Id } from '@zukumi/model';
import { pluginNames } from '@zukumi/model/service';
import { type AskAgain, untilLoaded } from '~/loading/retry';
import type { BoardReading, TextReadings } from '~/reading/text-readings';
import { isPluginOn } from '~/session/plugins';
import type { Now } from './types';

/** An empty sheet for any longer would look like a loss. */
const longestEmptyMs = 300;

type Readings = ReadonlyMap<Id, BoardReading>;

interface Surroundings {
  readonly desk: {
    readonly engine: Pick<Engine, 'update'>;
    readonly session: { readonly view: Pick<DocumentView, 'get' | 'ids'> } | null;
  } | null;
  readonly contents: { readonly askAgain: AskAgain };
  /** The object in which the person writes. */
  readonly writing: { readonly writing: { readonly object: Now<Id | null> } };
}

export interface BoardReadingsPart {
  /** What the canvas knows before the board is there. */
  readonly atStart: Pick<EngineSettings, 'readings'>;
  /** Once the board is there. */
  readonly begin: () => void;
  /** These objects are different or gone, by whomever. */
  readonly follow: (ids: Iterable<Id>) => void;
  /** What the program in a text is written in, null if nobody knows or it is none. */
  readonly languageOf: (id: Id) => NonNullable<BoardReading['language']> | null;
}

/** Whether a plugin that is switched on says what the signs in it mean. */
function isRead(object: BoardObject): boolean {
  return isReadText(object) && isPluginOn(object.props.readAs);
}

const isAnyPluginOn = (): boolean => pluginNames.some(isPluginOn);

/** Loads what reads the texts of the board. */
function readerOf(
  core: Surroundings,
  show: (readings: Readings) => void,
): () => Promise<TextReadings> {
  const load = untilLoaded(() => import('~/reading/text-readings'), core.contents.askAgain);
  const { object: written } = core.writing.writing;
  return async () => {
    const module = await load();
    return new module.TextReadings({
      objectOf: (id) => core.desk?.session?.view.get(id),
      isOn: isPluginOn,
      written: () => written.value,
      show,
    });
  };
}

/** What plugins read in the texts of the board that ask for it. */
export function useBoardReadings(core: Surroundings): BoardReadingsPart {
  const open = readerOf(core, show);
  const readings = shallowRef<Readings>(new Map());
  /** Without a plugin all texts show their characters, and nobody has to look for them. */
  const atStart = isAnyPluginOn() ? {} : { readings: readings.value };
  /** Most boards have no such text, and never load what reads them. */
  let texts: Promise<TextReadings> | null = null;
  let waiting: ReturnType<typeof setTimeout> | undefined;

  function show(shown: Readings): void {
    readings.value = shown;
    core.desk?.engine.update({ readings: shown });
  }

  const tell = (act: (opened: TextReadings) => void): void => void texts?.then(act);

  function follow(ids: Iterable<Id>): void {
    const changed = [...ids];
    const objects = changed.flatMap((id) => core.desk?.session?.view.get(id) ?? []);
    if (objects.some(isRead)) texts ??= open();
    tell((opened) => {
      opened.changed(changed);
    });
  }

  const followAll = (): void => {
    follow(core.desk?.session?.view.ids() ?? []);
  };

  function begin(): void {
    if (isAnyPluginOn()) followAll();
    if ('readings' in atStart) return;
    const wait = texts === null ? 0 : longestEmptyMs;
    waiting = setTimeout(() => {
      show(readings.value);
    }, wait);
  }

  watch(
    () => core.writing.writing.object.value,
    (_now, before) => {
      tell((opened) => {
        if (before !== null) opened.left(before);
      });
    },
  );
  watch(() => pluginNames.filter(isPluginOn).join(), followAll);
  onScopeDispose(() => {
    clearTimeout(waiting);
    tell((opened) => {
      opened.close();
    });
  });

  const languageOf: BoardReadingsPart['languageOf'] = (id) =>
    readings.value.get(id)?.language ?? null;

  return { atStart, begin, follow, languageOf };
}
