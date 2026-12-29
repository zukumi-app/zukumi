import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { applyEntryTo } from './apply.ts';
import type { Id } from './base.ts';
import type { SettledTransaction } from './client/outcome.ts';
import type { BoardObject } from './objects.ts';
import {
  objectIdOf,
  type AcceptedResult,
  type Entry,
  type EntryOperation,
  type Overruled,
} from './operations.ts';
import { targetsOf } from './references.ts';
import { plainText } from './rich-text.ts';
import { lastRestoration, replacements } from './test-support/replacements.ts';
import type { Tab } from './test-support/tab.ts';
import { byId, holds, visibleObjects } from './test-support/world.ts';
import type { BoardSimulation } from './testing.ts';

vi.setConfig({ testTimeout: 60_000 });

it('ZUS-01 AK3: with lost, late and repeated messages should show everyone the saved board', async () => {
  await holds(({ board, tabs }) => {
    const saved = byId(board.document().objects);
    for (const each of tabs) {
      expect(each.client.stand).toEqual({ epoch: board.state.epoch, seq: board.state.seq });
      expect(each.client.pending).toEqual([]);
      expect(byId(visibleObjects(each))).toEqual(saved);
    }
  });
});

it('ZUS-04 AK3: with repeated transactions should save each of them at most once', async () => {
  await holds(({ board, tabs }) => {
    const saved = board.entries.map((entry) => entry.transaction);
    expect(new Set(saved).size).toBe(saved.length);
    const submitted = new Set(tabs.flatMap((each) => [...each.submitted.keys()]));
    expect(saved.filter((id) => !submitted.has(id))).toEqual([]);
  });
});

it('ZUS-05 AK1: with any course of events should report the result of every transaction once', async () => {
  await holds(({ board, tabs }) => {
    for (const { settled, submitted } of tabs) {
      expect(settled.map(({ transaction }) => transaction.id).sort()).toEqual(
        [...submitted.keys()].sort(),
      );
      for (const { transaction, result } of settled) {
        const saved = board.results.get(transaction.id);
        if (saved === undefined) expect(result.status).toBe('rejected');
        else expect(result).toEqual(saved);
      }
    }
  });
});

it('ZUS-04 AK4: with an overruled property should find the newer write of another tab', async () => {
  await holds(({ board, tabs }) => {
    for (const tab of tabs) {
      const { settled, submitted } = tab;
      const course: Course = {
        entries: board.entries,
        foreign: board.entries.filter((entry) => !submitted.has(entry.transaction)),
        ownDeletions: board.entries.filter(
          (entry) =>
            submitted.has(entry.transaction) && entry.operations.some(({ op }) => op === 'delete'),
        ),
        earlier: [],
      };
      for (const each of settled) {
        expectReasons(each, tab, course);
        course.earlier.push(...lostParts(each));
      }
    }
  });
});

/** What may be the reason that a transaction of a tab was overruled. */
interface Course {
  readonly entries: readonly Entry[];
  readonly foreign: readonly Entry[];
  readonly ownDeletions: readonly Entry[];
  /** What the tab has lost before. */
  readonly earlier: Overruled[];
}

function expectReasons(
  { transaction, result }: SettledTransaction,
  { undone, redone }: Pick<Tab, 'undone' | 'redone'>,
  { entries, foreign, ownDeletions, earlier }: Course,
): void {
  if (result.status === 'rejected') return;
  const isReverting = undone.has(transaction.id) || redone.has(transaction.id);
  for (const part of result.overruled.filter(({ cause }) => cause === 'changed')) {
    const isBefore = (entry: Entry): boolean => entry.seq < result.seq && writes(entry, part);
    const hasNewer = foreign.some(isBefore);
    // Undo only applies on top of the own change it takes back. If that one was refused, undo
    // has nothing to do and is overruled as well, although nobody has written a newer value.
    // The same goes for converting back an object that never became another kind.
    const isTakingBack = isReverting || part.props?.includes('kind') === true;
    const hadNoEffect = isTakingBack && earlier.some((each) => overlaps(each, part));
    // The own deletion has detached a reference that someone else had just made.
    const isDetached = ownDeletions.some(isBefore);
    // An object that others have worked on or attached something to is not deleted, and then
    // nothing lets go of it either.
    const isExplained =
      hasNewer || hadNoEffect || isDetached || isHeld(part, result, { entries, foreign });
    expect(isExplained).toBe(true);
  }
}

