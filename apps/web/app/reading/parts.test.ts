import type { StyledParagraph, TextPart } from '@zukumi/engine';
import type { Mark } from '@zukumi/model';
import { readers } from '@zukumi/plugins';
import { expect, it } from 'vitest';
import { checkedBlocks } from './checked-blocks';
import { partsOf } from './parts';

/** What the board draws of a text that a plugin has read. */
function readBy(plugin: keyof typeof readers, lines: string[]) {
  const text = lines.join('\n');
  return partsOf({ text, looks: [], directions: [] }, blocksIn(text, plugin));
}

const blocksIn = (text: string, plugin: keyof typeof readers = 'markdown') =>
  checkedBlocks(JSON.stringify(readers[plugin](text)), text);
const read = (...lines: string[]) => readBy('markdown', lines);

it('with a heading should set its words in bold, without the signs', () => {
  expect(read('## Summer party')).toMatchObject([
    {
      type: 'words',
      level: 2,
      paragraphs: [{ text: 'Summer party', runs: [{ start: 0, end: 12, face: 'bold' }] }],
    },
  ]);
});

it('with marks in a line should give each word its look', () => {
  const [part] = read('Ends **early**, _maybe_ ~~at ten~~');

  expect(part).toMatchObject({ level: 0, paragraphs: [{ text: 'Ends early, maybe at ten' }] });
  expect(part?.type === 'words' ? part.paragraphs[0]?.runs : []).toMatchObject([
    { start: 0, end: 5, face: 'regular', strike: false },
    { start: 5, end: 10, face: 'bold', strike: false },
    { start: 10, end: 12, face: 'regular', strike: false },
    { start: 12, end: 17, face: 'italic', strike: false },
    { start: 17, end: 18, face: 'regular', strike: false },
    { start: 18, end: 24, face: 'regular', strike: true },
  ]);
});

it('with marks within others should give the words all of them', () => {
  const [part] = read('**Bring _all_ ~~lamps~~**');

  expect(part?.type === 'words' ? part.paragraphs[0]?.runs : []).toMatchObject([
    { start: 0, end: 6, face: 'bold', strike: false },
    { start: 6, end: 9, face: 'bold_italic', strike: false },
    { start: 9, end: 10, face: 'bold', strike: false },
    { start: 10, end: 15, face: 'bold', strike: true },
  ]);
});

it('with code in a sentence should set it in smaller letters that are equally wide', () => {
  const [part] = read('Call **`endTheParty`** now');

  expect(part?.type === 'words' ? part.paragraphs[0]?.runs : []).toMatchObject([
    { face: 'regular' },
    { start: 5, end: 16, written: 8, face: 'mono', share: 0.85 },
    { face: 'regular' },
  ]);
});

it('with signs left out should know where its words stand in the text', () => {
  const [words, table] = read('Ends **early**', '', '| What |', '| --- |', '| Cake |');

  expect(words).toMatchObject({ paragraphs: [{ runs: [{ written: 0 }, { written: 7 }] }] });
  expect(table).toMatchObject({
    rows: [[{ runs: [{ written: 18 }] }], [{ runs: [{ written: 35 }] }]],
  });
});

it('with numbers in a list should keep them as they were written', () => {
  expect(read('3. Tables', '7. Chairs')).toMatchObject([
    {
      paragraphs: [
        { text: 'Tables', list: { list: 'number', level: 0 }, number: 3 },
        { text: 'Chairs', list: { list: 'number', level: 0 }, number: 7 },
      ],
    },
  ]);
});

it('with a dash before a line should make it an item without a number', () => {
  expect(read('- Lamps')).toMatchObject([
    { paragraphs: [{ text: 'Lamps', list: { list: 'bullet', level: 0 }, number: null }] },
  ]);
});

it('with a line that goes on with an item should set nothing before it', () => {
  expect(read('- [x] Lamps', '  from Kim')).toMatchObject([
    {
      paragraphs: [
        { text: 'Lamps', list: { list: 'check', level: 0 } },
        { text: 'from Kim', list: { level: 0 }, goesOn: true, runs: [{ written: 14 }] },
      ],
    },
  ]);
});

it('with sides given for the columns of a table should keep them', () => {
  expect(read('What | Price', '--- | --:', 'Cake | 3')).toMatchObject([{ sides: [null, 'end'] }]);
});

it('with only signs in a line should draw one between what is above and below', () => {
  expect(read('Lamps', '', '---', 'Cake')).toMatchObject([
    { type: 'words' },
    { type: 'separator' },
    { type: 'words' },
  ]);
});

it('with a table should set only its head in bold', () => {
  expect(read('| What | Who |', '| --- | --- |', '| Cake | Kim |')).toMatchObject([
    {
      type: 'table',
      rows: [
        [
          { text: 'What', runs: [{ face: 'bold' }] },
          { text: 'Who', runs: [{ face: 'bold' }] },
        ],
        [
          { text: 'Cake', runs: [{ face: 'regular' }] },
          { text: 'Kim', runs: [{ face: 'regular' }] },
        ],
      ],
    },
  ]);
});

