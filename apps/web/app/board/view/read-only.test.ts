import type { EngineSettings } from '@zukumi/engine';
import type { Right } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, watch, type EffectScope } from 'vue';
import { useReadOnly } from './read-only';

const mayEdit = shallowRef(false);
const sessionState = shallowRef<{ readonly right: Right } | null>(null);
let settings: Partial<EngineSettings>;
let scope: EffectScope;
const engine = {
  update: (changed: Partial<EngineSettings>) => {
    settings = { ...settings, ...changed };
  },
};

beforeEach(() => {
  vi.stubGlobal('watch', watch);
  settings = { readOnly: true };
  mayEdit.value = false;
  sessionState.value = { right: 'edit' };
  scope = effectScope();
  return () => {
    scope.stop();
    vi.unstubAllGlobals();
  };
});

function follow(session: object | null): void {
  scope.run(() => {
    useReadOnly({ phase: { mayEdit }, state: { sessionState }, desk: { session, engine } });
  });
}

it('WRK-11 AK5: with another right on the full screen should keep the board closed', async () => {
  follow({});
  // The connection only knows the right, and that one allows it.
  engine.update({ readOnly: false });
  sessionState.value = { right: 'full' };

  await nextTick();

  expect(settings).toEqual({ readOnly: true });
});

it.each([
  ['the full screen left', {}, false],
  ['the board not there yet', null, true],
])('WRK-11 AK5: with %s should tell whether it is closed', async (_case, session, expected) => {
  follow(session);
  mayEdit.value = true;

  await nextTick();

  expect(settings).toEqual({ readOnly: expected });
});
