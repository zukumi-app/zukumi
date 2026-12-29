import { expect, it } from 'vitest';
import { shallowRef } from 'vue';
import { boardObject, viewOf } from '../board/test-support';
import { useExportContents } from './use-export-contents';

const later = boardObject('frame', { position: 'a' }, { id: 'later', text: 'Later' });
const secret = boardObject('frame', { position: 'b' }, { id: 'secret', text: 'Secret' });
const note = boardObject('note', {}, { id: 'note', text: 'Surprise' });

it('WRK-13 AK2: with a frame and a chosen note hidden meanwhile should offer neither any more', () => {
  const view = shallowRef(viewOf(later, secret, note));
  const { contents, titles } = useExportContents(
    () => view.value,
    ['note', 'later'],
    (number) => `Frame ${String(number)}`,
  );
  expect([contents.value, titles.value]).toEqual([
    { selection: ['note', 'later'], frames: ['later', 'secret'] },
    ['Later', 'Secret'],
  ]);

  view.value = viewOf(later);

  expect([contents.value, titles.value]).toEqual([
    { selection: ['later'], frames: ['later'] },
    ['Later'],
  ]);
});