function lostParts({ transaction, result }: SettledTransaction): Overruled[] {
  if (result.status !== 'rejected') return result.overruled;
  return transaction.operations.map(({ object }) => ({ object, cause: 'changed' }));
}

function overlaps(a: Overruled, b: Overruled): boolean {
  if (a.object !== b.object) return false;
  return (
    a.props === undefined || (b.props?.some((name) => a.props?.includes(name) === true) ?? true)
  );
}

/**
 * Whether the part concerns an object that stays because of what others have done, or a reference to
 * an object that stays.
 */
function isHeld(
  { object: id, props, field }: Overruled,
  { seq, overruled }: AcceptedResult,
  { entries, foreign }: Pick<Course, 'entries' | 'foreign'>,
): boolean {
  if (field !== undefined) return false;
  const before = new Map<Id, BoardObject>();
  for (const entry of entries) if (entry.seq < seq) applyEntryTo(before, entry);
  const newer = foreign.filter((entry) => entry.seq < seq);
  const kept = new Set(
    overruled
      .filter((each) => each.props === undefined && each.field === undefined)
      .map(({ object }) => object),
  );
  if (props !== undefined) {
    const object = before.get(id);
    const targets = object === undefined ? undefined : targetsOf(object);
    return props.every((name) => kept.has(targets?.get(name) ?? ''));
  }
  return isHeldBy(id, { before, newer, kept });
}

/** Whatever holds on to an object that others have attached or changed leads there step by step. */
function isHeldBy(
  id: Id,
  {
    before,
    newer,
    kept,
  }: {
    readonly before: ReadonlyMap<Id, BoardObject>;
    readonly newer: readonly Entry[];
    readonly kept: ReadonlySet<Id>;
  },
): boolean {
  const links = [...before.values()].flatMap((object) =>
    [...targetsOf(object)].map(([property, target]) => ({ from: object.id, property, target })),
  );
  const holding = new Set([id]);
  for (const each of holding) {
    if (newer.some((entry) => writes(entry, { object: each, cause: 'changed' }))) return true;
    for (const { from, property, target } of links) {
      if (target !== each) continue;
      if (newer.some((entry) => attaches(entry, from, property))) return true;
      if (kept.has(from)) holding.add(from);
    }
  }
  return false;
}

/** Whether the entry has given the object this reference, also by creating it. */
function attaches({ operations }: Entry, id: Id, property: string): boolean {
  return operations.some(
    (operation) =>
      objectIdOf(operation) === id &&
      (operation.op === 'create' ||
        ('props' in operation && Object.hasOwn(operation.props, property))),
  );
}

function writes({ operations }: Entry, part: Overruled): boolean {
  return operations.some((operation) => mayOverrule(operation, part));
}

function mayOverrule(operation: EntryOperation, part: Overruled): boolean {
  // Any other object put elsewhere may be what closes a circle.
  if (isPutElsewhere(operation, part)) return true;
  if (operation.op === 'create') {
    // Restoring an object changes none of its properties.
    return operation.object.id === part.object && part.props === undefined;
  }
  if (objectIdOf(operation) !== part.object) return false;
  // Another kind has other properties, and a removed entry takes its texts along.
  if (operation.op === 'convert' || operation.op === 'replace') return true;
  if (operation.op !== 'set') return part.props === undefined;
  return part.props?.some((name) => Object.hasOwn(operation.props, name)) ?? true;
}

