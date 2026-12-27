import { randomUUID } from 'node:crypto';
import { boardEventPageSchema } from '@zukumi/model';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { isOpenToLinkGuests } from '../src/identity/link-guest-routes.ts';
import { boardRequests, isBoardRoute, type BoardRequest } from '../test/support/board-requests.ts';
import { newNote } from '../test/support/changes.ts';
import { isAllowed, type withRights } from '../test/support/club.ts';
import { accountOf } from '../test/support/server.ts';
import { afterReveal, channels, routesToThings, type Channel, type Exercise } from './channels.ts';
import { Scene, writingPerson, type HiddenRound } from './support/scene.ts';
import { everythingStored } from './support/storage.ts';
import { numbersOf, shapesOf } from './support/shapes.ts';
import { tracesOf, type Heard } from './support/traces.ts';

const secret = 'Quorvex blimsaat trundelpfiff';
const place = { x: 100, y: 100 };
const elsewhere = { x: 500, y: 300 };
const kindsOfRounds: readonly HiddenRound[] = [
  { names: 'shown', others: 'sheets', where: 'board' },
  { names: 'shown', others: 'count', where: 'view' },
  { names: 'withheld', others: 'sheets', where: 'view' },
  { names: 'withheld', others: 'count', where: 'board' },
  { names: 'anonymous', others: 'count', where: 'board' },
  { names: 'anonymous', others: 'count', where: 'view' },
];
/** Where people are listed on purpose, without any relation to a note. */
const listsOfPeople = [
  'welcome',
  'presence',
  'bus people',
  'bus presence',
  'bus hsetex',
  'GET /api/accounts',
  'GET /api/boards',
  'GET /api/boards/:board/access',
  'GET /api/boards/:board/people',
  'GET /api/search',
  'GET /api/boards/:board/comments/people',
  'GET /api/organization/accounts',
  // The reader has asked about the person.
  'GET /api/organization/accounts/:account/data',
  'GET /api/organization/audit',
];
const bundledMs = 200;
/** News about reactions come once a second. */
const slowestBundleMs = 1_200;
const everyChannel = Object.entries({ ...channels.routes, ...channels.messages });

/** Who may see the board has been decided before the round. Nothing else there may name the writer. */
function withoutAccess(each: Heard): Heard {
  const start = each.text.indexOf('{"items"');
  if (!each.channel.endsWith('GET /api/boards/:board/events') || start === -1) return each;
  const { items } = boardEventPageSchema.parse(JSON.parse(each.text.slice(start)));
  const others = items.filter(({ happening }) => happening.kind !== 'access_changed');
  return { ...each, text: JSON.stringify(others) };
}

function isAtTheEnd(channel: Channel): channel is Extract<Channel, { atTheEnd: unknown }> {
  return 'atTheEnd' in channel;
}

const revealing = 'POST /api/boards/:board/rounds/:round/reveal';

/** Never get more than a refusal here, and why that is enough. */
const onlyRefused: Readonly<Record<string, string>> = {
  'PATCH /api/boards/:board/access': 'Only for the board of a team, and answers without content.',
  'POST /api/boards/:board/reason':
    'Only once on the board of a team, where the scene does it before anybody reads along.',
};

