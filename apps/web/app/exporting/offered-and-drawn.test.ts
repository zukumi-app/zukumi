import type { DocumentView } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
import { boardObject, mountSetup, viewOf } from '../board/test-support';
import { boardDetailsOf } from '../session/test-support';
import { openBoardExport } from './board-export';
import { useBoardExport } from './use-board-export';
import { useExportContents } from './use-export-contents';

vi.mock('../api/save-file');
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});
vi.mock('./board-export');
vi.mock('../reading/text-readings');
const openExport = vi.mocked(openBoardExport, { partial: true });

beforeEach(() => {
  openExport.mockResolvedValue({ close: vi.fn<() => void>() });
  const given = { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch };
  const texts = {
    reportError: vi.fn(),
    useText: () => String,
    useI18n: () => ({ locale: shallowRef('en') }),
    useFormats: () => shallowRef('en-GB'),
  };
  for (const [name, value] of Object.entries({ ...given, ...texts })) vi.stubGlobal(name, value);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('SVE-05 AK4: with a frame taken away and brought back should not offer what the file lacks', async () => {
  const frame = boardObject('frame', { position: 'a' }, { id: 'frame', text: 'Ideas' });
  const note = boardObject('note', {}, { id: 'note' });
  const view = shallowRef<DocumentView>(viewOf(frame, note));
  const { result, unmount } = mountSetup(() => {
    const { source, still } = useBoardExport({
      ...{ board: boardDetailsOf(), view: () => view.value, votes: new Map() },
      ...{ mayName: () => true, mayExport: () => true, nameOf: () => null, figureOf: () => null },
      ...{ loadPeople: vi.fn(), loadPicture: vi.fn() },
    });
    return { source, contents: useExportContents(still, ['frame'], String).contents };
  });
  await vi.waitUntil(() => result.source.value !== null);
  const before = result.contents.value;
  view.value = viewOf(note);
  await vi.waitUntil(() => openExport.mock.calls.length === 2 && result.source.value !== null);

  view.value = viewOf(frame, note);
  await nextTick();

  expect([...(openExport.mock.lastCall?.[0].view.ids() ?? [])]).toEqual(['note']);
  expect([before, result.contents.value]).toEqual([
    { selection: ['frame'], frames: ['frame'] },
    { selection: [], frames: [] },
  ]);
  unmount();
});
