import { test } from '../real-server.ts';
import { boardViews, openBoardView } from './board-views.ts';
import { looks, takePicture } from './picture.ts';

for (const view of Object.keys(boardViews) as (keyof typeof boardViews)[]) {
  for (const look of looks) {
    test(`${view} ${look.name}`, async ({ signIn, baseURL }) => {
      const page = await openBoardView(await signIn('mira'), baseURL, view, look);

      await takePicture(page, `${view}-${look.name}`, { caret: 'initial' });
    });
  }
}