function isPutElsewhere(operation: EntryOperation, { props }: Overruled): boolean {
  return (
    operation.op === 'set' && props?.includes('parent') === true && 'parent' in operation.props
  );
}

interface Change {
  transaction: Id;
  operation: EntryOperation;
}

/** Everything that was saved, in this order. */
function changesOf({ entries }: BoardSimulation): Change[] {
  return entries.flatMap(({ transaction, operations }) =>
    operations.map((operation) => ({ transaction, operation })),
  );
}

it('ZUS-04 AK4: with changes made without connection should never replace a newer value', async () => {
  await holds(({ board, tabs }) => {
    for (const { basesWithoutConnection, submitted } of tabs) {
      for (const { transaction, previous } of replacements({ board, tabs })) {
        const base = basesWithoutConnection.get(transaction);
        if (base === undefined) continue;
        expect(previous.seq <= base || submitted.has(previous.transaction)).toBe(true);
      }
    }
  });
});

it('ZFL-13 AK2: with undo should never delete an object another tab has changed', async () => {
  await holds(({ board, tabs }) => {
    const changes = changesOf(board);
    for (const { undone, submitted } of tabs) {
      const changedByOthers = new Set<Id>();
      for (const { transaction, operation } of changes) {
        if (operation.op === 'delete' && undone.has(transaction)) {
          expect(changedByOthers).not.toContain(operation.object);
        }
        if (operation.op === 'create' || operation.op === 'delete') continue;
        if (operation.op === 'arrange' || submitted.has(transaction)) continue;
        changedByOthers.add(objectIdOf(operation));
      }
    }
  });
});

it('ZFL-13 AK2: with undo and redo should only bring back objects the tab has deleted itself', async () => {
  await holds(({ board, tabs }) => {
    const changes = changesOf(board);
    for (const { undone, redone, submitted } of tabs) {
      const deletedBy = new Map<Id, Id>();
      for (const { transaction, operation } of changes) {
        if (operation.op === 'delete') deletedBy.set(operation.object, transaction);
        if (operation.op !== 'create') continue;
        const deletion = deletedBy.get(operation.object.id);
        if (deletion === undefined) continue;
        if (undone.has(transaction) || redone.has(transaction)) {
          expect(submitted.has(deletion)).toBe(true);
        }
      }
    }
  });
});

it('ZFL-13 AK2: with undo should only take back places the tab has chosen itself', async () => {
  await holds(({ board, tabs }) => {
    const changes = changesOf(board);
    for (const each of tabs) expectOwnPlaces(changes, each);
  });
});

function expectOwnPlaces(
  changes: readonly Change[],
  { undone, submitted }: Pick<Tab, 'undone' | 'submitted'>,
): void {
  const chosenBy = new Map<unknown, Id>();
  const place = new Map<Id, unknown>();
  for (const { transaction, operation } of changes) {
    const chosen = chosenPlace(operation);
    if (chosen === undefined) continue;
    const { object, x } = chosen;
    if (operation.op === 'set' && undone.has(transaction) && place.get(object) !== x) {
      expect(submitted.has(chosenBy.get(place.get(object)) ?? '')).toBe(true);
    }
    if (!chosenBy.has(x)) chosenBy.set(x, transaction);
    place.set(object, x);
  }
}

function chosenPlace(operation: EntryOperation): { object: Id; x: unknown } | undefined {
  if (operation.op === 'create') {
    const { id, props } = operation.object;
    return { object: id, x: props.x };
  }
  if (operation.op !== 'set' || !Object.hasOwn(operation.props, 'x')) return undefined;
  return { object: operation.object, x: operation.props['x'] };
}

