import { z } from 'zod';
import { idSchema, type Id } from './base.ts';

const versionSchema = z.int().min(0).max(1_000_000_000);

/** A tab as a writer of one single note, and its latest version of it. */
const writerSchema = z.strictObject({
  /** Random for every note and tab, so that it leads to no other note and to no person. */
  writer: idSchema,
  version: versionSchema,
});
export type NoteWriter = z.infer<typeof writerSchema>;

/** Where a version of a hidden note comes from. Without it, the higher number wins. */
export const noteOriginSchema = z.strictObject({
  writer: idSchema,
  /** The last version the server has confirmed or sent. */
  base: versionSchema,
  /** What a page has taken over from an earlier one, although no answer had come. */
  after: writerSchema.exactOptional(),
});
export type NoteOrigin = z.infer<typeof noteOriginSchema>;

/** More tabs than anybody opens. For a forgotten one, a second note is better than a lost text. */
const mostWriters = 20;

export interface SavedVersion {
  readonly version: number;
  readonly writers: readonly NoteWriter[];
}

/** Whether the saved version is one the new one continues, and not another text. */
export function continues({ version, writers }: SavedVersion, origin: NoteOrigin): boolean {
  if (version === origin.base || latestOf(writers, origin.writer) === version) return true;
  const { after } = origin;
  return (
    after !== undefined && version <= after.version && latestOf(writers, after.writer) === version
  );
}

/** Whether the server has had this version or a later one of the same tab, whatever came after it. */
export function hadVersion(
  { writers }: SavedVersion,
  { writer }: NoteOrigin,
  version: number,
): boolean {
  return (latestOf(writers, writer) ?? 0) >= version;
}

/** The new writer takes the place of the one it continues. */
export function withWriter(
  writers: readonly NoteWriter[],
  { writer, after }: NoteOrigin,
  version: number,
): readonly NoteWriter[] {
  const others = writers.filter(
    (known) => known.writer !== writer && known.writer !== after?.writer,
  );
  return [...others, { writer, version }].slice(-mostWriters);
}

function latestOf(writers: readonly NoteWriter[], writer: Id): number | undefined {
  return writers.find((known) => known.writer === writer)?.version;
}
