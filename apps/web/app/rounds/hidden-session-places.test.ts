import { plainText, type Id } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { pass, type TestTab } from '../connection/test-support';
import {
  begin,
  createNote,
  openMira,
  richText,
  rounds,
  server,
  startServers,
  textOf,
  write,
} from './test-support/hidden-session';

beforeEach(startServers);

/** Another device of the person saves the next version. */
function writeElsewhere(note: Id, text: string): void {
  const known = rounds.saved.get(note);
  if (known === undefined) throw new Error('The first text was not saved');
  rounds.saved.set(note, { ...known, version: known.version + 1, content: richText(text) });
}

function savedTexts(): string[] {
  const contents = [...rounds.saved.values()].map(({ content }) => content);
  return contents.map((content) => (content === null ? 'deleted' : plainText(content))).toSorted();
}

async function connectAgain({ session }: TestTab): Promise<void> {
  server.isReachable = true;
  session.reconnect();
  await pass(500);
  await vi.dynamicImportSettled();
  await pass();
}

async function withNote(): Promise<{ tab: TestTab; note: Id }> {
  const tab = await openMira();
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'start');
  await pass();
  return { tab, note };
}

it('WRK-04 AK7: with more versions made offline than elsewhere should keep both texts', async () => {
  const { tab, note } = await withNote();
  server.disconnect();
  for (const text of ['off', 'offline', 'offline text']) write(tab.session, note, text);
  writeElsewhere(note, 'written elsewhere');

  await connectAgain(tab);

  expect(savedTexts()).toEqual(['offline text', 'written elsewhere']);
  expect(textOf(tab.session, note)).toBe('written elsewhere');
  expect(tab.session.state.status).toBe('saved');
});

it('WRK-04 AK7: with the page loaded again before the version is sent should keep both texts', async () => {
  const { tab, note } = await withNote();
  server.disconnect();
  write(tab.session, note, 'offline');
  await pass();
  tab.session.stop();
  writeElsewhere(note, 'written elsewhere');
  server.isReachable = true;

  await connectAgain(await openMira(tab));

  expect(savedTexts()).toEqual(['offline', 'written elsewhere']);
});

it('WRK-04 AK7: with a deletion made offline and another text saved elsewhere should keep that text', async () => {
  const { tab, note } = await withNote();
  server.disconnect();
  write(tab.session, note, 'offline');
  tab.session.perform({ operations: [{ op: 'delete', object: note }] });
  writeElsewhere(note, 'written elsewhere');

  await connectAgain(tab);

  expect(savedTexts()).toEqual(['written elsewhere']);
  expect(textOf(tab.session, note)).toBe('written elsewhere');
});

it.each([
  ['shown', ['start', 'offline']],
  ['withheld', undefined],
  ['anonymous', undefined],
] as const)(
  'WRK-05 AK2: with names %s should keep earlier texts in the browser only if they are needed',
  async (names, texts) => {
    const tab = await openMira();
    begin({ names });
    const note = createNote(tab.session);
    write(tab.session, note, 'start');
    await pass();
    server.disconnect();

    write(tab.session, note, 'offline');
    await pass();

    const sent = tab.hiddenNotes.notes.get(note)?.sent;
    expect(sent?.map(({ content }) => content)).toEqual(texts?.map(richText));
  },
);

it.each([
  ['the same page', false],
  ['the page loaded again', true],
])(
  'WRK-04 AK7: with an answer lost and %s writing on should go on in the same note',
  async (_case, isLoadedAgain) => {
    const { tab, note } = await withNote();
    rounds.losesAnswers = true;
    write(tab.session, note, 'without an answer');
    await pass();
    server.disconnect();
    rounds.losesAnswers = false;
    if (isLoadedAgain) {
      tab.session.stop();
      server.isReachable = true;
    }
    const next = isLoadedAgain ? await openMira(tab) : tab;
    write(next.session, note, 'the rest');

    await connectAgain(next);

    expect(savedTexts()).toEqual(['the rest']);
    expect(next.session.state.status).toBe('saved');
  },
);

it('WRK-04 AK7: with an answer lost and the text replaced elsewhere should not bring it back', async () => {
  const { tab, note } = await withNote();
  rounds.losesAnswers = true;
  write(tab.session, note, 'replaced later');
  await pass();
  server.disconnect();
  rounds.losesAnswers = false;
  writeElsewhere(note, 'written elsewhere');

  await connectAgain(tab);

  expect(savedTexts()).toEqual(['written elsewhere']);
  expect(textOf(tab.session, note)).toBe('written elsewhere');
});