it('ZFL-13 AK2: with undo and redo should never replace a later value of another tab', async () => {
  await holds(({ board, tabs }) => {
    for (const { undone, redone, submitted } of tabs) {
      for (const { transaction, object, isDeletion, previous } of replacements({ board, tabs })) {
        if (!undone.has(transaction) && !redone.has(transaction)) continue;
        // A repeated deletion takes what was there when the tab took the first one back.
        const isRepeatedDeletion = isDeletion && redone.has(transaction);
        const known = isRepeatedDeletion
          ? lastRestoration(board, { undone, submitted }, object, transaction)
          : 0;
        expect(submitted.has(previous.transaction) || previous.seq <= known).toBe(true);
      }
    }
  });
});

it('with a missing text base should have refused an earlier text of the tab', async () => {
  await holds(({ tabs }) => {
    for (const { settled } of tabs) {
      const refused = new Set<Id>();
      for (const { transaction, result } of settled) {
        const texts = transaction.operations.filter(({ op }) => op === 'text');
        if (result.status === 'rejected' && result.reason === 'text_base_missing') {
          expect(texts.every(({ object }) => refused.has(object))).toBe(true);
        }
        const lost =
          result.status === 'accepted' ? refusedTexts(result) : texts.map(({ object }) => object);
        for (const object of lost) refused.add(object);
      }
    }
  });
});

/** The objects with a text that did not apply, although the rest of the transaction did. */
function refusedTexts({ overruled }: AcceptedResult): Id[] {
  return overruled
    .filter(({ field }) => field !== undefined && field !== '')
    .map(({ object }) => object);
}

it('OBJ-01 AK4: with several people in one text should keep every saved character', async () => {
  await holds(({ board, tabs, erased }) => {
    const texts = new Map(
      board
        .document()
        .objects.map((object) => [
          object.id,
          plainText(object.texts['text']?.content ?? { type: 'doc', content: [] }),
        ]),
    );
    for (const { settled } of tabs) {
      for (const [object, characters] of typedCharacters(settled)) {
        const text = texts.get(object);
        if (text === undefined) continue;
        const remaining = characters.filter((each) => !erased.has(each));
        for (const character of remaining) expect(text.split(character)).toHaveLength(2);
      }
    }
  });
});

/** By object, only from transactions that applied as a whole. */
function typedCharacters(settled: readonly SettledTransaction[]): Map<Id, string[]> {
  const typed = new Map<Id, string[]>();
  for (const { transaction, result } of settled) {
    if (result.status === 'rejected' || result.overruled.length > 0) continue;
    for (const operation of transaction.operations) {
      if (operation.op !== 'text') continue;
      const characters = typed.get(operation.object) ?? [];
      typed.set(operation.object, [...characters, ...charactersOf(operation.update)]);
    }
  }
  return typed;
}

/** The characters the simulated people type are all from one block of Unicode. */
function charactersOf(update: string): string[] {
  // Only the texts, because the random number of a session can look like a character, too.
  const { structs } = Y.decodeUpdate(Uint8Array.fromBase64(update));
  return structs.flatMap((struct) =>
    struct instanceof Y.Item && struct.content instanceof Y.ContentString
      ? (struct.content.str.match(/[\u4e00-\u9fff]/g) ?? [])
      : [],
  );
}

it('with a refused text should keep the own text', async () => {
  await holds(({ tabs, erased }) => {
    for (const { settled, keptTexts } of tabs) {
      const lost = settled
        .flatMap((each) => refusedCharacters(each, erased))
        .filter(
          ({ object, character }) =>
            !keptTexts.some(
              (kept) => kept.object === object && plainText(kept.content).includes(character),
            ),
        );
      expect(lost).toEqual([]);
    }
  });
});

/** The own characters in refused texts that somebody can still miss. */
function refusedCharacters(
  { transaction, result }: SettledTransaction,
  erased: ReadonlySet<string>,
): { object: Id; character: string }[] {
  return transaction.operations.flatMap((operation) => {
    if (operation.op !== 'text') return [];
    const { object } = operation;
    const isRefused = result.status === 'rejected' || refusedTexts(result).includes(object);
    if (!isRefused) return [];
    return charactersOf(operation.update)
      .filter((character) => !erased.has(character))
      .map((character) => ({ object, character }));
  });
}
