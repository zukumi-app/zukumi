import type { Id } from '@zukumi/model';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { accountOf } from '../test/support/server.ts';
import { routesToThings, type Exercise } from './channels.ts';
import {
  secret,
  place,
  kindsOfRounds,
  listsOfPeople,
  everyChannel,
  withoutAccess,
  revealing,
  silentWays,
  readersOf,
  readsOfBoard,
  readEverything,
  readInTurns,
  hearOneStep,
  endEverything,
  writeHidden,
  askingPairs,
} from './support/hidden-rounds.ts';
import { writersPicture } from './support/scene-setup.ts';
import { Scene, writingPerson, type HiddenRound } from './support/scene.ts';
import { everythingStored } from './support/storage.ts';
import { numbersOf, shapesOf } from './support/shapes.ts';
import { tracesOf, type Heard } from './support/traces.ts';
import { afterReveal, foreignChanges } from './support/exercises.ts';

/** Only status 200 comes with contents. */
const waysToVersions = [
  'GET /api/boards/:board/versions',
  'GET /api/boards/:board/versions/:version',
  'POST /api/boards/:board/versions/:version/restore',
];

function everybody(scene: Scene, exercise: Exercise): Promise<unknown> {
  return Promise.all(scene.observers.map((observer) => exercise(observer, scene)));
}

interface PlayedRound {
  /** Hidden by the person who writes. */
  readonly notes: readonly Id[];
  readonly duringRound: readonly Heard[];
  readonly shownAt: number;
}

/** From the first hidden note until everybody has signed out. */
async function playRound(scene: Scene, round: HiddenRound): Promise<PlayedRound> {
  const notes = await writeHidden(scene, round, secret, async (step) => {
    await step();
    await readEverything(scene);
  });
  const duringRound = scene.heard;
  const shownAt = await scene.reveal(scene.observers.find(({ name }) => name === 'mira'));
  await readEverything(scene);
  // While a round is on, nobody can bring back a version.
  await scene.endOtherRound();
  await scene.untilIncognitoEnds();
  for (const exercise of afterReveal) await everybody(scene, exercise);
  // Comments, reactions and more rest until now.
  await readEverything(scene, silentWays(scene));
  await endEverything(scene);
  return { notes, duringRound, shownAt };
}

const entriesSchema = z.looseObject({
  type: z.literal('entries'),
  entries: z.array(z.looseObject({ shownAt: z.string().optional() })),
});

/** The message without the entries that say they are shown at exactly this time. */
function withoutEntriesFor(shownAt: number, heard: Heard): Heard {
  if (!/(^|: )entries$/.test(heard.channel)) return heard;
  const message = entriesSchema.parse(JSON.parse(heard.text));
  const entries = message.entries.filter((entry) => Date.parse(entry.shownAt ?? '') !== shownAt);
  return { ...heard, text: JSON.stringify({ ...message, entries }) };
}

const signsOfTheWriter = ['Aylin Torun', accountOf(writingPerson), writersPicture];

function namingTheWriter(duringRound: readonly Heard[]): readonly Heard[] {
  return duringRound
    .filter(({ channel }) => !listsOfPeople.some((list) => channel.endsWith(list)))
    .map(withoutAccess)
    .filter(({ text }) => signsOfTheWriter.some((sign) => text.includes(sign)));
}

const hasFoundNothing = (heard: readonly Heard[], route: string): boolean =>
  heard
    .filter(({ channel }) => channel.endsWith(`: ${route}`))
    .every(({ text }) => text.startsWith('404'));

const wasAnswered = (heard: readonly Heard[], name: string, route: string): boolean =>
  heard.some(({ channel, text }) => channel === `${name}: ${route}` && text.startsWith('200'));

interface HeardRound {
  readonly scene: Scene;
  readonly played: PlayedRound;
}

const hiddenResultsSchema = z.object({
  results: z.array(z.object({ id: z.string(), version: z.number(), status: z.string() })),
});

