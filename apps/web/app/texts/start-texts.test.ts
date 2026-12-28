import { expect, it, vi } from 'vitest';
import { ensureStartTexts, type StartTextPorts } from './start-texts';

function portsWith(ports: Partial<StartTextPorts>, kept = new Map<string, string>()) {
  return {
    hasTexts: () => false,
    isLeaving: () => false,
    wasReloaded: () => false,
    reload: vi.fn<() => void>(),
    storage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
    ...ports,
  };
}

it('SPR-01: with the first texts missing should start the page again', () => {
  const ports = portsWith({});

  void ensureStartTexts(ports);

  expect(ports.reload).toHaveBeenCalledOnce();
});

it('SPR-01: with the texts still missing after that should go on instead of starting forever', async () => {
  const ports = portsWith({});
  void ensureStartTexts(ports);

  await ensureStartTexts(ports);

  expect(ports.reload).toHaveBeenCalledOnce();
});

it('SPR-01: with the texts back should be ready to start again another time', async () => {
  const kept = new Map<string, string>();
  void ensureStartTexts(portsWith({}, kept));
  await ensureStartTexts(portsWith({ hasTexts: () => true }, kept));
  const later = portsWith({}, kept);

  void ensureStartTexts(later);

  expect(later.reload).toHaveBeenCalledOnce();
});

/** A storage without any room, as other data can leave it behind. */
const fullStorage = {
  getItem: () => null,
  setItem: () => {
    throw new DOMException('full', 'QuotaExceededError');
  },
  removeItem: () => undefined,
};

it('SPR-01: with the storage of the tab full should start the page again all the same', () => {
  const ports = portsWith({ storage: fullStorage });

  void ensureStartTexts(ports);

  expect(ports.reload).toHaveBeenCalledOnce();
});

it('SPR-01: with the storage full and the texts still missing after that should go on', async () => {
  const ports = portsWith({ storage: fullStorage, wasReloaded: () => true });

  await ensureStartTexts(ports);

  expect(ports.reload).not.toHaveBeenCalled();
});

it('SPR-01: with the person on the way to another page should not get in the way', async () => {
  const ports = portsWith({ isLeaving: () => true });

  await ensureStartTexts(ports);

  expect(ports.reload).not.toHaveBeenCalled();
});
