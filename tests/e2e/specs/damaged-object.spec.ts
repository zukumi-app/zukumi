import { expect, type Page } from '@playwright/test';
import { boardDocumentSchema } from '../../../packages/model/src/index.ts';
import { objectOn, openBoardPage, showBoard, statusLine, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** The first object arrives as something no version can read. The server keeps it as it is. */
async function damageFirstObject(page: Page): Promise<void> {
  await page.route('**/api/boards/*/document', async (route) => {
    const response = await route.fetch();
    const { objects, ...document } = boardDocumentSchema.parse(await response.json());
    const [first, ...others] = objects;
    const damaged = { ...first, props: { x: 'left' } };
    await route.fulfill({ response, json: { ...document, objects: [damaged, ...others] } });
  });
}

if (needsServer) {
  test('with an object that is not valid should open the board and say that one is missing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Damaged');
    const before = await openBoardPage(mira, board);
    await writeNotes(before, 'One', 'Two');
    const page = await mira.newPage();
    await damageFirstObject(page);

    await showBoard(page, board);

    await expect(objectOn(page, /^Note/)).toHaveCount(1);
    await expect(statusLine(page, '1 object cannot be shown, but is still stored.')).toBeVisible();
    await expect(objectOn(before, /^Note/)).toHaveCount(2);
  });
}
