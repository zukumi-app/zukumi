import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { boardObject, inCharge } from '../board/test-support';
import { newId } from '../connection/test-support';
import {
  clipboard,
  perform,
  showMeasures,
  copyLink,
  report,
  askToHide,
  askToClear,
  askWhoTakesCare,
  showInfo,
  engine,
  mayEdit,
  actions,
  now,
  preparePage,
  leavePage,
  open,
  note,
  performed,
} from './test-support/actions-page';

beforeEach(preparePage);

afterEach(leavePage);

it('with nothing selected should offer only to paste', () => {
  open([note()], 0);

  expect([...actions.offered.value]).toEqual(['paste']);
});

it('ZUG-10: with the right to view should offer to copy but nothing that changes the board', () => {
  open([note()]);

  mayEdit.value = false;

  expect([...actions.offered.value].toSorted()).toEqual([
    'copy',
    'copy_link',
    'report',
    'select_similar',
  ]);
});

it('with only locked objects should offer to unlock them and not to cut them', () => {
  open([note({ locked: true })]);

  expect(actions.offered.value.has('unlock')).toBe(true);
  expect(actions.offered.value.has('cut')).toBe(false);
});

it('with the key for locking used on a locked object should unlock it', () => {
  const locked = note({ locked: true });
  open([locked]);

  actions.act('lock');

  expect(engine.run).toHaveBeenCalledExactlyOnceWith({ type: 'unlock' });
});

it.each(['to_top', 'to_bottom'] as const)(
  'ZFL-08 AK6: with "%s" chosen for an object should run this command',
  (action) => {
    open([note()]);

    actions.act(action);

    expect(engine.run).toHaveBeenCalledExactlyOnceWith({ type: action });
  },
);

it('with an action that is not offered should do nothing', () => {
  open([note({ locked: true })]);

  actions.act('cut');

  expect(clipboard.write).not.toHaveBeenCalled();
});

it('ZFL-16 AK1: with a duplicate should lie beside the original and be selected', async () => {
  open([note({ x: 100, y: 50 }, 'Ladder')]);

  actions.act('duplicate');

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const [copy] = performed();
  expect(copy).toMatchObject({ op: 'create', props: { x: 120, y: 70 } });
  expect(perform.mock.calls[0]?.[1]).toEqual([copy?.object]);
});

it('ZFL-08 AK4: with a copied look should give it to the objects that are not locked', () => {
  const [mint, free, locked] = [
    note({ color: 'mint' }),
    note({ color: 'sky' }),
    note({ color: 'sky', locked: true }),
  ];
  open([mint, free, locked]);
  actions.act('copy_style');

  actions.act('paste_style');

  const changed = performed().map(({ object }) => object);
  expect(changed).toContain(free.id);
  expect(changed).not.toContain(locked.id);
});

it('ZFL-08 AK4: with a copied look pasted should write colour, border and font, never the text', () => {
  const look = {
    fill: 'mint',
    stroke: 'brick',
    strokeWidth: 4,
    fontSize: 30,
    textColor: 'blue',
  } as const;
  const from = boardObject('shape', { ...look, width: 500 }, { id: newId(), text: 'Mine' });
  const to = boardObject('shape', { width: 100 }, { id: newId(), text: 'Yours' });
  open([from, to]);
  actions.act('copy_style');

  actions.act('paste_style');

  const operations = performed().filter(({ object }) => object === to.id);
  const [operation, ...others] = operations;
  expect(others).toEqual([]);
  expect(operation).toMatchObject({ op: 'set', object: to.id, props: look });
  expect(operation).not.toHaveProperty(['props', 'width']);
});

it('ZFL-02 AK5: with exactly one object should copy the link to it', () => {
  const only = note();
  open([only]);

  actions.act('copy_link');

  expect(copyLink).toHaveBeenCalledExactlyOnceWith(only.id);
});

it('ZUS-11 AK1: with exactly one object should report it, also without the right to edit', () => {
  const only = note();
  open([only]);
  mayEdit.value = false;

  actions.act('report');

  expect(report).toHaveBeenCalledExactlyOnceWith(only.id);
});

