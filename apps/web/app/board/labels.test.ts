import { expect, it, vi } from 'vitest';
import { engineLabels, type Describing } from './labels';
import { boardObject, inCharge, savedWith } from './test-support';

const translate = vi.fn((key: string, values: Record<string, string | number> = {}) =>
  [key, ...Object.values(values)].join(' '),
);

const nothing: Describing = {
  personName: () => null,
  shortName: () => null,
  isAway: () => false,
  authorOf: () => null,
  notesOf: () => [],
  dayOf: (day) => `day ${day}`,
};

it('BAR-01 AK1, BAR-06 AK2: with a note should name kind, colour and text', () => {
  const { describe } = engineLabels(translate);

  const name = describe(boardObject('note', { color: 'mint' }, { text: 'Repair corner' }));

  expect(name).toBe('board.describe.note color.mint Repair corner');
});

it('with a board that has just opened should ask for no text that comes later', () => {
  translate.mockClear();

  engineLabels(translate);

  const asked = translate.mock.calls.map(([key]) => key);
  expect(asked.filter((key) => !key.startsWith('board.'))).toEqual([]);
});

it('NOT-08 AK1: with labels on a note should name them after its text', () => {
  const { describe } = engineLabels(translate);

  const name = describe(boardObject('note', { 'labels/a': 'Food' }, { text: 'Salad' }));

  expect(name).toBe('board.describe.labelled board.describe.note color.straw Salad Food');
});

it('BAR-01 AK1, BAR-06 AK2: with a card should name colour, labels, that it is done and when it is due', () => {
  const props = { color: 'mint', 'labels/a': 'Food', done: true, due: '2026-05-03' } as const;
  const card = boardObject('card', props, { text: 'Salad' });

  const name = engineLabels(translate, nothing).describe(card);

  expect(name).toBe(
    [
      'board.describe.due board.describe.done board.describe.labelled board.describe.card',
      'color.mint Salad Food day 2026-05-03',
    ].join(' '),
  );
});

it('BAR-01 AK1: with a card that is open and has no day should not speak of either', () => {
  const card = boardObject('card', { color: 'mint' }, { text: 'Salad' });

  expect(engineLabels(translate, nothing).describe(card)).toBe(
    'board.describe.card color.mint Salad',
  );
});

it('BAR-01 AK1: with a checklist should say how much of it is done', () => {
  const note = boardObject('note', { color: 'mint' }, { text: 'Glue' });
  const field = note.texts['text'];
  if (field === undefined) throw new Error('A note has a text');
  const item = (checked: boolean) => ({
    type: 'paragraph' as const,
    attrs: { list: 'check' as const, level: 0, checked },
    content: [{ type: 'text' as const, text: 'Glue' }],
  });
  const content = { type: 'doc' as const, content: [item(true), item(false), item(false)] };

  const name = engineLabels(translate).describe({
    ...note,
    texts: { text: { ...field, content } },
  });

  expect(name).toMatch(/^board\.describe\.checked board\.describe\.note color\.mint .* 1 3$/);
});

it('BAR-01 AK1: with an empty shape should say that it is empty', () => {
  const { describe } = engineLabels(translate);

  const name = describe(boardObject('shape', { variant: 'diamond' }));

  expect(name).toBe('board.describe.shape variant.diamond board.describe.empty');
});

it('NOT-07 AK1, BAR-01 AK1: with a known author should name them after the text', () => {
  const { describe } = engineLabels(translate, { ...nothing, authorOf: () => 'Mira' });

  const name = describe(boardObject('note', { color: 'mint' }, { text: 'Repair corner' }));

  expect(name).toBe('board.describe.by board.describe.note color.mint Repair corner Mira');
});

it('OBJ-07 AK3: with a picture nobody has described should say so', () => {
  const { describe } = engineLabels(translate);

  const name = describe(boardObject('image'));

  expect(name).toBe('board.describe.other kind.image picture.noWords');
});

it.each([
  { kind: 'text', name: 'board.describe.text Ladder' },
  { kind: 'connector', name: 'board.describe.connector Ladder' },
  { kind: 'frame', name: 'board.describe.frame Ladder' },
] as const)(
  'BAR-01 AK1: with an object of the kind $kind should say so with its text',
  ({ kind, name }) => {
    const { describe } = engineLabels(translate);

    expect(describe(boardObject(kind, {}, { text: 'Ladder' }))).toBe(name);
  },
);

it('BAR-01 AK6: with more objects than are listed should name their number', () => {
  expect(engineLabels(translate).total(900)).toBe('board.total 900');
});

it('WRK-09 AK1, BAR-01 AK1: with several people in charge should name all of them, however many circles there are', () => {
  const people = Array.from({ length: 5 }, () => crypto.randomUUID());
  const note = boardObject('note', inCharge(...people), { text: 'Paint' });
  const personName = (id: string) => `P${String(people.findIndex((each) => each === id))}`;

  const spoken = engineLabels(translate, { ...nothing, personName }).describe(note);
  const unnamed = engineLabels(translate, nothing).describe(note);

  expect(spoken).toMatch(/Paint P0, P1, P2, P3, P4$/);
  expect(unnamed).not.toContain('assigned');
});

