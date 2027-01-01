import { expect } from '@playwright/test';
import {
  clickObject,
  drawFrame,
  giveCardToJonas,
  objectOn,
  openBoardPage,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { shows } from '../pixels.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  strip,
  dialog,
  secret,
  longWait,
  openStart,
  openMore,
  start,
  begin,
  writeHidden,
  pointersOn,
  nameOnCanvas,
  signOnCanvas,
  writingSignOf,
  colorOf,
  exportAs,
  reveal,
  untilEnded,
} from '../support/rounds.ts';
import { toggleInView } from '../support/view-menu.ts';

if (needsServer) {
  test('WRK-05 AK1, AK4, AK5: with an anonymous round should say what is stored before it starts', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Anonymous'));
    await openStart(page);

    await openMore(page);
    await expect(dialog(page).getByRole('radio', { name: 'Blank sheets' })).toBeVisible();

    await dialog(page).getByRole('radio', { name: 'Never store names' }).click();

    await expect(dialog(page)).toContainText('Names are not stored and will never appear.');
    await expect(dialog(page)).toContainText(
      'Zukumi stores no names with your notes. Whoever runs the server can read the text and, with technical effort, find out who sends it.',
    );
    await expect(dialog(page)).toContainText('With fewer than four people here');
    await expect(dialog(page).getByRole('radio', { name: 'Blank sheets' })).toHaveCount(0);
    await expectAccessible(page, true);
  });

  test('WRK-05 AK1: with an anonymous round running should tell everybody that names never appear', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Never', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await openStart(first);
    await dialog(first).getByRole('radio', { name: 'Never store names' }).click();
    await start(first);

    for (const page of [first, second]) {
      await strip(page).getByRole('button', { name: 'Who sees what' }).click();

      await expect(strip(page)).toContainText('Names are not stored and will never appear.');
      await expect(strip(page).getByRole('radio')).toHaveCount(0);
    }
  });

  test('WRK-05 AK4: with few people and several frames should warn about both before an anonymous round', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Warnings'));
    await writeNotes(page, 'Open');
    await drawFrame(page, { x: 150, y: 150, title: 'Ideas' });
    await drawFrame(page, { x: 900, y: 150, title: 'Risks' });
    await openStart(page);
    await expect(dialog(page)).not.toContainText('Notes stay in their frame.');

    await dialog(page).getByRole('radio', { name: 'Never store names' }).click();

    await expect(dialog(page)).toContainText('With fewer than four people here', longWait);
    await expect(dialog(page)).toContainText('Notes stay in their frame.');
  });

  test('WRK-04 AK12, AK13, AK14: with three people should show neither places nor names until incognito has ended', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas, aylin] = [
      await signIn('mira'),
      await signIn('jonas'),
      await signIn('aylin'),
    ];
    const board = await createBoard(mira, baseURL, 'Places', jonas, aylin);
    const leading = await openBoardPage(mira, board);
    await writeNotes(leading, 'Open');
    const [second, third] = [await openBoardPage(jonas, board), await openBoardPage(aylin, board)];
    await second.mouse.move(300, 300);
    await second.mouse.move(320, 320);
    await expect(nameOnCanvas(third, 'Jonas')).toBeVisible();

    await begin(leading);
    await expect(third.getByText('Pointers and names are hidden for everyone')).toBeVisible();
    await expect(nameOnCanvas(third, 'Jonas')).toHaveCount(0);
    const gathered = await pointersOn(third);
    await writeHidden(second, secret);
    await second.getByRole('button', { name: 'Select', exact: true }).click();
    await clickObject(second, new RegExp(secret));
    await second.mouse.move(500, 500, { steps: 5 });
    await expect(objectOn(third, /Author:/)).toHaveCount(0);
    expect(gathered).toHaveLength(2);
    expect(await pointersOn(third)).toEqual(gathered);

    await reveal(leading);

    await untilEnded(third);
    await expect(objectOn(third, new RegExp(secret))).toHaveCount(1);
    await expect(objectOn(third, /Author: Jonas/)).toHaveCount(1);
    await expect(nameOnCanvas(third, 'Jonas')).toHaveCount(1);
    const parked = await pointersOn(third);
    await second.mouse.move(700, 400, { steps: 5 });
    await expect(async () => {
      expect(await pointersOn(third)).not.toEqual(parked);
    }).toPass(longWait);
  });

  test('WRK-04 AK12: with the pointers of others hidden should show neither the gathered ones nor any after its end', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'No pointers', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await jonas.newPage();
    // The account would keep the choice, also for the same case in the next browser.
    await ownPreferences(second, { showOtherPointers: true });
    await showBoard(second, board);
    await second.getByRole('button', { name: 'Show the pointers of others' }).click();

    await begin(first);

    await expect(strip(second)).toBeVisible();
    await expect.poll(async () => (await pointersOn(first)).length).toBe(1);
    expect(await pointersOn(second)).toEqual([]);
    await reveal(first);
    await untilEnded(second);
    await first.mouse.move(500, 500, { steps: 5 });
    await second.mouse.move(700, 400, { steps: 5 });
    await expect.poll(async () => (await pointersOn(first)).length).toBe(1);
    expect(await pointersOn(second)).toEqual([]);
  });

  test('WRK-04 AK14: with Incognito turned on should offer nobody to follow, and still bring everybody together', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Together again', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await second.getByRole('button', { name: '2 people here, show all' }).click();
    await expect(second.getByRole('button', { name: 'Follow Mira Sandhoff' })).toBeVisible();

    await begin(first);

    await expect(second.getByRole('button', { name: 'Follow Mira Sandhoff' })).toHaveCount(0);
    await first.getByRole('button', { name: 'Workshop', exact: true }).click();
    await first.getByRole('button', { name: 'Bring everyone to me' }).click();
    await expect(second.getByText('has brought everyone together.')).toBeVisible();
  });

  test('WRK-04 AK13: with the list open should name nobody until Incognito has ended', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'List'));
    await writeNotes(page, 'Paint');
    await page.getByRole('banner').getByRole('button', { name: 'List', exact: true }).click();
    const list = page.getByRole('complementary', { name: 'List' });
    await expect(list).toContainText('Mira Sandhoff');

    await begin(page);

    await expect(list).toContainText('Paint');
    await expect(list).not.toContainText('Mira');
    await reveal(page);
    await untilEnded(page);
    await expect(list).toContainText('Mira Sandhoff', longWait);
  });

  test('WRK-04 AK13: with a card, a figure and a reaction should name nobody until Incognito has ended', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Names', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint', 'Brush');
    const other = await openBoardPage(jonas, board);
    await clickObject(other, /: Paint\b/);
    await other.getByRole('button', { name: 'React' }).click();
    await other.getByRole('button', { name: 'Heart' }).click();
    await page.keyboard.press('Escape');
    await giveCardToJonas(page);
    await page.getByRole('button', { name: 'More for Jonas Perlich' }).click();
    await page.getByRole('menuitem', { name: 'Put on the board' }).click();
    const named = page
      .locator('[data-area=canvas]')
      .getByRole('group', { name: /Jonas Perlich|Mira Sandhoff/ });
    await expect(named).toHaveCount(4);
    await expect(nameOnCanvas(page, '❤️ 1')).toBeVisible();

    await begin(page);

    await expect(named).toHaveCount(0);
    await expect(objectOn(page, 'Person without a name')).toHaveCount(1);
    await expect(nameOnCanvas(page, '❤️ 1')).toBeVisible();
    // The bar of the figure lies over the card.
    await page.mouse.click(60, 600);
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toHaveCount(0);
    await clickObject(page, /^Card, White: Buy seeds/);
    await page.getByRole('button', { name: 'Due date' }).click();
    await expect(page.getByRole('dialog').getByLabel('Due date', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Assigned to')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await clickObject(page, /: Paint\b/);
    await expect(page.getByRole('button', { name: 'React' })).toHaveCount(0);
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /assign/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await reveal(page);
    await untilEnded(page);
    await expect(named).toHaveCount(4);
  });

  test('WRK-04 AK13, NOT-08 AK4: with a note somebody takes care of should show neither circle nor name until Incognito has ended', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'In charge', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    await openBoardPage(jonas, board);
    const color = await colorOf(jonas, page);
    const note = objectOn(page, /: Paint\b/);
    await clickObject(page, /: Paint\b/);
    await page.getByRole('button', { name: '2 people here, show all' }).click();
    await page.getByRole('button', { name: 'More for Jonas Perlich' }).click();
    await page.getByRole('menuitem', { name: 'Assign “Paint” to this person' }).click();
    await clickObject(page, /: Paint\b/);
    await expect(signOnCanvas(page, 'Jonas Perlich')).toBeVisible();
    await expect.poll(() => shows(note, color)).toBe(true);

    await begin(page);

    await clickObject(page, /: Paint\b/);
    await expect(signOnCanvas(page, 'Jonas Perlich')).toBeHidden();
    await expect.poll(() => shows(note, color)).toBe(false);
    await reveal(page);
    await untilEnded(page);
    await clickObject(page, /: Paint\b/);
    await expect(signOnCanvas(page, 'Jonas Perlich')).toBeVisible();
    await expect.poll(() => shows(note, color)).toBe(true);
  });

  test('WRK-04 AK13: with a card somebody takes care of should name nobody in files and in the summary', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Files', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    await openBoardPage(jonas, board);
    await giveCardToJonas(page);
    await begin(page);

    const files = [await exportAs(page, 'Table (CSV)'), await exportAs(page, 'Drawing (SVG)')];
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Finish workshop' }).click();
    const closing = page.getByRole('dialog', { name: 'Finish workshop' });
    await expect(closing).toContainText('Buy seeds');
    await expect(closing).not.toContainText('Jonas');
    await page.keyboard.press('Escape');
    await reveal(page);
    await untilEnded(page);
    await expect(objectOn(page, /assigned to Jonas/)).toHaveCount(1, longWait);
    const later = await exportAs(page, 'Table (CSV)');

    for (const content of files) {
      expect(content).toContain('Buy seeds');
      expect(content).not.toMatch(/Jonas|Mira/);
    }
    expect(later).toContain('Jonas Perlich');
  });

  test('WRK-04 AK13: with somebody pointing, selecting and put on the board should show their colour in the header, but neither on the board nor on the map', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Colours', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    const other = await openBoardPage(jonas, board);
    const people = page.getByRole('banner').getByRole('button', { name: /people here, show all$/ });
    await people.click();
    await page.getByRole('button', { name: 'More for Jonas Perlich' }).click();
    await page.getByRole('menuitem', { name: 'Put on the board' }).click();
    await expect(objectOn(page, /^Person: Jonas/)).toHaveCount(1);
    await people.click();
    await page.keyboard.press('Escape');
    await toggleInView(page, 'Overview map');
    const map = page.getByRole('img', { name: /^Overview map/ });
    const color = await colorOf(jonas, page);
    await clickObject(other, /: Paint\b/);
    await expect.poll(() => shows(map, color)).toBe(true);
    await expect.poll(() => shows(objectOn(page, /: Paint\b/), color, 8)).toBe(true);

    await begin(page);
    await writeHidden(other, secret);
    await other.getByRole('button', { name: 'Select', exact: true }).click();
    await clickObject(other, /: Paint\b/);
    await expect(objectOn(page, 'Hidden note')).toHaveCount(1);

    expect(await shows(map, color)).toBe(false);
    expect(await shows(page.getByRole('main'), color)).toBe(false);
    expect(await shows(people, color)).toBe(true);
    await reveal(page);
    await expect(objectOn(page, new RegExp(secret))).toHaveCount(1, longWait);
    await untilEnded(page);
    await expect.poll(() => shows(objectOn(page, /^Person: Jonas/), color), longWait).toBe(true);
    // The map only knows where they point once they move.
    await other.mouse.move(500, 500, { steps: 5 });
    await expect.poll(() => shows(map, color)).toBe(true);
  });

  test('WRK-04 AK14: with a presentation going on should keep showing the slides to everybody', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Slides', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    await drawFrame(first, { x: 200, y: 120, title: 'Welcome' });
    await drawFrame(first, { x: 200, y: 420, title: 'Ideas' });
    await first.keyboard.press('Escape');
    const second = await openBoardPage(jonas, board);
    await first.getByRole('button', { name: 'Workshop', exact: true }).click();
    await first.getByRole('button', { name: 'Start presentation' }).click();
    const slide = second.getByRole('region', { name: 'Presentation' }).getByRole('status');
    await expect(slide).toHaveText('Slide 1 of 2: Welcome', longWait);
    await begin(first);
    await expect(strip(second)).toContainText('Incognito');

    await first.keyboard.press('PageDown');

    await expect(slide).toHaveText('Slide 2 of 2: Ideas');
  });

  test('WRK-04 AK14: with somebody still writing when Incognito ends should show it only once they open a note anew', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Still writing', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);
    await second.getByRole('button', { name: 'Select', exact: true }).click();
    await clickObject(second, /: Open\b/);
    await second.keyboard.press('Enter');
    await expect(writingField(second)).toBeFocused();
    await second.keyboard.type(' window');
    await expect(objectOn(first, /window/)).toHaveCount(1);
    await reveal(first);

    await untilEnded(first);
    await untilEnded(second);
    await second.mouse.move(600, 420, { steps: 5 });

    // The place of their pointer comes with the same news, so by then a sign would be there as well.
    await expect(nameOnCanvas(first, 'Jonas')).toBeVisible();
    const parked = await pointersOn(first);
    await second.mouse.move(700, 400, { steps: 5 });
    await expect.poll(() => pointersOn(first)).not.toEqual(parked);
    await expect(writingField(second)).toBeFocused();
    await expect(writingSignOf(first, 'Jonas')).toHaveCount(0);
    await second.keyboard.press('Escape');
    await second.keyboard.press('Enter');
    await expect(writingSignOf(first, 'Jonas')).toBeVisible();
  });
}