it('ZUS-11 AK1: with several objects should not offer to report them', () => {
  open([note(), note()]);

  expect(actions.offered.value.has('report')).toBe(false);
});

it('ZFL-02 AK5: with several objects should not offer a link', () => {
  open([note(), note()]);

  expect(actions.offered.value.has('copy_link')).toBe(false);
});

it('OBJ-09 AK1: with a note and a locked note should turn only the free one into a shape', () => {
  const free = note();
  open([free, note({ locked: true })]);

  actions.act('convert_shape');

  expect(performed()).toEqual([{ op: 'convert', object: free.id, kind: 'shape' }]);
});

it('OBJ-04: with a connector should offer its bend in place of size and position', () => {
  open([boardObject('connector', { route: 'curved' })]);

  expect(actions.offered.value.has('bend')).toBe(true);
  expect(actions.offered.value.has('measures')).toBe(false);

  actions.act('bend');

  expect(showMeasures).toHaveBeenCalledOnce();
});

it.each([
  ['a free', {}, true],
  ['a locked', { locked: true }, false],
  ['a protected', { protected: true }, false],
])(
  'OBJ-04 AK16: with %s connector should offer to insert a step: %s',
  (_case, props, isOffered) => {
    const end = { object: null, anchor: null, x: 0, y: 0 };
    open([boardObject('connector', { start: end, end, ...props })]);

    expect(actions.offered.value.has('insert_step')).toBe(isOffered);
  },
);

it.each([
  ['add_caption', false],
  ['choose_caption', true],
] as const)(
  'OBJ-04 AK18, AK20: with the action %s should leave it to the canvas',
  (action, goesBack) => {
    open([boardObject('connector', {}, { text: 'Yes' })]);

    actions.act(action);

    expect(engine.run).toHaveBeenCalledExactlyOnceWith({ type: action });
    // The arrow keys belong to the board, the characters to the new text.
    expect(engine.focus).toHaveBeenCalledTimes(goesBack ? 1 : 0);
  },
);

it('ZFL-09 AK2: with full access should offer to protect, and to remove the protection', () => {
  now.mayProtect = true;
  open([note()]);
  expect(actions.offered.value.has('protect')).toBe(true);
  expect(actions.offered.value.has('unprotect')).toBe(false);

  const guarded = note({ protected: true });
  open([guarded]);
  actions.act('protect');

  expect(performed()).toEqual([{ op: 'set', object: guarded.id, props: { protected: false } }]);
});

it.each(['hide_from_others', 'show_to_others'] as const)(
  'WRK-13 AK1: with "%s" possible should ask first, by the same command',
  (action) => {
    now.hiding = action;
    const only = note();
    open([only]);

    actions.act('hide_from_others');

    expect(askToHide).toHaveBeenCalledWith(only.id);
    expect(performed()).toEqual([]);
  },
);

it('OBJ-09 AK3: with a note among the selected objects should ask who shall take care of it', () => {
  open([note(), boardObject('text')]);

  actions.act('assign');

  expect(askWhoTakesCare).toHaveBeenCalledOnce();
  expect(performed()).toEqual([]);
});

it.each([
  ['nobody to be named', () => [note()], { own: null }],
  ['only a text', () => [boardObject('text')], {}],
  ['a locked note', () => [note({ locked: true })], {}],
  ['a note only this person sees', () => [note()], { isHidden: true }],
])('WRK-04 AK13, OBJ-09 AK3: with %s should not offer to assign it', (_, objectsOf, state) => {
  if ('own' in state) now.own = state.own;
  if ('isHidden' in state) now.isHidden = state.isHidden;

  open(objectsOf());

  expect((['assign', 'assign_me'] as const).some((each) => actions.offered.value.has(each))).toBe(
    false,
  );
});

