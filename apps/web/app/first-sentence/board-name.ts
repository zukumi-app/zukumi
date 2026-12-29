import { limits, type Id } from '@zukumi/model';
import { failureCode } from '~/api/request';
import { changeBoard, findBoard } from '~/api/routes';
import type { SettledNote } from './open-on-board';

/** The first line with words in it, cut between two of them if it is too long for a name. */
export function nameFrom(text: string): string {
  const line =
    text
      .split('\n')
      .map((one) => one.replaceAll(/[\s\p{Cc}]+/gu, ' ').trim())
      .find((one) => one !== '') ?? '';
  const most = limits.boardNameCharacters;
  if (line.length <= most) return line;
  const cut = Array.from(line.slice(0, most - 1))
    .slice(0, -1)
    .join('');
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > most / 2 ? cut.slice(0, lastSpace) : cut}…`;
}

export interface NamedBoard {
  readonly id: Id;
  /** The name it has as long as nobody has chosen another one. */
  readonly name: string;
}

type Outcome = 'named' | 'taken' | 'later';
const passing: readonly unknown[] = [
  ...['offline', 'timed_out', 'unavailable', 'rate_limited', 'version_mismatch'],
];

/** Gives the board a name, unless somebody has already done that. */
export async function nameBoard({ id, name }: NamedBoard, next: string): Promise<Outcome> {
  try {
    const found = await findBoard(id);
    if (found.needsReason || found.name !== name) return 'taken';
    await changeBoard(id, { name: next }, found.version);
    return 'named';
  } catch (error) {
    return passing.includes(failureCode(error)) ? 'later' : 'taken';
  }
}

export interface NameSource {
  readonly board: NamedBoard;
  readonly note: SettledNote;
  /** Remembers the line in case of a reload. */
  keep: (line: string) => void;
  done: () => void;
}

/** Long enough not to name the board after half a word. */
const pauseMs = 700;
const longPauseMs = 5_000;

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Names the board after the first line, whenever the person pauses, until they leave the note. */
export function followName({ board, note, keep, done }: NameSource): void {
  void follow({ board, note, keep }).then(done);
}

async function follow({ board, note, keep }: Omit<NameSource, 'done'>): Promise<void> {
  let { name } = board;
  let before = '';
  // For a moment nobody writes, while one field takes over from the other.
  for (let restingFor = 0; restingFor < 2;) {
    await pause(pauseMs);
    restingFor = note.isWriting() ? 0 : restingFor + 1;
    const line = nameFrom(note.text());
    const isStill = line === before;
    before = line;
    if (!isStill) {
      keep(line);
      restingFor = 0;
    } else if (line !== '' && line !== name) {
      const outcome = await nameBoard({ id: board.id, name }, line);
      if (outcome === 'taken') return;
      if (outcome === 'named') name = line;
      else {
        restingFor = 0;
        await pause(longPauseMs);
      }
    }
  }
}
