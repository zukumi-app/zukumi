import type { InsertedTemplate } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { loadEngineParts } from '../board/engine-parts';
import { insertTemplate } from './routes';
import { useBoardTemplates } from './use-board-templates';
import { templateOf } from '../session/test-support';

vi.mock('./routes');
vi.mock('../board/engine-parts');

const template = templateOf({ key: 'decision', name: 'Prepare a decision' });
const answer: InsertedTemplate = {
  objects: ['frame', 'table'],
  area: { x: 0, y: 0, width: 100, height: 100 },
  hasAgenda: true,
};
const session = { expect: vi.fn(), takeOver: vi.fn(() => Promise.resolve()) };
const showReadably = vi.fn<() => void>();
const inserted = vi.fn<() => void>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(insertTemplate).mockReset().mockResolvedValue(answer);
});

const open = () =>
  useBoardTemplates({
    board: 'board',
    desk: () => ({ session, showReadably }),
    inserted,
  });

it('BRD-06 AK2: with a template chosen should show it, close the dialog and tell the person', async () => {
  const { isOpen, insert } = open();
  isOpen.value = true;

  await insert(template);

  expect(session.takeOver).toHaveBeenCalledExactlyOnceWith(['frame', 'table']);
  expect(showReadably).toHaveBeenCalledExactlyOnceWith(['frame', 'table']);
  expect(isOpen.value).toBe(false);
  expect(inserted).toHaveBeenCalledExactlyOnceWith(template, true);
});

it('Q-08: with a template chosen before the engine can show it should wait for that', async () => {
  const parts = Promise.withResolvers<undefined>();
  vi.mocked(loadEngineParts).mockReturnValueOnce(parts.promise);

  const inserting = open().insert(template);
  await vi.dynamicImportSettled();
  const wasShownBefore = session.takeOver.mock.calls.length > 0;
  parts.resolve(undefined);
  await inserting;

  expect(wasShownBefore).toBe(false);
  expect(session.takeOver).toHaveBeenCalledOnce();
});

it('BRD-06 AK5: with the template still on its way should not tell the person yet', async () => {
  session.takeOver.mockReturnValueOnce(Promise.withResolvers<never>().promise);

  await open().insert(template);

  expect(inserted).not.toHaveBeenCalled();
});

it('BRD-06 AK2: with a failed attempt should stay open and use the same key again', async () => {
  vi.mocked(insertTemplate).mockRejectedValueOnce(new Error('offline'));
  const { isOpen, insert } = open();
  isOpen.value = true;
  await expect(insert(template)).rejects.toThrow('offline');
  expect(isOpen.value).toBe(true);

  await insert(template);

  const [first, second] = vi.mocked(insertTemplate).mock.calls.map(([, , key]) => key);
  expect(second).toBe(first);
});