it('OBJ-09 AK7: with assigning turned off should offer nothing of it, not even by key', () => {
  now.isAssigning = false;
  open([note()]);

  actions.act('assign');
  actions.act('assign_me');

  const offered = ['assign', 'assign_me', 'release_me', 'unassign'] as const;
  expect(offered.filter((each) => actions.offered.value.has(each))).toEqual([]);
  expect(askWhoTakesCare).not.toHaveBeenCalled();
  expect(performed()).toEqual([]);
});

it('OBJ-09 AK7: with assigning turned off should only offer to take off who is in charge already', () => {
  now.isAssigning = false;
  const [free, taken] = [note(), note({ assignee: 'tom' })];
  open([free, taken]);
  const offered = ['assign', 'assign_me', 'release_me', 'unassign'] as const;
  const before = offered.filter((each) => actions.offered.value.has(each));

  actions.act('unassign');

  expect(before).toEqual(['unassign']);
  expect(performed()).toEqual([{ op: 'set', object: taken.id, props: { assignee: null } }]);
});

it('OBJ-09 AK4: with the key for assigning used should take all notes that others have or nobody', () => {
  const [free, taken, mine] = [note(), note({ assignee: 'tom' }), note({ assignee: 'mira' })];
  open([free, taken, mine]);

  actions.act('assign_me');

  expect(performed()).toEqual([
    { op: 'set', object: free.id, props: { 'assignees/mira': { rank: 'V00000' } } },
    { op: 'set', object: taken.id, props: { 'assignees/mira': { rank: 'V00000' } } },
  ]);
});

it('OBJ-09 AK3, AK4: with 30 objects of all kinds selected should take those that can have a person, in one step', () => {
  const kinds = ['note', 'card', 'shape', 'connector', 'frame', 'text'] as const;
  const all = Array.from({ length: 5 }, () => kinds.map((kind) => boardObject(kind))).flat();
  open(all);

  actions.act('assign_me');

  expect(perform).toHaveBeenCalledOnce();
  const assignable = all.filter(({ kind }) => ['note', 'card', 'shape'].includes(kind));
  expect(performed()).toEqual(
    assignable.map(({ id }) => ({
      op: 'set',
      object: id,
      props: { 'assignees/mira': { rank: 'V00000' } },
    })),
  );
});

it('OBJ-09 AK4: with the key used on a note of several people should only give back the own part', () => {
  const tom = crypto.randomUUID();
  const shared = note({ assignee: 'mira', ...inCharge(tom) });
  open([shared]);

  actions.act('assign_me');

  expect(performed()).toEqual([{ op: 'set', object: shared.id, props: { assignee: null } }]);
});

it('OBJ-09 AK4: with the key used again on own notes should give them back', () => {
  const mine = note({ assignee: 'mira' });
  open([mine]);

  actions.act('assign_me');

  expect(performed()).toEqual([{ op: 'set', object: mine.id, props: { assignee: null } }]);
});

it('OBJ-15 AK1: with a board that keeps it should show who has created and changed the one selected object', () => {
  now.keepsInfo = true;
  const only = note();
  open([only]);

  actions.act('info');

  expect(showInfo).toHaveBeenCalledExactlyOnceWith(only.id);
});

it.each([
  ['a board that keeps nothing', () => [note()], {}],
  ['several objects', () => [note(), note()], { keeps: true }],
  ['a note only this person sees', () => [note()], { keeps: true, hidden: true }],
])(
  'OBJ-15 AK1, WRK-04 AK2: with %s should not offer it',
  (_, objectsOf, { keeps = false, hidden = false }: { keeps?: boolean; hidden?: boolean }) => {
    now.keepsInfo = keeps;
    now.isHidden = hidden;

    open(objectsOf());

    expect(actions.offered.value.has('info')).toBe(false);
  },
);

it('WRK-14 AK2: with the contents to be cleared should ask first', () => {
  const [one, other] = [note({}, 'Bread'), note()];
  open([one, other]);

  actions.act('clear_contents');

  expect(askToClear).toHaveBeenCalledWith([one.id, other.id]);
  expect(performed()).toEqual([]);
});
