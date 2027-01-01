import { expect, type BrowserContext, type Page } from '@playwright/test';
import { clickObject, networkOf, objectOn, showBoard, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  announced,
  begin,
  dialog,
  longWait,
  messagesTo,
  nameOnCanvas,
  openStart,
  reveal,
  secret,
  start,
  strip,
  untilEnded,
  writeHidden,
} from '../support/rounds.ts';

const note = new RegExp(secret);

interface Late {
  readonly first: Page;
  readonly second: Page;
  /** Everything the first person has received. */
  readonly messages: readonly string[];
  readonly restore: () => void;
}

/** The second person writes a note without a connection while everybody reads what was anonymous. */
async function writeWhileReading(
  leading: BrowserContext,
  writing: BrowserContext,
  board: string,
): Promise<Late> {
  const first = await leading.newPage();
  const messages = messagesTo(first);
  await showBoard(first, board);
  await writeNotes(first, 'Open');
  const second = await writing.newPage();
  const network = await networkOf(second);
  await showBoard(second, board);
  await openStart(first);
  await dialog(first).getByRole('radio', { name: 'Never store names' }).click();
  await start(first);
  await expect(strip(second)).toContainText('Incognito');
  await reveal(first);
  await expect(announced(second, 'All notes are visible now.')).toHaveCount(1, longWait);
  network.cut();
  await second.getByRole('button', { name: 'Note', exact: true }).click();
  await writeHidden(second, secret);
  await untilEnded(first);
  return { first, second, messages, restore: network.restore };
}

const presenceIn = (messages: readonly string[]): string[] =>
  messages.filter((message) => /"type":"(?:presence|welcome)"/.test(message));

if (needsServer) {
  test('WRK-04 AK15: with a late note without a name selected should not tell the others whose it is', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Late', jonas);
    const { first, second, messages, restore } = await writeWhileReading(mira, jonas, board);
    await second.getByRole('button', { name: 'Select', exact: true }).click();
    await clickObject(second, /: Open\b/);
    await clickObject(second, note);

    restore();

    await expect(objectOn(first, note)).toHaveCount(1, longWait);
    await second.mouse.move(700, 400, { steps: 5 });
    await expect(nameOnCanvas(first, 'Jonas')).toBeVisible(longWait);
    await expect(objectOn(first, note)).not.toHaveAccessibleName(/Author:/);
    const id = await objectOn(first, note).getAttribute('data-object');
    if (id === null) throw new Error('The note has no id');
    expect(presenceIn(messages).filter((message) => message.includes(id))).toEqual([]);
  });

  test('WRK-04 AK15: with a round with names running by the time a note without one arrives should not take it over', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Next round', jonas);
    const { first, second, messages, restore } = await writeWhileReading(mira, jonas, board);
    await begin(first);

    restore();

    await expect(
      second
        .getByRole('banner')
        .getByRole('button', { name: 'Something was not saved' })
        .filter({ visible: true }),
    ).toBeVisible(longWait);
    await reveal(first);
    await untilEnded(first);
    await expect(objectOn(first, /: Open\b/)).toHaveCount(1);
    await expect(objectOn(first, note)).toHaveCount(0);
    expect(messages.filter((message) => message.includes(secret))).toEqual([]);
  });
}
