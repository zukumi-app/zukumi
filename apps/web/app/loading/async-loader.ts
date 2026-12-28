import type { Component } from 'vue';

interface LoadsLater {
  readonly __asyncLoader: () => Promise<Component>;
}

function loadsLater(part: Component): part is Component & LoadsLater {
  return '__asyncLoader' in part && typeof part['__asyncLoader'] === 'function';
}

/** The framework keeps how a part loads on the part itself, but leaves it out of its types. */
export function loaderOf(part: Component): () => Promise<Component> {
  if (!loadsLater(part)) throw new TypeError('This part does not load later');
  return part.__asyncLoader;
}
