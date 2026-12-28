import { effectScope, onScopeDispose, shallowRef, type ShallowRef } from 'vue';
import { untilLoaded } from './retry';
import { useAskAgain } from './use-ask-again';

/** Something with a state of its own whose code loads after the first picture. */
export interface LaterCode<T> {
  /** `null` until it is there. */
  readonly code: Readonly<ShallowRef<T | null>>;
  /** At once whenever possible, and always in the order of the calls. */
  whenThere: (act: (code: T) => void) => void;
  start: () => Promise<void>;
}

export function useLaterCode<T>(load: () => Promise<() => T>): LaterCode<T> {
  const nuxtApp = useNuxtApp();
  const scope = effectScope();
  const code: ShallowRef<T | null> = shallowRef(null);
  const waiting: ((code: T) => void)[] = [];
  const loaded = untilLoaded(load, useAskAgain());

  onScopeDispose(() => {
    scope.stop();
  });

  return {
    code,
    whenThere(act) {
      if (code.value === null) waiting.push(act);
      else act(code.value);
    },
    async start() {
      const use = await loaded();
      if (!scope.active) return;
      void nuxtApp.runWithContext(() => {
        scope.run(() => {
          code.value = use();
        });
      });
      const { value } = code;
      for (const act of waiting.splice(0)) if (value !== null) act(value);
    },
  };
}
