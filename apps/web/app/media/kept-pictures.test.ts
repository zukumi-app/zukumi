import { afterEach, expect, it } from 'vitest';
import { KeptPictures } from './kept-pictures';

const mebibyte = 1024 * 1024;

/** Only its size counts. */
function pictureOf(mebibytes: number): Blob {
  return Object.defineProperty(new Blob(), 'size', { value: mebibytes * mebibyte });
}

const opened: KeptPictures[] = [];

afterEach(() => {
  for (const kept of opened.splice(0)) kept.clear();
});

function keptWith(sizes: Readonly<Record<string, number>>): KeptPictures {
  const kept = new KeptPictures();
  opened.push(kept);
  for (const [media, size] of Object.entries(sizes)) kept.put(media, pictureOf(size));
  return kept;
}

const namesIn = (kept: KeptPictures, ...names: string[]) =>
  names.filter((name) => kept.get(name) !== undefined);

it('with room for all pictures should keep them', () => {
  const kept = keptWith({ ladder: 60, shed: 60, tent: 8 });

  expect(namesIn(kept, 'ladder', 'shed', 'tent')).toEqual(['ladder', 'shed', 'tent']);
});

it('with too little room should give up the one nobody has asked for the longest time', () => {
  const kept = keptWith({ ladder: 60, shed: 60 });
  kept.get('ladder');

  kept.put('tent', pictureOf(60));

  expect(namesIn(kept, 'ladder', 'shed', 'tent')).toEqual(['ladder', 'tent']);
});

it('with the same picture again should count it once', () => {
  const kept = keptWith({ ladder: 60, shed: 60 });

  kept.put('shed', pictureOf(60));

  expect(namesIn(kept, 'ladder', 'shed')).toEqual(['ladder', 'shed']);
});

it('with some no longer shown should give them up and have their room again', () => {
  const kept = keptWith({ ladder: 100, tent: 8 });

  kept.keepOnly(new Set(['tent']));
  kept.put('shed', pictureOf(100));

  expect(namesIn(kept, 'ladder', 'shed', 'tent')).toEqual(['shed', 'tent']);
});

it('with a board and a version open should give up the oldest of both once they need too much together', () => {
  const board = keptWith({ ladder: 60, shed: 40 });
  const version = keptWith({ ladder: 20 });
  board.get('ladder');

  version.put('tent', pictureOf(40));

  expect(namesIn(board, 'ladder', 'shed')).toEqual(['ladder']);
  expect(namesIn(version, 'ladder', 'tent')).toEqual(['ladder', 'tent']);
});

it('with one of two emptied should leave its room to the other', () => {
  const board = keptWith({ ladder: 60 });
  const version = keptWith({ shed: 60 });

  version.clear();
  board.put('tent', pictureOf(60));

  expect(namesIn(board, 'ladder', 'tent')).toEqual(['ladder', 'tent']);
  expect(namesIn(version, 'shed')).toEqual([]);
});
