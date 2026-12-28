import { test } from '../real-server.ts';
import { boardViews, openBoardView } from './board-views.ts';
import { looks, takePicture } from './picture.ts';
import { keysOf } from '../../../packages/model/src/typed-object.ts';

for (const view of keysOf(boardViews)) {
  for (const look of looks) {
    test(`${view} ${look.name}`, async ({ signIn, baseURL }) => {
      const page = await openBoardView(await signIn('mira'), baseURL, view, look);

      await takePicture(page, `${view}-${look.name}`, { caret: 'initial' });
    });
  }
}
