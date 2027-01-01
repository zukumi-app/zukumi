import { assigneesOf, boardObjectSchema, createdObject } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { arrangementOf } from '../board-file/bring-in';
import { boardObject, viewOf } from '../board/test-support';
import { resultSheetOf, type ResultSheet } from './result-sheet';
import { sheetHtml, sheetText } from './sheet-copy';
import { sheetArrangement, sheetObjects } from './sheet-objects';
import { type NamedPerson, wordsOf, type SheetWords } from './sheet-words';

const ada = {
  id: crypto.randomUUID(),
  known: { name: 'Ada', color: 'ocean', picture: 'portrait' },
} as const;
const ben = {
  id: crypto.randomUUID(),
  known: { name: 'Ben', color: 'berry', picture: null },
} as const;
const empty: ResultSheet = {
  ...{ question: null, voters: null, frame: null, notes: 0, chosen: [], moreChosen: 0 },
  ...{ steps: [], moreSteps: 0, frames: [], moreFrames: 0 },
};
const full: ResultSheet = {
  ...empty,
  ...{ question: 'Was zuerst?', voters: 8, notes: 12, frame: { title: 'Ideen', notes: 12 } },
  chosen: [{ id: 'a', text: 'Holz & <Leim>', color: 'mint', votes: 9 }],
  steps: [
    { id: 'b', text: 'Teile bestellen', assignees: [ada.id], due: '2027-01-12' },
    { id: 'c', text: 'Raum anfragen', assignees: [], due: null },
    { id: 'd', text: 'Tor ölen', assignees: ['unknown'], due: null },
  ],
};

function words(sheet: ResultSheet): SheetWords {
  const text = (key: string, values: Record<string, string | number> = {}): string =>
    [key.split('.').at(-1), ...Object.values(values)].join(' ');
  const day = (date: Date): string => date.toISOString().slice(0, 10);
  const occasion = {
    ...{ board: 'Reparaturtag', today: new Date('2026-12-28T12:00:00Z') },
    people: new Map<string, NamedPerson>([
      [ada.id, ada.known],
      [ben.id, ben.known],
    ]),
  };
  return wordsOf(sheet, { text, day }, occasion);
}

it('WRK-12 AK2: without a vote should take the name of the board as the topic', () => {
  const { topic, facts } = words(empty);

  expect({ topic, facts }).toEqual({ topic: 'Reparaturtag', facts: '2026-12-28' });
});

it('WRK-12 AK2: with a picture of who is in charge should show it in the preview alone', () => {
  const sheet = words(full);

  const outside = [sheetHtml(sheet), JSON.stringify(sheetObjects(sheet, () => true))];

  expect(sheet.steps.items[0]?.people).toEqual([{ id: ada.id, ...ada.known }]);
  expect(outside.join(' ')).not.toContain('portrait');
});

it('WRK-12 AK2: with a copy should keep the outline for programs without markup', () => {
  expect(sheetText(words(full))).toBe(
    [
      'Was zuerst?\n2026-12-28 · notes 12, voters 8',
      'chosen\n1. Holz & <Leim> (count 9)',
      'steps\n- Teile bestellen (Ada, due 2027-01-12)\n- Raum anfragen (nobody, noDay)\n- Tor ölen (noDay)',
      'where 12 Ideen',
    ].join('\n\n'),
  );
});

it('WRK-12 AK2: with a copy should give headings and lists, and texts only as text', () => {
  const html = sheetHtml(words(full));

  expect(html).toContain('<h1>Was zuerst?</h1>');
  expect(html).toContain('<h2>chosen</h2><ol><li>Holz &amp; &lt;Leim&gt; (count 9)</li></ol>');
  expect(html).toContain('<h2>steps</h2><ul><li>Teile bestellen (Ada, due 2027-01-12)</li>');
});

it('WRK-12 AK2: with the sheet on the board should lie in one frame, one piece below the other', () => {
  const [frame, ...pieces] = sheetObjects(words(full), () => true);
  const tops = pieces.map(({ props }) => ('y' in props ? props.y : 0));

  expect(frame?.kind).toBe('frame');
  expect(pieces.every(({ props }) => props.parent === frame?.id)).toBe(true);
  expect(new Set(tops).size).toBe(pieces.length);
  expect(tops).toEqual(tops.toSorted((a, b) => a - b));
});

