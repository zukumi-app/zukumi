import { idSchema, type BoardObject, type Id, without } from '@zukumi/model';
import { z } from 'zod';
import type { StartedText } from './start-field';

const pressedSchema = z.object({
  key: z.string(),
  code: z.string(),
  ctrlKey: z.boolean(),
  metaKey: z.boolean(),
  shiftKey: z.boolean(),
  altKey: z.boolean(),
  modifierAltGraph: z.boolean(),
});

/** What has been typed and pressed, in its order. */
const typedSchema = z.object({
  text: z.string(),
  anchor: z.int().min(0),
  head: z.int().min(0),
  isPasted: z.literal(true).optional(),
  held: z.array(
    z.discriminatedUnion('type', [
      z.object({ type: z.literal('key'), event: pressedSchema }),
      z.object({
        type: z.literal('text'),
        text: z.string(),
        isPasted: z.literal(true).optional(),
      }),
    ]),
  ),
});

const begunSchema = z.array(
  z.object({
    object: idSchema,
    field: z.string(),
    /** All characters, for when they have no place any more. */
    text: z.string(),
    typed: typedSchema.optional(),
    /** Who has written it into the shared text, once somebody has. */
    writer: z.int().optional(),
    /** What the object is made of if it is not on the board yet, otherwise `null`. */
    draft: z.object({ kind: z.string(), props: z.record(z.string(), z.unknown()) }).nullable(),
  }),
);
export type BegunText = z.infer<typeof begunSchema>[number];

/** Where first characters survive a reload that comes before the full field. */
export interface BegunStorage {
  read: () => readonly BegunText[];
  write: (texts: readonly BegunText[]) => void;
}

/** Belongs to the tab alone and goes with it. */
export function begunInTab(person: Id, board: Id): BegunStorage {
  const key = `zukumi-begun/${person}/${board}`;
  return {
    read: () => {
      try {
        return begunSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? '[]')).data ?? [];
      } catch {
        // Without storage, or with something else in it, there is nothing to go on with.
        return [];
      }
    },
    write: (texts) => {
      try {
        if (texts.length === 0) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(texts));
      } catch {
        // The page itself still has the text, only a reload would lose it.
      }
    },
  };
}

export function charactersOf({ text, held }: StartedText): string {
  return [text, ...held.map((input) => (input.type === 'text' ? input.text : ''))].join('');
}

/** An event itself cannot be stored. */
export function storable({ held, ...typed }: StartedText): BegunText['typed'] {
  return {
    ...typed,
    held: held.map((input) => {
      if (input.type === 'text') return input;
      const { key, code, ctrlKey, metaKey, shiftKey, altKey } = input.event;
      const modifierAltGraph = input.event.getModifierState('AltGraph');
      const event = { key, code, ctrlKey, metaKey, shiftKey, altKey, modifierAltGraph };
      return { type: 'key', event };
    }),
  };
}

export function restored({ text, typed }: BegunText): StartedText {
  if (typed === undefined) return { text, anchor: text.length, head: text.length, held: [] };
  return {
    ...typed,
    held: typed.held.map((input) =>
      input.type === 'text'
        ? input
        : { type: 'key', event: new KeyboardEvent('keydown', input.event) },
    ),
  };
}

export function draftOf({ kind, props }: BoardObject): NonNullable<BegunText['draft']> {
  // The server names the author.
  const own = without({ author: null, ...props }, 'author');
  return { kind, props: own };
}
