import type { Rect } from '@zukumi/model';
import type { BoardView, VisitedView } from '@zukumi/model/service';
import { vi, type Mock } from 'vitest';
import { mira, newId, noteProps, openTab, pass, TestServer } from '../../connection/test-support';
import { Desk, type DeskListener } from '../desk';
import { FakeEngine } from '../test-support';

export const laptop = { width: 1280, height: 744 };

export const phone = { width: 390, height: 788 };

export const lastView = { center: { x: 5, y: 6 }, zoom: 2 };

export let server: TestServer;

export function startServer(): () => void {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
}

interface DeskSetting {
  lastView?: VisitedView | null;
  canvas?: typeof laptop;
  linked?: string | null;
  person?: typeof mira;
  /** The engine has drawn the empty canvas before the board arrives. */
  hasDrawn?: boolean;
  boundsOf?: (id: string) => Rect | null;
  prepare?: (engine: FakeEngine, desk: () => Desk) => void;
  open?: typeof openTab;
  /** The bars known before the board arrives. */
  obstacles?: readonly Rect[];
}

const usualSetting = {
  lastView: null,
  canvas: laptop,
  linked: null,
  person: mira,
  hasDrawn: false,
  boundsOf: () => null,
  prepare: () => undefined,
  open: openTab,
  obstacles: [],
} satisfies DeskSetting;

/** Records everything the desk tells the page. */
function listenerOf() {
  return {
    engineChanged: vi.fn<DeskListener['engineChanged']>(),
    sessionChanged: vi.fn<DeskListener['sessionChanged']>(),
    stepped: vi.fn<DeskListener['stepped']>(),
    committed: vi.fn<DeskListener['committed']>(),
    kept: vi.fn<DeskListener['kept']>(),
    changed: vi.fn<DeskListener['changed']>(),
    revertText: vi.fn<DeskListener['revertText']>(),
    write: vi.fn<DeskListener['write']>(),
    stopWriting: vi.fn<DeskListener['stopWriting']>(),
    linkBroken: vi.fn<DeskListener['linkBroken']>(),
    menu: vi.fn<DeskListener['menu']>(),
    offerTarget: vi.fn<DeskListener['offerTarget']>(),
    nothingBeyond: vi.fn<DeskListener['nothingBeyond']>(),
    check: vi.fn<DeskListener['check']>(),
    chooseAssignee: vi.fn<DeskListener['chooseAssignee']>(),
    takeAssignee: vi.fn<DeskListener['takeAssignee']>(),
    give: vi.fn<DeskListener['give']>(),
    pick: vi.fn<DeskListener['pick']>(),
    duplicate: vi.fn<DeskListener['duplicate']>(),
    mayDelete: vi.fn<DeskListener['mayDelete']>(() => true),
    boardChanged: vi.fn<DeskListener['boardChanged']>(),
    rejected: vi.fn<DeskListener['rejected']>(),
    pictureMissing: vi.fn<DeskListener['pictureMissing']>(),
    workshopMessage: vi.fn<DeskListener['workshopMessage']>(),
    talkMessage: vi.fn<DeskListener['talkMessage']>(),
    comment: vi.fn<DeskListener['comment']>(),
    pin: vi.fn<DeskListener['pin']>(),
    hidden: vi.fn<DeskListener['hidden']>(),
    addedOpenly: vi.fn<DeskListener['addedOpenly']>(),
    placed: vi.fn<DeskListener['placed']>(),
    revealed: vi.fn<DeskListener['revealed']>(),
    unnamed: vi.fn<DeskListener['unnamed']>(),
    storageFailed: vi.fn<DeskListener['storageFailed']>(),
    othersChanged: vi.fn<DeskListener['othersChanged']>(),
  };
}

interface OpenedDesk {
  readonly desk: Desk;
  readonly engine: FakeEngine;
  readonly listener: ReturnType<typeof listenerOf>;
  readonly saveView: Mock<(view: BoardView) => void>;
}

export async function openDesk(change: DeskSetting = {}): Promise<OpenedDesk> {
  const setting: Required<DeskSetting> = { ...usualSetting, ...change };
  const { lastView: before, canvas, linked, person, hasDrawn } = setting;
  const { boundsOf, prepare, open, obstacles } = setting;
  let engine: FakeEngine | undefined;
  const saveView = vi.fn<(view: BoardView) => void>();
  const listener = listenerOf();
  const desk: Desk = new Desk({
    createEngine: (handlers) => {
      engine = new FakeEngine(handlers);
      engine.bounds.mockImplementation(boundsOf);
      prepare(engine, () => desk);
      return engine;
    },
    openSession: async (events) => {
      if (hasDrawn) engine?.show({});
      return (await open(server, { person, events })).session;
    },
    nameOf: ({ name }) => `${name}, as shown`,
    linked,
    lastView: before,
    canvasSize: () => canvas,
    saveView,
    listener,
  });
  desk.setObstacles(obstacles);
  await desk.open();
  await pass();
  if (engine === undefined) throw new Error('No engine was created');
  return { desk, engine, listener, saveView };
}

export function create(engine: FakeEngine, x = 0): string {
  const object = newId();
  const props = noteProps({ x });
  engine.intend({
    type: 'commit',
    operations: [{ op: 'create', object, kind: 'note', props }],
    select: [object],
  });
  return object;
}