it('WRK-12 AK2: with the sheet put on free space should ask for its size and select only the frame', () => {
  const freePlace = vi.fn(() => ({ x: 500, y: -300 }));
  const [frame] = sheetObjects(words(full), () => true);
  const size = frame?.kind === 'frame' ? frame.props : { width: 0, height: 0 };

  const { operations, created } = sheetArrangement(
    words(full),
    () => true,
  )({ view: viewOf(), freePlace });

  const [first] = operations;
  expect(freePlace).toHaveBeenCalledExactlyOnceWith({ width: size.width, height: size.height });
  expect(first).toMatchObject({ op: 'create', kind: 'frame', props: { x: 500, y: -300 } });
  expect(created).toEqual([first?.object]);
});

it('WRK-12 AK2: with much to show should make the frame large enough for everything', () => {
  const steps = Array.from({ length: 20 }, (_, index) => ({
    ...{ id: String(index), text: '見積もりを確認する'.repeat(12), assignees: [], due: null },
  }));

  const [frame, ...pieces] = sheetObjects(words({ ...full, steps, moreSteps: 4 }), () => true);

  const ends = pieces.map((piece) =>
    piece.kind === 'shape' ? piece.props.y + piece.props.height : 0,
  );
  expect(frame?.kind === 'frame' && frame.props.height).toBeGreaterThan(Math.max(...ends));
});

it('WRK-12 AK2: with thousands of frames should say how many are missing and stay a valid object', () => {
  const objects = Array.from({ length: 2600 }, (_, index) => [
    boardObject('frame', {}, { id: `f${String(index)}`, text: 'Ideen' }),
    boardObject('note', { parent: `f${String(index)}` }, { id: `n${String(index)}`, text: 'Holz' }),
  ]).flat();

  const sheet = resultSheetOf({ view: viewOf(...objects), vote: null, isHidden: () => false });
  const [frame] = sheetObjects(words(sheet), () => true);

  expect([sheet.frames.length, sheet.moreFrames]).toEqual([50, 2550]);
  expect(sheetText(words(sheet))).toContain('moreFrames 2550');
  expect(boardObjectSchema.safeParse(frame).success).toBe(true);
});

it('WRK-12 AK2: with somebody in charge should put them in charge instead of writing the name', () => {
  const objects = sheetObjects(words(full), (person) => person === ada.id);

  expect(objects.flatMap(assigneesOf)).toEqual([ada.id]);
  expect(JSON.stringify(objects)).not.toContain('Ada');
});

it('WRK-12 AK2: with somebody who has no access any more should leave the place open', () => {
  const objects = sheetObjects(words(full), () => false);

  expect(objects.flatMap(assigneesOf)).toEqual([]);
});

it('WRK-12 AK2: with an earlier sheet put on free space should not count it as something collected', () => {
  const pieces = sheetObjects(words(full), () => true);
  const freePlace = () => ({ x: 512.3, y: -300 });
  const { operations } = arrangementOf(pieces)({ view: viewOf(), freePlace });
  const placed = operations
    .flatMap((operation) => (operation.op === 'create' ? [createdObject(operation)] : []))
    .map((object, index) => ({ ...object, texts: pieces[index]?.texts ?? {} }));

  const { frames } = resultSheetOf({
    view: viewOf(...placed),
    vote: null,
    isHidden: () => false,
  });

  expect(placed).toHaveLength(pieces.length);
  expect(frames).toEqual([]);
});

it('WRK-12 AK2: with an earlier sheet on the board should not count it as something collected', () => {
  const [frame, ...pieces] = sheetObjects(words(full), () => true);
  const ideas = boardObject('frame', {}, { id: 'f', text: 'Ideen' });
  const drawn = boardObject('shape', { parent: 'f' }, { id: 's', text: 'Holz' });
  const objects = [ideas, drawn, ...(frame === undefined ? [] : [frame]), ...pieces];

  const { frames } = resultSheetOf({
    view: viewOf(...objects),
    vote: null,
    isHidden: () => false,
  });

  expect(frames).toEqual([{ id: 'f', title: 'Ideen', texts: 1 }]);
});

it('WRK-12 AK2: with several people in charge of a step should name all of them and take them over', () => {
  const steps = [
    { id: 'b', text: 'Teile bestellen', assignees: [ada.id, 'unknown', ben.id], due: null },
  ];
  const sheet = words({ ...empty, steps });

  expect(sheetText(sheet)).toContain('- Teile bestellen (Ada, Ben, noDay)');
  expect(sheetObjects(sheet, () => true).flatMap(assigneesOf)).toEqual([ada.id, ben.id]);
});
