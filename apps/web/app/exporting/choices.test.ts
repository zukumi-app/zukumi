import { describe, expect, it } from 'vitest';
import {
  fileNameOf,
  filesOf,
  partsFor,
  targetsOf,
  usualPart,
  type Chosen,
  type Contents,
} from './choices';

const nothing: Contents = { selection: [], frames: [] };
const everything: Contents = { selection: ['a', 'b'], frames: ['f', 'g', 'h'] };
const area = { x: 10, y: 20, width: 300, height: 200 };

describe('contents', () => {
  it('SVE-05 AK1: with a selection and frames should offer all four', () => {
    expect(partsFor(everything)).toEqual(['board', 'selection', 'frames', 'area']);
  });

  it('SVE-05 AK4: with neither a selection nor frames should offer the board and an area', () => {
    expect(partsFor(nothing)).toEqual(['board', 'area']);
  });
});

describe('usual choice', () => {
  it('SVE-05 AK1: with a selection should take it', () => {
    expect(usualPart('png', everything, 'selection', 'board')).toBe('selection');
  });

  it('SVE-06 AK1: with frames and nothing selected should make a page for each', () => {
    expect(usualPart('pdf', { ...everything, selection: [] }, 'selection', null)).toBe('frames');
  });

  it('SVE-06 AK1: without frames should put the board on one page', () => {
    expect(usualPart('pdf', nothing, 'selection', null)).toBe('board');
  });

  it('SVE-05 AK1: with frames and nothing selected should draw the board as one picture', () => {
    expect(usualPart('png', { ...everything, selection: [] }, 'selection', null)).toBe('board');
  });

  it('SVE-05 AK1: with the menu of the board should mean the board, whatever is still selected', () => {
    expect(usualPart('png', everything, 'board', 'selection')).toBe('board');
    expect(usualPart('pdf', everything, 'board', 'selection')).toBe('frames');
  });

  it('SVE-05 AK5: with the key pressed should offer what was exported last', () => {
    expect(usualPart('png', everything, 'last', 'area')).toBe('area');
  });

  it('SVE-05 AK5: with the key pressed for the first time should begin with the selection', () => {
    expect(usualPart('png', everything, 'last', null)).toBe('selection');
  });

  it('SVE-05 AK5: with nothing selected any more should not insist on the selection', () => {
    expect(usualPart('png', nothing, 'last', 'selection')).toBe('board');
  });
});

describe('targets', () => {
  const chosen: Chosen = { part: 'board', frames: [], area: null };

  it('SVE-06 AK1: with some frames chosen should keep the order people have given them', () => {
    expect(targetsOf({ ...chosen, part: 'frames', frames: ['h', 'f'] }, everything)).toEqual([
      { type: 'frame', frame: 'f' },
      { type: 'frame', frame: 'h' },
    ]);
  });

  it('SVE-05 AK1: with the board chosen should mean all of it, whatever is selected', () => {
    expect(targetsOf({ ...chosen, part: 'board' }, everything)).toEqual([{ type: 'board' }]);
  });

  it('SVE-05 AK1: with the selection should name its objects', () => {
    expect(targetsOf({ ...chosen, part: 'selection' }, everything)).toEqual([
      { type: 'selection', objects: ['a', 'b'] },
    ]);
  });

  it('SVE-05 AK4: with an area should name exactly that', () => {
    expect(targetsOf({ ...chosen, part: 'area', area }, everything)).toEqual([
      { type: 'area', area },
    ]);
  });

  it('with no area drawn yet should have nothing to draw', () => {
    expect(targetsOf({ ...chosen, part: 'area' }, everything)).toEqual([]);
  });
});

describe('files', () => {
  const [first, second] = [{ title: 'Halle' }, { title: null }];

  it('SVE-06 AK1: with several frames should put all pages into one document', () => {
    expect(filesOf('pdf', [first, second])).toEqual([{ title: null, drawings: [first, second] }]);
  });

  it('SVE-05 AK1: with several frames should save one picture for each', () => {
    expect(filesOf('png', [first, second])).toEqual([
      { title: 'Halle', drawings: [first] },
      { title: null, drawings: [second] },
    ]);
  });

  it('SVE-06 AK1: with a single frame should name the document after it', () => {
    expect(filesOf('pdf', [first])).toEqual([{ title: 'Halle', drawings: [first] }]);
  });

  it('with nothing drawn should have no file', () => {
    expect(filesOf('csv', [])).toEqual([]);
  });
});

describe('file name', () => {
  it.each([
    ['Plan: Halle 3/4', 'pdf', 'Plan Halle 3 4.pdf'],
    ['  Übersicht für Łódź ', 'png', 'Übersicht für Łódź.png'],
    ['..verborgen..', 'svg', 'verborgen.svg'],
    ['???', 'png', 'board.png'],
    ['a\u202Efdp', 'pdf', 'a fdp.pdf'],
  ] as const)(
    'with the board "%s" should yield a name that every system accepts',
    (name, format, file) => {
      expect(fileNameOf(name, format)).toBe(file);
    },
  );

  it('with a very long name should shorten it', () => {
    expect(fileNameOf('a'.repeat(300), 'png')).toBe(`${'a'.repeat(100)}.png`);
  });
});
