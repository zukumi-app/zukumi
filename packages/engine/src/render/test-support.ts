/** What a test wants to know about a graphics context. */
export interface TestContext {
  readonly gl: WebGL2RenderingContext;
  /** Everything created and not deleted yet, by kind, for example `Texture`. */
  readonly alive: () => string[];
  readonly calls: { readonly name: string; readonly parameters: readonly unknown[] }[];
  isLinked: boolean;
  isLost: boolean;
}

/**
 * Stands in for the graphics card. It draws nothing, but remembers what was asked of it and what
 * takes up memory. Constants have their names as values.
 */
export function createTestContext(canvas: object = { width: 0, height: 0 }): TestContext {
  const alive = new Map<object, string>();
  const calls: { name: string; parameters: unknown[] }[] = [];
  const state = { isLinked: true, isLost: false };
  const answers: Readonly<Record<string, () => unknown>> = {
    getProgramParameter: () => state.isLinked,
    getProgramInfoLog: () => 'varying does not match',
    isContextLost: () => state.isLost,
  };
  const call = (name: string, parameters: unknown[]): unknown => {
    calls.push({ name, parameters });
    const [first] = parameters;
    if (name.startsWith('create')) {
      const created = { kind: name.slice('create'.length) };
      alive.set(created, created.kind);
      return created;
    }
    if (name.startsWith('delete') && typeof first === 'object' && first !== null)
      alive.delete(first);
    if (name === 'getUniformLocation') return parameters[1];
    return answers[name]?.();
  };
  const gl = new Proxy(
    { canvas },
    {
      get: (target, name) => {
        if (name === 'canvas') return target.canvas;
        const property = String(name);
        return /^[A-Z]/.test(property)
          ? property
          : (...parameters: unknown[]) => call(property, parameters);
      },
    },
  ) as unknown as WebGL2RenderingContext;
  return Object.assign(state, { gl, calls, alive: () => [...alive.values()].toSorted() });
}