/** What the server has answered somebody about the notes, each answer once. */
function answersAbout({ notes, duringRound }: PlayedRound, name: string): string[] {
  const results = duringRound
    .filter(({ channel }) => channel === `${name}: hidden_results`)
    .flatMap(({ text }) => hiddenResultsSchema.parse(JSON.parse(text)).results)
    .filter(({ id }) => notes.includes(id));
  return [
    ...new Set(results.map(({ id, version, status }) => [id, version, status].join(' '))),
  ].toSorted();
}

/** Otherwise the silence of the others would prove nothing. */
function checkAnswers(heard: () => HeardRound): void {
  // Whoever removes something first leaves nothing for the others to find.
  it('WRK-04 AK2: should have asked about things that are really there', () => {
    const { played } = heard();
    const missing = routesToThings.filter((route) => hasFoundNothing(played.duringRound, route));

    expect(routesToThings.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it.each(readsOfBoard)(
    'WRK-04 AK2: should have answered whoever may use %s while the round was on, and nobody else',
    (route) => {
      const { scene, played } = heard();
      const answered = scene.observers.filter(({ name }) =>
        wasAnswered(played.duringRound, name, route),
      );

      expect(answered.map(({ name }) => name)).toEqual(readersOf(route));
    },
  );

  it('WRK-04 AK2: should have got a real answer on every way', () => {
    expect(silentWays(heard().scene)).toEqual([]);
  });

  // Both may write on the board, so only the owner of the note is a reason to refuse.
  it.each(['mira', 'jonas'])(
    'WRK-04 AK2, AK6: should have refused every change %s has tried with the hidden notes',
    (name) => {
      const { played } = heard();
      const refusals = played.notes.flatMap((id) =>
        foreignChanges.map(({ version }) => `${id} ${String(version)} forbidden`),
      );

      expect(answersAbout(played, name)).toEqual(refusals.toSorted());
    },
  );

  it.each(waysToVersions)('WRK-04 AK2: should really have answered %s', (route) => {
    const answers = heard().scene.heard.filter(({ channel }) => channel.endsWith(`: ${route}`));

    expect(answers.map(({ text }) => text.slice(0, 3))).toContain('200');
  });
}

describe.each(kindsOfRounds)('with names $names and $others on the $where', (round) => {
  let scene: Scene;
  let played: PlayedRound;

  beforeAll(async () => {
    scene = await Scene.create();
    played = await playRound(scene, round);
  }, 240_000);

  afterAll(async () => {
    await scene.close();
  });

  it('WRK-04 AK2: should let nobody read a hidden note on any way before the reveal', () => {
    expect(tracesOf(secret, played.duringRound)).toEqual([]);
  });

  it('WRK-06 AK3: should send a revealed note before its time only with that time', () => {
    const early = scene.heard
      .filter(({ at }) => at < played.shownAt)
      .map((each) => withoutEntriesFor(played.shownAt, each));

    expect(tracesOf(secret, early)).toEqual([]);
  });

  it('WRK-06 AK3: should send the revealed note with the time of the round to everybody', () => {
    const timed = scene.observers.filter(({ heard }) =>
      heard.some(
        (each) =>
          tracesOf(secret, [each]).length > 0 &&
          tracesOf(secret, [withoutEntriesFor(played.shownAt, each)]).length === 0,
      ),
    );

    expect(timed.map(({ name }) => name)).toEqual(scene.observers.map(({ name }) => name));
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

  // Otherwise the silence about the picture elsewhere would prove nothing.
  it('WRK-04 AK2: should show the picture of the writer where people are listed', () => {
    const shown = played.duringRound.filter(({ text }) => text.includes(writersPicture));

    expect(shown.map(({ channel }) => channel)).toContain('mira: GET /api/accounts');
  });

  it('WRK-04 AK2: should tell nobody during the round who has written a note', () => {
    expect([...new Set(namingTheWriter(played.duringRound).map(({ channel }) => channel))]).toEqual(
      [],
    );
  });

  checkAnswers(() => ({ scene, played }));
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