it.each(['locked', 'protected'] as const)(
  'ZFL-09 AK2, BAR-01 AK1: with a %s object should say so after everything else',
  (hold) => {
    const { describe } = engineLabels(translate);

    const name = describe(boardObject('text', { [hold]: true }, { text: 'Ladder' }));

    expect(name).toBe(`board.describe.${hold} board.describe.text Ladder`);
  },
);

it('WRK-13 AK1, BAR-01 AK1: with a frame should say that its contents are hidden', () => {
  const { describe } = engineLabels(translate);

  const name = describe(boardObject('frame', { isVeiled: true }, { text: 'Ladder' }));

  expect(name).toBe('board.describe.veiled board.describe.frame Ladder');
});

it('NOT-10 AK1, BAR-01 AK1: with a stack should name the number of notes and the top one', () => {
  const notes = [boardObject('note', {}, { text: 'Bread' }), boardObject('note')];
  const { describe } = engineLabels(translate, { ...nothing, notesOf: () => notes });

  expect(describe(boardObject('stack'))).toBe('board.describe.stack 2 Bread');
});

it.each([
  ['known', 'mira', 'board.describe.figure Mira'],
  ['nobody knows', 'gone', 'board.describe.unnamedFigure'],
])(
  'WRK-09 AK1, BAR-01 AK1: with the figure of a person who is %s should say so',
  (_, person, name) => {
    const personName = (account: string) => (account === 'mira' ? 'Mira' : null);
    const { describe } = engineLabels(translate, { ...nothing, personName });

    expect(describe(boardObject('person_figure', { person }))).toBe(name);
  },
);

it.each([
  ['person_figure', { person: 'mira' }],
  ['note', { assignee: 'mira' }],
] as const)('WRK-09 AK3, BAR-01 AK1: with the person of a %s away should say so', (kind, props) => {
  const away = { ...nothing, personName: () => 'Mira', isAway: () => true };
  const { describe } = engineLabels(translate, away);

  expect(describe(boardObject(kind, props))).toContain('board.describe.away Mira');
});

it('WRK-04 AK13: with nobody to be named should not say who is away', () => {
  const { describe } = engineLabels(translate, { ...nothing, isAway: () => true });

  expect(describe(boardObject('person_figure', { person: 'mira' }))).toBe(
    'board.describe.unnamedFigure',
  );
});

it.each(['note', 'card', 'shape'] as const)(
  'WRK-09 AK1, BAR-01 AK1: with somebody in charge of a %s should name them',
  (kind) => {
    const { describe } = engineLabels(translate, { ...nothing, personName: () => 'Mira' });

    expect(describe(boardObject(kind, { assignee: 'mira' }, { text: 'Paint' }))).toMatch(
      /^board\.describe\.assigned .*Paint Mira$/,
    );
  },
);

it.each(['locked', 'protected'] as const)(
  'BAR-01 AK3: with a %s sheet in place of a hidden note should only say what it is',
  (state) => {
    const { describe } = engineLabels(translate);

    const name = describe(boardObject('hidden_sheet', { [state]: true }));

    expect(name).toBe('kind.hidden_sheet');
  },
);

it('NOT-08 AK4: with a person in charge should give the foot of a note the short name and keep the whole one', () => {
  const labels = engineLabels(translate, {
    ...nothing,
    personName: () => 'Aylin Torun',
    shortName: () => 'Aylin',
  });

  expect([labels.personName?.('aylin'), labels.fullName?.('aylin')]).toEqual([
    'Aylin',
    'Aylin Torun',
  ]);
});

it.each([
  ['nothing in it', []],
  ['an empty note on top', [boardObject('note'), boardObject('note', {}, { text: 'Bread' })]],
])('NOT-10 AK1, BAR-01 AK1: with a stack with %s should call it empty', (_case, notes) => {
  const { describe } = engineLabels(translate, { ...nothing, notesOf: () => notes });

  expect(describe(boardObject('stack'))).toBe(
    `board.describe.stack ${String(notes.length)} board.describe.empty`,
  );
});

it.each(['stroke', 'pad'] as const)(
  'BAR-01 AK1: with a %s should say what it is and not that words are missing',
  (kind) => {
    const { describe } = engineLabels(translate);

    expect(describe(boardObject(kind))).toBe(`kind.${kind}`);
  },
);

it('BAR-01 AK1: with a former version that knows no people should describe the objects without names', () => {
  const { describe } = engineLabels(translate);

  const names = [
    boardObject('person_figure', { person: 'mira' }),
    savedWith(boardObject('text', {}, { text: 'Paint' }), { assignee: 'mira' }),
    boardObject('stack'),
  ].map(describe);

  expect(names).toEqual([
    'board.describe.unnamedFigure',
    'board.describe.text Paint',
    'board.describe.stack 0 board.describe.empty',
  ]);
});
