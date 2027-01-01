import { describe, expect, it, vi } from 'vitest';
import { testObject } from '../test-support.ts';
import { leaveSlideGone } from './board-mirror.ts';
import { setUp } from './test-support.ts';

// The first note reaches from 500, 300 to 700, 500 on the screen, which is 0, 0 to 200, 200.
const second = testObject('b', 'note', { x: 300 });

it('ZFL-04: with "select all" should select every object', () => {
  const { interaction, selection } = setUp(second);

  interaction.run({ type: 'select_all' });

  expect(selection.ids).toEqual(['a', 'b']);
});

it.each([
  ['still there', 'slide', ['a']],
  ['deleted by somebody else', 'gone', []],
])(
  'WRK-11 AK5: with the slide shown %s should only delete what can be seen',
  (_case, slide, deleted) => {
    const around = { x: -50, y: -50, width: 400, height: 400 };
    const { interaction, scene, selection, intents } = setUp(testObject('slide', 'frame', around));
    selection.set(['a'], 'pointer');

    leaveSlideGone({ scene, selection, settings: { slide } });
    interaction.run({ type: 'delete' });

    const operations = intents.flatMap((intent) =>
      intent.type === 'commit' ? intent.operations : [],
    );
    expect(operations.map(({ object }) => object)).toEqual(deleted);
  },
);

it('ZFL-04 AK2: with several being selected should add every clicked object', () => {
  const { interaction, selection, send } = setUp(second);
  selection.set(['a'], 'pointer');
  interaction.run({ type: 'multi_select', on: true });

  send('pointerdown', 900, 400);
  send('pointerup', 900, 400);

  expect(selection.ids).toEqual(['a', 'b']);
});

it('BAR-04 AK1: with the focus moved on should select nothing and bring the object into view', () => {
  const { interaction, selection, surroundings } = setUp(second);
  const [reveal, showFocus] = [vi.fn(), vi.fn()];
  Object.assign(surroundings, { reveal, showFocus });
  selection.focus = 'a';

  const hasMoved = interaction.run({ type: 'focus_next' });

  expect(hasMoved).toBe(true);
  expect([selection.shownFocus, selection.ids]).toEqual(['b', []]);
  expect(reveal).toHaveBeenCalledExactlyOnceWith('b');
  expect(showFocus).toHaveBeenCalledTimes(1);
});

it('BAR-04 AK1: with the focus on the first object should leave the way back to the browser', () => {
  const { interaction, selection } = setUp(second);
  selection.focus = 'a';

  expect(interaction.run({ type: 'focus_previous' })).toBe(false);
});

it.each([
  { type: 'toggle_focused', selected: ['b'] },
  { type: 'extend_focused', selected: ['a', 'b'] },
] as const)('BAR-04 AK1: with $type should select $selected', ({ type, selected }) => {
  const { interaction, selection } = setUp(second);
  selection.set(['a'], 'keyboard');
  selection.focus = 'b';

  interaction.run({ type });

  expect(selection.ids).toEqual(selected);
});

it('BAR-04 AK1: with the object in focus opened should select it and write at its end', () => {
  const { interaction, selection, intents } = setUp(second);
  selection.focus = 'b';

  interaction.run({ type: 'open_focused' });

  expect(selection.ids).toEqual(['b']);
  expect(intents).toMatchObject([
    { type: 'write', object: { id: 'b' }, field: 'text', draft: false, caret: 'end' },
  ]);
});

it.each([{ focus: null }, { focus: 'b', readOnly: true }])(
  'with $focus in focus and readOnly: $readOnly should open nothing',
  ({ focus, readOnly = false }) => {
    const { interaction, selection, settings, intents } = setUp(second);
    settings.readOnly = readOnly;
    selection.focus = focus;

    interaction.run({ type: 'open_focused' });

    expect(intents).toEqual([]);
  },
);

describe('cancelling', () => {
  it('with a drag going on should put the object back and save nothing', () => {
    const { interaction, intents, send } = setUp();
    send('pointerdown', 600, 400);
    send('pointermove', 800, 500);

    interaction.run({ type: 'cancel' });

    expect([interaction.gesture, interaction.carriedBy]).toEqual(['none', { x: 0, y: 0 }]);
    expect(intents).toEqual([]);
  });

  it('with a tool chosen should return to selecting and keep the selection', () => {
    const { interaction, selection } = setUp();
    selection.set(['a'], 'pointer');
    interaction.setTool('note', true);

    interaction.run({ type: 'cancel' });

    expect([interaction.tool, interaction.toolKept]).toEqual(['select', false]);
    expect(selection.ids).toEqual(['a']);
  });

  it('with nothing else going on should clear the selection', () => {
    const { interaction, selection } = setUp();
    selection.set(['a'], 'pointer');

    interaction.run({ type: 'cancel' });

    expect(selection.ids).toEqual([]);
  });
});

describe('moving with keys', () => {
  it('OBJ-14 AK9: with a selection should save its new place and keep it in view', () => {
    const { interaction, selection, intents, surroundings } = setUp();
    const reveal = vi.fn();
    Object.assign(surroundings, { reveal });
    selection.set(['a'], 'keyboard');

    interaction.run({ type: 'nudge', dx: 10, dy: -1 });

    expect(intents).toEqual([
      {
        type: 'commit',
        operations: [{ op: 'set', object: 'a', props: { x: 10, y: -1 } }],
        select: ['a'],
      },
    ]);
    expect(reveal).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('with nothing selected should move the view in larger steps', () => {
    const { interaction, viewport, intents } = setUp();

    interaction.run({ type: 'nudge', dx: 1, dy: 0 });

    expect(viewport.camera.view.center).toEqual({ x: 40, y: 0 });
    expect(intents).toEqual([]);
  });
});

describe('creating without a pointer', () => {
  it('ZFL-10 AK5: with a tool chosen should create the object on free space and open it', () => {
    const { interaction, selection, intents, surroundings } = setUp();
    const reveal = vi.fn();
    Object.assign(surroundings, { reveal, freePlace: () => ({ x: -300, y: 40 }) });
    interaction.setTool('note', false);

    interaction.run({ type: 'place_at_center' });

    expect(intents).toMatchObject([
      { type: 'commit', operations: [{ op: 'create', kind: 'note', props: { x: -300, y: 40 } }] },
      { type: 'write', object: { id: 'new-1' } },
    ]);
    expect(selection.ids).toEqual(['new-1']);
    expect(reveal).toHaveBeenCalledExactlyOnceWith('new-1');
    expect(interaction.tool).toBe('select');
  });

  it('ZFL-10 AK5: with the text tool chosen should show a text on free space and save nothing while it is empty', () => {
    const { interaction, intents, surroundings } = setUp();
    const setDraft = vi.fn();
    Object.assign(surroundings, { setDraft, freePlace: () => ({ x: -300, y: 40 }) });
    interaction.setTool('text', false);

    interaction.run({ type: 'place_at_center' });

    expect(setDraft.mock.calls[0]?.[0]).toMatchObject({
      kind: 'text',
      props: { x: -300, y: 40 },
    });
    expect(intents).toEqual([]);
  });

  it('with no tool that creates something should create nothing', () => {
    const { interaction, intents } = setUp();

    interaction.run({ type: 'place_at_center' });

    expect(intents).toEqual([]);
  });

  it('with a tool kept should stay ready for the next object', () => {
    const { interaction } = setUp();
    interaction.setTool('note', true);

    interaction.run({ type: 'place_at_center' });

    expect(interaction.tool).toBe('note');
  });
});