/** Ways without a success or a message so far. A refusal would keep its secrets anyway. */
function silentWays(scene: Scene): string[] {
  const answered = new Set(
    scene.heard
      .filter(({ text }) => /^(2\d\d |\{)/.test(text))
      .map(({ channel }) => channel.slice(channel.indexOf(': ') + 2)),
  );
  return everyChannel.flatMap(([name, channel]) =>
    'harmless' in channel || answered.has(name) || name in onlyRefused ? [] : [name],
  );
}

const standings: Readonly<Record<string, (typeof withRights)[number]>> = {
  ...{ mira: 'full', jonas: 'edit', lotte: 'guest', emil: 'view', guest: 'guest' },
};

/** Name people, so they rest for everybody until the round is off. */
const restingReads: readonly string[] = [
  'GET /api/boards/:board/reactions/:object',
  'GET /api/boards/:board/objects/:object/info',
];

/** Whoever may read what of the board while a round is on, by the table of the requirement. */
function readersOf(route: string): string[] {
  if (restingReads.includes(route)) return [];
  const requests = isBoardRoute(route)
    ? new Array<BoardRequest>().concat(boardRequests[route] ?? [])
    : [];
  return Object.entries(standings).flatMap(([name, standing]) =>
    requests.some((request) => isAllowed(standing, request)) &&
    (name !== 'guest' || isOpenToLinkGuests('GET', route.slice('GET '.length)))
      ? [name]
      : [],
  );
}

const readsOfBoard = everyChannel.flatMap(([name, channel]) =>
  name.startsWith('GET ') && isBoardRoute(name) && typeof channel === 'function' ? [name] : [],
);

/** Everybody uses the ways the server offers, on one instance after the other. */
async function readEverything(
  scene: Scene,
  ways: readonly string[] = everyChannel.map(([name]) => name),
): Promise<void> {
  scene.changeInstances();
  for (const [name, exercise] of everyChannel) {
    if (typeof exercise !== 'function' || !ways.includes(name)) continue;
    await Promise.all(
      scene.observers.map(async (observer) => {
        await exercise(observer, scene);
        observer.closeOthers();
      }),
    );
  }
  await untilBundlesAreSent();
}

/** Their answers depend on what else is asked for at the same time. */
const askedAlone = [
  'GET /health/metrics',
  'GET /api/me/data',
  'GET /api/organization/accounts/:account/data',
  'GET /api/organization/audit',
];

function exercisesWhere(isMeant: (name: string) => boolean): ReadonlySet<Exercise> {
  return new Set(
    everyChannel.flatMap(([name, channel]) =>
      typeof channel === 'function' && isMeant(name) ? [channel] : [],
    ),
  );
}

const isPlainRead = (name: string): boolean =>
  name.startsWith('GET ') && !askedAlone.includes(name);
const plainReads = exercisesWhere(isPlainRead);
const everythingElse = exercisesWhere((name) => !isPlainRead(name));

/** One person after the other, so that the same happens every time. Only plain reads run together. */
async function readInTurns(scene: Scene): Promise<void> {
  scene.changeInstances();
  for (const observer of scene.observers) {
    // The metrics count connections, and the server notices their end a little later.
    await untilBundlesAreSent();
    for (const exercise of everythingElse) {
      await exercise(observer, scene);
      await scene.holdNextRound();
    }
    await Promise.all([...plainReads].map((exercise) => exercise(observer, scene)));
    observer.closeOthers();
  }
}

/** Whatever nobody has asked for comes in bundles. */
async function untilBundlesAreSent(milliseconds = bundledMs): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** What everybody gets because of one step, and if they come or change something right after it. */
async function hearOneStep(scene: Scene, step: () => Promise<void>): Promise<readonly Heard[]> {
  const { entries, hidden_results: hiddenResults } = channels.messages;
  await scene.untilWorkshopIsKnown();
  await untilBundlesAreSent(slowestBundleMs);
  const from = Date.now();
  await step();
  for (const observer of scene.observers) {
    for (const exercise of [entries, hiddenResults]) {
      if (typeof exercise === 'function') await exercise(observer, scene);
    }
  }
  await untilBundlesAreSent();
  for (const observer of scene.observers) observer.closeOthers();
  return scene.heardSince(from);
}

/** Signing out comes last, because nobody could ask for anything afterwards. */
async function endEverything(scene: Scene): Promise<void> {
  const endings = everyChannel.filter(([, channel]) => isAtTheEnd(channel));
  const signingOut = ([name]: [string, Channel]): number => Number(name.includes('/auth/'));
  for (const [, ending] of endings.toSorted((a, b) => signingOut(a) - signingOut(b))) {
    if (!isAtTheEnd(ending)) continue;
    await Promise.all(scene.observers.map((observer) => ending.atTheEnd(observer, scene)));
  }
}

/** Writes, changes, moves, deletes and writes again. */
async function writeHidden(
  scene: Scene,
  round: HiddenRound,
  text: string,
  watch: (step: () => Promise<void>) => Promise<void>,
): Promise<void> {
  const writer = await scene.startRound(round);
  const note = writer.newNote(place);
  for (const step of [
    () => note.write(text),
    () => note.write(`${text}\n${text}`),
    () => note.move(elsewhere),
    () => note.delete(),
    () => writer.newNote(place).write(text),
  ]) {
    await watch(step);
  }
}

describe.each(kindsOfRounds)('with names $names and $others on the $where', (round) => {
  let scene: Scene;
  let duringRound: readonly Heard[];
  let shownAt: number;

  beforeAll(async () => {
    scene = await Scene.create();
    await writeHidden(scene, round, secret, async (step) => {
      await step();
      await readEverything(scene);
    });
    duringRound = scene.heard;
    shownAt = await scene.reveal(scene.observers.find(({ name }) => name === 'mira'));
    await readEverything(scene);
    // While a round is on, nobody can bring back a version.
    await scene.endOtherRound();
    for (const exercise of afterReveal) {
      await Promise.all(scene.observers.map((observer) => exercise(observer, scene)));
    }
    // Comments, reactions and more rest until now.
    await readEverything(scene, silentWays(scene));
    await endEverything(scene);
  }, 240_000);

  afterAll(async () => {
    await scene.close();
  });

  it('WRK-04 AK2: should let nobody read a hidden note on any way before the reveal', () => {
    expect(tracesOf(secret, duringRound)).toEqual([]);
  });

  it('WRK-06 AK3: should send a revealed note before its time only with that time', () => {
    const early = scene.heard.filter(({ at, text }) => at < shownAt && !text.includes('"shownAt"'));

    expect(tracesOf(secret, early)).toEqual([]);
  });

  it('WRK-06 AK3: should answer whoever reveals the round without the note and its writer', () => {
    const answers = scene.heard.filter(({ channel }) => channel === `mira: ${revealing}`);

    expect(answers.map(({ text }) => text.slice(0, 3))).toContain('200');
    expect(tracesOf(secret, answers)).toEqual([]);
    expect(answers.filter(({ text }) => text.includes(accountOf(writingPerson)))).toEqual([]);
  });

  it('WRK-06 AK1: should let everybody read the note after the reveal', () => {
    const readers = tracesOf(secret, scene.heard).filter((trace) => trace.includes('/document'));

    expect(readers).toHaveLength(scene.observers.length);
  });

  it('WRK-04 AK2: should tell nobody during the round who has written a note', () => {
    const heard = duringRound
      .filter(({ channel }) => !listsOfPeople.some((list) => channel.endsWith(list)))
      .map(withoutAccess);

    const traces = heard.filter(
      ({ text }) => text.includes('Aylin Torun') || text.includes(accountOf(writingPerson)),
    );
    expect([...new Set(traces.map(({ channel }) => channel))]).toEqual([]);
  });

  // Whoever removes something first leaves nothing for the others to find.
  it('WRK-04 AK2: should have asked about things that are really there', () => {
    const missing = routesToThings.filter((route) =>
      duringRound
        .filter(({ channel }) => channel.endsWith(`: ${route}`))
        .every(({ text }) => text.startsWith('404')),
    );

    expect(routesToThings.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it.each(readsOfBoard)(
    'WRK-04 AK2: should have answered whoever may use %s while the round was on, and nobody else',
    (route) => {
      const answered = scene.observers.filter((observer) =>
        duringRound.some(
          ({ channel, text }) => channel === `${observer.name}: ${route}` && text.startsWith('200'),
        ),
      );

      expect(answered.map(({ name }) => name)).toEqual(readersOf(route));
    },
  );

  it('WRK-04 AK2: should have got a real answer on every way', () => {
    expect(silentWays(scene)).toEqual([]);
  });

  // Only this status comes with contents.
  it.each([
    'GET /api/boards/:board/versions',
    'GET /api/boards/:board/versions/:version',
    'POST /api/boards/:board/versions/:version/restore',
  ])('WRK-04 AK2: should really have answered %s', (route) => {
    const answers = scene.heard.filter(({ channel }) => channel.endsWith(`: ${route}`));

    expect(answers.map(({ text }) => text.slice(0, 3))).toContain('200');
  });
});

it.each(kindsOfRounds.filter(({ names }) => names === 'withheld'))(
  'NOT-07 AK4: with withheld names and $others should store no author after the reveal',
  async (round) => {
    const scene = await Scene.create([]);
    const writer = await scene.startRound(round);
    await writer.newNote(place).write(secret);

    await scene.reveal();

    const rows = await everythingStored(scene.database);
    await scene.close();
    const withNote = rows.filter(({ text }) => text.includes(secret));
    const left = rows.filter(({ table }) => table === 'hidden_note' || table === 'round_done');
    expect(withNote.length).toBeGreaterThan(0);
    expect(withNote.filter(({ text }) => text.includes(accountOf(writingPerson)))).toEqual([]);
    expect(left).toEqual([]);
  },
);

it.each(['withheld', 'anonymous'] as const)(
  'WRK-05 AK3: with names %s should tell nobody who selects a note right after the reveal',
  async (names) => {
    const scene = await Scene.create(['lotte']);
    const writer = await scene.startRound({ names, others: 'count', where: 'board' });
    await writer.newNote(place).write(secret);
    await scene.reveal();
    const note = await scene.revealedNote();

    writer.select(note);

    // Whoever comes later is announced after the selection would have been.
    for (const observer of scene.observers) {
      const heardBefore = observer.heard.length;
      await observer.connect(await scene.stand());
      await observer.hears('presence', heardBefore);
    }
    const { heard } = scene;
    await scene.close();
    const aboutPeople = heard.filter(({ channel }) => /(presence|people|welcome)$/.test(channel));
    expect(aboutPeople.length).toBeGreaterThan(0);
    expect(aboutPeople.filter(({ text }) => text.includes(note))).toEqual([]);
  },
);

/** Reading routes of teams and projects. */
const aboutTeams = everyChannel.flatMap(([name]) =>
  /^GET \/api\/(teams|projects)/.test(name) ? [name] : [],
);

describe('with a round on the board of a team', () => {
  let scene: Scene;

  beforeAll(async () => {
    scene = await Scene.create(['mira', 'emil'], 'team');
    await writeHidden(
      scene,
      { names: 'shown', others: 'sheets', where: 'board' },
      secret,
      async (step) => {
        await step();
        await readEverything(scene);
      },
    );
  }, 240_000);

  afterAll(async () => {
    await scene.close();
  });

  const answersFrom = (channel: string): Heard[] =>
    scene.heard.filter((each) => each.channel.endsWith(`: ${channel}`));

  it('WRK-04 AK2, ZUG-10 AK5: should let the administration with a reason read no hidden note', () => {
    const boards = answersFrom('GET /api/boards/:board/document');

    const seen = boards.filter(({ channel, text }) => {
      return channel.startsWith('mira') && text.startsWith('200');
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(tracesOf(secret, scene.heard)).toEqual([]);
  });

  it.each(aboutTeams)('WRK-04 AK2: should really have read %s', (route) => {
    const statuses = answersFrom(route).map(({ text }) => text.slice(0, 3));

    expect(statuses).toContain('200');
  });
});

/** Its characters, words and paragraphs are more than there are people and notes in a scene. */
const longText = Array<string>(36).fill('A word and another '.repeat(6).trim()).join('\n');

/** Two at a time, so that a case also ends in time on a busy machine. */
const askingPairs = [
  // The owner, who also moderates and administers, and an administrator.
  { who: 'the administration', readers: ['mira', 'jonas'] },
  { who: 'a guest and a visitor', readers: ['guest', 'emil'] },
] as const;
const comparisons = kindsOfRounds.flatMap((round) =>
  askingPairs.map((pair) => ({ ...round, ...pair })),
);

describe('with two texts of different length', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(comparisons)(
    'WRK-04 AK2, AK3: with names $names and $others on the $where should tell $who the same about both',
    async ({ readers, ...round }) => {
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [short, long] = await Promise.all(
        ['short', longText].map(async (text, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every text needs a scene');
          const sent: Heard[] = [];
          await writeHidden(scene, round, text, async (step) => {
            sent.push(...(await hearOneStep(scene, step)));
            await readInTurns(scene);
          });
          await scene.untilNotesAreCounted(1);
          return [...shapesOf(scene.heard), ...numbersOf(sent)];
        }),
      );

      expect(long).toEqual(short);
    },
  );
});

describe('with one hidden note and with twelve of the same person', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(askingPairs)(
    'WRK-04 AK4, WRK-05 AK3: with only their number shown should tell $who nothing else about them',
    async ({ readers }) => {
      const round = { names: 'anonymous', others: 'count', where: 'board' } as const;
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [one, twelve] = await Promise.all(
        [1, 12].map(async (count, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every number needs a scene');
          const writer = await scene.startRound(round);
          for (let written = 0; written < count; written += 1) {
            await writer.newNote({ x: written * 300, y: 0 }).write(secret);
          }
          await scene.untilNotesAreCounted(count);
          await readInTurns(scene);
          await readInTurns(scene);
          return shapesOf(scene.heard);
        }),
      );

      expect(twelve).toEqual(one);
    },
  );
});

/** Two places far from each other, where people could be busy. */
const workplaces = [
  { x: 11, y: 12 },
  { x: 4_321, y: -765 },
] as const;

describe('with people busy at different places until the mode is turned off', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(
    (['shown', 'anonymous'] as const).flatMap((names) =>
      askingPairs.map((pair) => ({ ...pair, names })),
    ),
  )(
    'WRK-04 AK5, AK12: with names $names should tell $who the same about them, also after the reveal',
    async ({ names, readers }) => {
      const round = { names, others: 'count', where: 'board' } as const;
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [here, there] = await Promise.all(
        workplaces.map(async (at, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every place needs a scene');
          const writer = await scene.startRound(round);
          await writer.newNote(place).write(secret);
          writer.act(at, scene.openNote);
          await scene.moveModerator(at);
          await scene.untilNotesAreCounted(1);
          await readInTurns(scene);
          await scene.reveal();
          const own = await scene.revealedNote();
          writer.act(at, index === 0 ? own : scene.openNote);
          await scene.moveModerator(at);
          await readInTurns(scene);
          return shapesOf(scene.heard);
        }),
      );

      expect(there).toEqual(here);
    },
  );
});

describe('with somebody using the laser pointer until the mode is turned off, or only the usual one', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(askingPairs)(
    'ZUS-12 AK4: should tell $who the same about both, also after the reveal',
    async ({ readers }) => {
      const round = { names: 'shown', others: 'count', where: 'board' } as const;
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [drawing, resting] = await Promise.all(
        [{ laser: true as const }, {}].map(async (more, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every person needs a scene');
          const writer = await scene.startRound(round);
          await writer.newNote(place).write(secret);
          writer.act(elsewhere, scene.openNote, more);
          await scene.untilNotesAreCounted(1);
          await readInTurns(scene);
          await scene.reveal();
          await scene.revealedNote();
          writer.act(elsewhere, scene.openNote, more);
          await readInTurns(scene);
          return shapesOf(scene.heard);
        }),
      );

      expect(drawing).toEqual(resting);
      expect(scenes[0]?.heard.filter(({ text }) => text.includes('laser'))).toEqual([]);
    },
  );
});

describe('with an open note after a round without names, taken from a pad or not', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(askingPairs)(
    'NOT-09 AK4, WRK-04 AK15: should tell $who the same about both',
    async ({ readers }) => {
      const round = { names: 'withheld', others: 'count', where: 'board' } as const;
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [free, taken] = await Promise.all(
        [false, true].map(async (isTaken, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every note needs a scene');
          const writer = await scene.startRound(round);
          await writer.newNote(place).write(secret);
          await scene.untilNotesAreCounted(1);
          await scene.reveal();
          await scene.revealedNote();
          // The revealed note lies on top of everything, so the next layer is its own.
          scene.nextOrder();
          const props = { ...elsewhere, order: scene.nextOrder(), pad: isTaken ? scene.pad : null };
          await writer.change(newNote(randomUUID(), props));
          await readInTurns(scene);
          return shapesOf(scene.heard);
        }),
      );

      expect(taken).toEqual(free);
    },
  );
});
