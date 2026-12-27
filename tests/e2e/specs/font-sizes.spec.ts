import { expect } from '@playwright/test';
import { chooseWithin, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

if (needsServer) {
  test('NOT-04 AK5: with several notes chosen should give all of them the smallest size, in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Sizes');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Go', 'A much longer thought that needs several lines on its note');
    const limits = async (): Promise<unknown[]> => {
      const document = await mira.request.get(`/api/boards/${board}/document`);
      const { objects } = (await document.json()) as { objects: { props: object }[] };
      return objects.map(({ props }) =>
        'fontSizeLimit' in props ? props.fontSizeLimit : undefined,
      );
    };
    await page.keyboard.press(`${mod}+a`);

    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'More', exact: true })
      .click();
    await chooseWithin(page, 'Edit', 'Match text sizes');

    await expect.poll(async () => new Set(await limits()).size).toBe(1);
    expect((await limits())[0]).toBeGreaterThan(0);
    await page.keyboard.press(`${mod}+z`);
    await expect.poll(limits).toEqual([null, null]);
  });
}