it('with a quote should give what stands in it the same look as anywhere else', () => {
  expect(read('> # Party', '> - Lamps')).toMatchObject([
    {
      type: 'quote',
      parts: [
        { level: 1, paragraphs: [{ text: 'Party', runs: [{ written: 4, face: 'bold' }] }] },
        { level: 0, paragraphs: [{ text: 'Lamps', list: { list: 'bullet', level: 0 } }] },
      ],
    },
  ]);
});

it('with code should keep every space, and give a tab the room of four', () => {
  expect(read('```go', 'if (isLate) {', '\tend(\t);', '```')).toMatchObject([
    {
      type: 'code',
      label: { text: 'go', direction: 'ltr' },
      paragraphs: [
        { text: 'if (isLate) {', direction: 'ltr', runs: [{ written: 6 }] },
        {
          text: '    end(    );',
          direction: 'ltr',
          runs: [{ written: 20 }, { written: 21 }, { written: 25 }, { written: 26 }],
        },
      ],
    },
  ]);
});

it('with code in no given language should have no label', () => {
  expect(read('```', 'a', '```')).toMatchObject([{ label: null, paragraphs: [{ text: 'a' }] }]);
});

it('with boxes in a list should draw them, done or open', () => {
  expect(read('- [ ] Lamps', '- [x] Cake', '- [x]Chairs')).toMatchObject([
    {
      paragraphs: [
        { text: 'Lamps', list: { list: 'check', level: 0, checked: false } },
        { text: 'Cake', list: { list: 'check', level: 0, checked: true } },
        { text: '[x]Chairs', list: { list: 'bullet', level: 0 } },
      ],
    },
  ]);
});

it('with a box behind another sign should leave it in the words', () => {
  expect(read('- \\[x] Lamps', '- **[ ] Cake**')).toMatchObject([
    {
      paragraphs: [
        { text: '[x] Lamps', list: { list: 'bullet', level: 0 } },
        { text: '[ ] Cake', list: { list: 'bullet', level: 0 } },
      ],
    },
  ]);
});

it('with a look chosen in the bar should add it to what the signs say', () => {
  const text = '# 2 * 3 _is_ 6';
  const marks: Mark[] = [{ type: 'italic' }, { type: 'color', attrs: { color: 'blue' } }];
  const looks = [{ start: 2, end: 7, marks }];

  expect(partsOf({ text, looks, directions: [] }, blocksIn(text))).toMatchObject([
    {
      paragraphs: [
        {
          text: '2 * 3 is 6',
          runs: [
            { start: 0, end: 5, face: 'bold_italic', color: 'blue' },
            { start: 5, end: 6, face: 'bold', color: null },
            { start: 6, end: 8, face: 'bold_italic', color: null },
            { start: 8, end: 10, face: 'bold', color: null },
          ],
        },
      ],
    },
  ]);
});

it('with a program should colour its words and leave every line where it is', () => {
  expect(readBy('code', ['const cake = 2; // big', '\treturn "yes";'])).toMatchObject([
    {
      type: 'code',
      paragraphs: [
        {
          text: 'const cake = 2; // big',
          direction: 'ltr',
          runs: [
            { start: 0, end: 5, color: 'violet' },
            { start: 5, end: 13, color: null },
            { start: 13, end: 14, color: 'amber' },
            { start: 14, end: 16, color: null },
            { start: 16, end: 22, color: 'grey' },
          ],
        },
        {
          text: '    return "yes";',
          runs: [
            { start: 0, end: 4, color: null },
            { start: 4, end: 10, color: 'violet' },
            { start: 10, end: 11, color: null },
            { start: 11, end: 16, color: 'green' },
            { start: 16, end: 17, color: null },
          ],
        },
      ],
    },
  ]);
});

it.each([
  ['a heading', '# Plan\nWords', ['rtl', null]],
  ['some lines', 'Lamps\nCake', ['rtl', null]],
  ['a list', '- Lamps\n- Cake', ['rtl', null]],
  ['a list, still without words', '- \n- Cake', ['rtl', null]],
  ['a list, still without words behind the box', '- [ ] \n- Cake', ['rtl', null]],
  ['a table', '| What | Who |\n| Cake |', ['rtl', 'rtl', null]],
  ['a quote', '> Lamps\n> Cake', ['rtl', null]],
])(
  'with a direction chosen for the first line of %s should turn only that',
  (_, text, expected) => {
    const directions = [{ start: 0, end: text.indexOf('\n'), direction: 'rtl' as const }];

    const parts = partsOf({ text, looks: [], directions }, blocksIn(text));

    expect(parts.flatMap(paragraphsIn).map(({ direction }) => direction)).toEqual(expected);
  },
);

it('with a tab in a program should still know where the characters behind it were written', () => {
  const [part] = readBy('code', ['\tif x:']);

  const runs = part?.type === 'code' ? part.paragraphs.flatMap((line) => line.runs) : [];
  expect(runs[0]).toMatchObject({ start: 0, end: 4, written: 0 });
  expect(runs.slice(1).every(({ start, written }) => written === start - 3)).toBe(true);
});

function paragraphsIn(part: TextPart): readonly StyledParagraph[] {
  if (part.type === 'quote') return part.parts.flatMap(paragraphsIn);
  if (part.type === 'table') return part.rows.flat();
  return part.type === 'separator' ? [] : part.paragraphs;
}
