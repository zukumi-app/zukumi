import type { KeyChord as OwnChord } from '@zukumi/model/service';
import { commandOf, commands, type Command, type CommandName } from '.';
import { matchesChord, type KeyChord, type KeyInput } from './key-chord';

/** Keys a person has chosen. `null` leaves the command without any. */
export type OwnKeys = Readonly<Record<string, OwnChord | null>>;

/** The keys that are shown and work for a command. */
export function keysFor(name: CommandName, own: OwnKeys): readonly KeyChord[] {
  const { keys, isFixed } = commandOf[name];
  const chosen = own[name];
  if (chosen === undefined || isFixed === true) return keys;
  return chosen === null ? [] : [chosen];
}

/** Keys that are shown win against further ones, because a person may have chosen them. */
export function commandFor(
  input: KeyInput,
  own: OwnKeys,
  isMac: boolean,
  isPossible: (command: Command, chord: KeyChord) => boolean,
): Command | undefined {
  const reactsTo = (chordsOf: (command: Command) => readonly KeyChord[]) =>
    commands.find((command) =>
      chordsOf(command).some(
        (chord) => isPossible(command, chord) && matchesChord(chord, input, isMac),
      ),
    );
  return (
    reactsTo(({ name }) => keysFor(name, own)) ??
    reactsTo(({ name, also = [] }) => (own[name] === undefined ? also : []))
  );
}
