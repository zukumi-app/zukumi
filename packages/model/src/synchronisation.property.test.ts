import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { type Id, type Seq } from './base.ts';
import { ownPropertyNames } from './kinds/index.ts';
import { objectIdOf, type EntryOperation, type Overruled } from './operations.ts';
import { plainText } from './rich-text.ts';
import { type Tab } from './test-support/tab.ts';
import { byId, holds, visibleObjects, type World } from './test-support/world.ts';
import { type BoardSimulation } from './testing.ts';

vi.setConfig({ testTimeout: 60_000 });

it('ZUS-01 AK3: with lost, late and repeated messages should show everyone the saved board', () => {
  holds(({ board, tabs }) => {
    const saved = byId(board.document().objects);
    for (const each of tabs) {
      expect(each.client.stand).toEqual({ epoch: board.state.epoch, seq: board.state.seq });
      expect(each.client.pending).toEqual([]);
      expect(byId(visibleObjects(each))).toEqual(saved);
    }
  });
});

it('ZUS-04 AK3: with repeated transactions should save each of them at most once', () => {
  holds(({ board, tabs }) => {
    const saved = board.entries.map((entry) => entry.transaction);
    expect(new Set(saved).size).toBe(saved.length);
    const submitted = new Set(tabs.flatMap((each) => [...each.submitted.keys()]));
    expect(saved.filter((id) => !submitted.has(id))).toEqual([]);
  });
});

