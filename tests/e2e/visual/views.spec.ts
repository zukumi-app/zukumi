import { test } from '../fixtures.ts';
import { looks, takePicture } from './picture.ts';
import { openView, views } from './views.ts';
import { keysOf } from '../../../packages/model/src/typed-object.ts';

for (const view of keysOf(views)) {
  for (const look of looks) {
    test(`${view} ${look.name}`, async ({ quietPage: page, api }) => {
      await openView(page, api, view, look);

      await takePicture(page, `${view}-${look.name}`, { animations: 'disabled' });
    });
  }
}
