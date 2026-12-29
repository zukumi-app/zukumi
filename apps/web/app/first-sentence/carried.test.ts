import { beforeEach, expect, it, vi } from 'vitest';
import {
  carry,
  keyFor,
  leaveCarried,
  recallCarried,
  takeCarried,
  type CarriedField,
} from './carried';
import { recallSentence } from './recall';

vi.mock(import('./recall'), () => ({ recallSentence: vi.fn() }));

const person = crypto.randomUUID();
const board = crypto.randomUUID();
const close = vi.fn<() => void>();

let field: CarriedField;

beforeEach(() => {
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => (key === keyFor(person) ? '{}' : null),
  });
  vi.stubGlobal('document', { createElement: () => ({}) });
  field = {
    element: document.createElement('textarea'),
    isComposing: false,
    isFor: (somebody, some) => somebody === person && some === board,
    openOn: vi.fn<CarriedField['openOn']>(),
    layOver: vi.fn<CarriedField['layOver']>(),
    close,
  };
  vi.mocked(recallSentence).mockReturnValue(field);
  return () => {
    leaveCarried();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  };
});

it('Q-08: with the board of the text open should hand over its field, once', () => {
  carry(field);

  expect(takeCarried(person, board)).toBe(field);
  expect(takeCarried(person, board)).toBeNull();
  expect(close).not.toHaveBeenCalled();
});

it.each([
  ['another board', person, crypto.randomUUID()],
  ['somebody else', crypto.randomUUID(), board],
])('Q-08: with %s should close the field instead of handing it over', (_case, somebody, some) => {
  carry(field);

  expect(takeCarried(somebody, some)).toBeNull();
  expect(close).toHaveBeenCalledOnce();
});

it('Q-08: with a reload should open the field again', async () => {
  await recallCarried(person, board, '', () => true);

  expect(takeCarried(person, board)).toBe(field);
});

it('Q-08: with the board left while it opened should not open the field again', async () => {
  await recallCarried(person, board, '', () => false);

  expect(recallSentence).not.toHaveBeenCalled();
});