it('ZUS-05 AK1: with any course of events should report the result of every transaction once', () => {
  holds(({ board, tabs }) => {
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

it('ZUS-04 AK4: with an overruled property should find the newer write of another tab', () => {
  holds(({ board, tabs }) => {
    for (const { settled, submitted, undone, redone } of tabs) {
      const foreign = board.entries.filter((entry) => !submitted.has(entry.transaction));
      const earlier: Overruled[] = [];
      for (const { transaction, result } of settled) {
        if (result.status === 'rejected') {
          for (const { object } of transaction.operations)
            earlier.push({ object, cause: 'changed' });
          continue;
        }
        const isReverting = undone.has(transaction.id) || redone.has(transaction.id);
        for (const part of result.overruled) {
          if (part.cause !== 'changed') continue;
          const hasNewer = foreign.some((entry) => entry.seq < result.seq && writes(entry, part));
          // Undo only applies on top of the own change it takes back. If that one was refused, undo
          // has nothing to do and is overruled as well, although nobody has written a newer value.
          // The same goes for converting back an object that never became another kind.
          const isTakingBack = isReverting || part.props?.includes('kind') === true;
          const hadNoEffect = isTakingBack && earlier.some((each) => overlaps(each, part));
          // The own deletion has detached a reference that someone else had just made.
          const isDetached = board.entries.some(
            (entry) =>
              entry.seq < result.seq &&
              submitted.has(entry.transaction) &&
              entry.operations.some(({ op }) => op === 'delete') &&
              writes(entry, part),
          );
          expect(hasNewer || hadNoEffect || isDetached).toBe(true);
        }
        earlier.push(...result.overruled);
      }
    }
  });
});

function overlaps(a: Overruled, b: Overruled): boolean {
  if (a.object !== b.object) return false;
  return a.props === undefined || (b.props?.some((name) => a.props?.includes(name)) ?? true);
}

function writes({ operations }: BoardSimulation['entries'][number], part: Overruled): boolean {
  return operations.some((operation) => {
    // Any other object put elsewhere may be what closes a circle.
    if (operation.op === 'set' && part.props?.includes('parent') && 'parent' in operation.props) {
      return true;
    }
    if (operation.op === 'create') {
      // Restoring an object changes none of its properties.
      return operation.object.id === part.object && part.props === undefined;
    }
    if (objectIdOf(operation) !== part.object) return false;
    // Another kind has other properties, and a removed entry takes its texts along.
    if (operation.op === 'convert' || operation.op === 'replace') return true;
    if (operation.op !== 'set') return part.props === undefined;
    return part.props?.some((name) => Object.hasOwn(operation.props, name)) ?? true;
  });
}

it('ZUS-04 AK4: with changes made without connection should never replace a newer value', () => {
  holds(({ board, tabs }) => {
    for (const { basesWithoutConnection, submitted } of tabs) {
      for (const { transaction, previous } of replacements({ board, tabs })) {
        const base = basesWithoutConnection.get(transaction);
        if (base === undefined) continue;
        expect(previous.seq <= base || submitted.has(previous.transaction)).toBe(true);
      }
    }
  });
});

it('ZFL-13 AK2: with undo should never delete an object another tab has changed', () => {
  holds(({ board, tabs }) => {
    for (const { undone, submitted } of tabs) {
      const changedByOthers = new Set<Id>();
      for (const { transaction, operations } of board.entries) {
        for (const operation of operations) {
          if (operation.op === 'delete' && undone.has(transaction)) {
            expect(changedByOthers).not.toContain(operation.object);
          }
          if (operation.op === 'create' || operation.op === 'delete') continue;
          if (operation.op === 'arrange' || submitted.has(transaction)) continue;
          changedByOthers.add(objectIdOf(operation));
        }
      }
    }
  });
});

it('ZFL-13 AK2: with undo and redo should only bring back objects the tab has deleted itself', () => {
  holds(({ board, tabs }) => {
    for (const { undone, redone, submitted } of tabs) {
      const deletedBy = new Map<Id, Id>();
      for (const { transaction, operations } of board.entries) {
        for (const operation of operations) {
          if (operation.op === 'delete') deletedBy.set(operation.object, transaction);
          if (operation.op !== 'create') continue;
          const deletion = deletedBy.get(operation.object.id);
          if (deletion === undefined) continue;
          if (undone.has(transaction) || redone.has(transaction)) {
            expect(submitted.has(deletion)).toBe(true);
          }
        }
      }
    }
  });
});

it('ZFL-13 AK2: with undo should only take back places the tab has chosen itself', () => {
  holds(({ board, tabs }) => {
    for (const { undone, submitted } of tabs) {
      const chosenBy = new Map<unknown, Id>();
      const place = new Map<Id, unknown>();
      for (const { transaction, operations } of board.entries) {
        for (const operation of operations) {
          if (operation.op === 'create') {
            const { id, props } = operation.object;
            place.set(id, props.x);
            if (!chosenBy.has(props.x)) chosenBy.set(props.x, transaction);
          }
          if (operation.op !== 'set' || !Object.hasOwn(operation.props, 'x')) continue;
          const { object, props } = operation;
          if (undone.has(transaction) && place.get(object) !== props.x) {
            expect(submitted.has(chosenBy.get(place.get(object)) ?? '')).toBe(true);
          }
          if (!chosenBy.has(props.x)) chosenBy.set(props.x, transaction);
          place.set(object, props.x);
        }
      }
    }
  });
});

it('ZFL-13 AK2: with undo and redo should never replace a later value of another tab', () => {
  holds(({ board, tabs }) => {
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

/** Its number, or what the person saw if the object had never been away. */
function lastRestoration(
  board: BoardSimulation,
  { undone, submitted }: Pick<Tab, 'undone' | 'submitted'>,
  object: Id,
  repeated: Id,
): Seq {
  const order = [...submitted.keys()];
  const requests = order.slice(0, order.indexOf(repeated)).filter((id) => {
    const operations = submitted.get(id)?.operations ?? [];
    return (
      undone.has(id) && operations.some((each) => each.op === 'restore' && each.object === object)
    );
  });
  const saved = restorations(board).filter(({ transaction }) => requests.includes(transaction));
  return Math.max(0, ...requests.map((id) => undone.get(id) ?? 0), ...saved.map(({ seq }) => seq));
}

interface Write {
  transaction: Id;
  seq: Seq;
}
interface Replacement extends Write {
  object: Id;
  isDeletion: boolean;
  previous: Write;
}

/**
 * Every saved write of a property together with the write before it, and every deletion together with
 * all the work on the object. Deleting and restoring an object writes none of its properties. What the
 * server adds to a transaction to keep references whole is left out.
 */
function replacements({ board, tabs }: Pick<World, 'board' | 'tabs'>): Replacement[] {
  const requested = new Set(
    tabs.flatMap(({ submitted }) =>
      [...submitted.values()].flatMap(({ id, operations }) =>
        operations.flatMap((each) => {
          if (each.op !== 'set') return [];
          const late = board.results
            .get(id)
            ?.overruled.filter(({ object }) => object === each.object);
          return Object.keys(each.props)
            .filter((name) => !late?.some(({ props }) => props?.includes(name)))
            .map((name) => `${id}/${each.object}/${name}`);
        }),
      ),
    ),
  );
  const last = new Map<string, Write>();
  const work = new Map<Id, Write[]>();
  const restored = new Set(restorations(board).map(({ transaction }) => transaction));
  return board.entries.flatMap(({ seq, transaction, operations }) =>
    operations.flatMap((operation): Replacement[] => {
      if (operation.op === 'create' && restored.has(transaction)) return [];
      if (operation.op === 'arrange') return [];
      const object = objectIdOf(operation);
      const before = work.get(object) ?? [];
      if (operation.op === 'delete') {
        return before.map((previous) => ({
          transaction,
          seq,
          object,
          isDeletion: true,
          previous,
        }));
      }
      work.set(object, [...before, { transaction, seq }]);
      const keys = keysOf(operation).map((name) => `${object}/${name}`);
      const replaced = keys
        .filter((key) =>
          operation.op === 'convert'
            ? key.endsWith('/kind')
            : requested.has(`${transaction}/${key}`),
        )
        .flatMap((key) => last.get(key) ?? []);
      for (const key of keys) last.set(key, { transaction, seq });
      if (operation.op !== 'set' && operation.op !== 'convert') return [];
      return replaced.map((previous) => ({
        transaction,
        seq,
        object,
        isDeletion: false,
        previous,
      }));
    }),
  );
}

function restorations({ entries }: BoardSimulation): (Write & { object: Id })[] {
  const seen = new Set<Id>();
  return entries.flatMap(({ seq, transaction, operations }) =>
    operations.flatMap((operation) => {
      if (operation.op !== 'create') return [];
      const object = operation.object.id;
      if (seen.has(object)) return [{ transaction, seq, object }];
      seen.add(object);
      return [];
    }),
  );
}

function keysOf(operation: Exclude<EntryOperation, { op: 'delete' | 'arrange' }>): string[] {
  switch (operation.op) {
    case 'create':
      return [...Object.keys(operation.object.props), 'text:text', 'kind'];
    case 'set':
      return Object.keys(operation.props);
    case 'text':
      return [`text:${operation.field}`];
    case 'convert':
      return ['kind', ...ownPropertyNames(operation.kind)];
    case 'replace':
      return Object.keys(operation.object.props).filter((name) => name.includes('/'));
  }
}

it('with a missing text base should have refused an earlier text of the tab', () => {
  holds(({ tabs }) => {
    for (const { settled } of tabs) {
      const refused = new Set<Id>();
      for (const { transaction, result } of settled) {
        const texts = transaction.operations.filter(({ op }) => op === 'text');
        if (result.status === 'accepted') {
          for (const { object, field } of result.overruled) if (field) refused.add(object);
          continue;
        }
        if (result.reason === 'text_base_missing') {
          expect(texts.every(({ object }) => refused.has(object))).toBe(true);
        }
        for (const { object } of texts) refused.add(object);
      }
    }
  });
});

it('OBJ-01 AK4: with several people in one text should keep every saved character', () => {
  holds(({ board, tabs, erased }) => {
    const texts = new Map(
      board
        .document()
        .objects.map((object) => [
          object.id,
          plainText(object.texts.text?.content ?? { type: 'doc', content: [] }),
        ]),
    );
    for (const { settled } of tabs) {
      const typed = new Map<Id, string[]>();
      for (const { transaction, result } of settled) {
        if (result.status === 'rejected' || result.overruled.length > 0) continue;
        for (const operation of transaction.operations) {
          if (operation.op !== 'text') continue;
          const characters = typed.get(operation.object) ?? [];
          typed.set(operation.object, [...characters, ...charactersOf(operation.update)]);
        }
      }
      for (const [object, characters] of typed) {
        const text = texts.get(object);
        if (text === undefined) continue;
        for (const character of characters) {
          if (!erased.has(character)) expect(text.split(character)).toHaveLength(2);
        }
      }
    }
  });
});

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

it('with a refused text should keep the own text', () => {
  holds(({ tabs, erased }) => {
    for (const { settled, keptTexts } of tabs) {
      const kept = new Set(keptTexts.map(({ object }) => object));
      const lost = settled.flatMap(({ transaction, result }) =>
        transaction.operations.flatMap((operation) => {
          if (operation.op !== 'text') return [];
          const remaining = charactersOf(operation.update).filter((each) => !erased.has(each));
          if (remaining.length === 0) return [];
          const isRefused =
            result.status === 'rejected' ||
            result.overruled.some(({ object, field }) => object === operation.object && field);
          return isRefused && !kept.has(operation.object) ? [operation.object] : [];
        }),
      );
      expect(lost).toEqual([]);
    }
  });
});
