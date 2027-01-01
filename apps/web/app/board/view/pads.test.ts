import { beforeEach, expect, it, vi } from 'vitest';
import { computed } from 'vue';
import type { CommandContext } from '~/commands/command';
import type { FinalReason } from '~/connection/live-connection';
import type { ObjectAction } from '~/selection/object-action';
import { boardDetailsOf } from '~/session/test-support';
import { useBoardCommands } from './pads';

type Surroundings = Parameters<typeof useBoardCommands>[0];

beforeEach(() => {
  vi.stubGlobal('computed', computed);
  return () => {
    vi.unstubAllGlobals();
  };
});

const off = { value: false };
const offered: CommandContext['offered'] = new Set<ObjectAction>(['copy']);
const idle: CommandContext['idle'] = new Set<ObjectAction>(['reverse']);

function contextWith(changes: Partial<Surroundings> = {}): CommandContext {
  return useBoardCommands({
    props: { board: boardDetailsOf(), incognito: null, mayComment: false, mayStartRound: false },
    state: { sessionState: { value: null } },
    phase: { mayEdit: off },
    objects: { selected: { value: [] } },
    movable: { movable: { value: [] } },
    arranging: { right: { value: 'view' }, arranging: { canArrange: off } },
    connecting: { connecting: { canConnect: off, canFollow: off } },
    tellers: { otherPointers: { areShown: off } },
    actions: { objectActions: { offered: { value: offered }, idle: { value: idle } } },
    ...changes,
  }).commandContext.value;
}

const quiet: CommandContext = {
  ...{ mayEdit: false, mayComment: false, mayExport: true, canPoint: true },
  ...{ hasSelection: false, hasMovable: false, canConnect: false, canFollow: false },
  ...{ canArrange: false, canStartRound: false, showsPointers: false, offered, idle },
};
const on = { value: true };
const endedBy = (reason: FinalReason): Partial<Surroundings> => ({
  state: { sessionState: { value: { connection: { type: 'ended', reason } } } },
});

it('with somebody who only looks should offer what needs no right', () => {
  expect(contextWith()).toEqual(quiet);
});

it.each<[string, Partial<Surroundings>, Partial<CommandContext>]>([
  ['the right to edit', { phase: { mayEdit: on } }, { mayEdit: true }],
  ['the access taken away', endedBy('no_access'), { mayExport: false }],
  ['the person signed out', endedBy('signed_out'), { mayExport: false }],
  ['a new version waiting', endedBy('protocol_unsupported'), {}],
  ['a selection', { objects: { selected: { value: ['note'] } } }, { hasSelection: true }],
  ['something to move', { movable: { movable: { value: ['note'] } } }, { hasMovable: true }],
  [
    'two objects to connect',
    { connecting: { connecting: { canConnect: on, canFollow: off } } },
    { canConnect: true },
  ],
  [
    'a connector to follow',
    { connecting: { connecting: { canConnect: off, canFollow: on } } },
    { canFollow: true },
  ],
  [
    'several objects to arrange',
    { arranging: { right: { value: 'view' }, arranging: { canArrange: on } } },
    { canArrange: true },
  ],
  [
    'the pointers of others shown',
    { tellers: { otherPointers: { areShown: on } } },
    { showsPointers: true },
  ],
  [
    'a visit of the administration',
    {
      props: {
        ...{ board: boardDetailsOf({ isVisit: true }), incognito: null },
        ...{ mayComment: true, mayStartRound: true },
      },
    },
    { mayExport: false, mayComment: true, canStartRound: true },
  ],
])('with %s should tell the commands', (_case, changes, expected) => {
  expect(contextWith(changes)).toEqual({ ...quiet, ...expected });
});
