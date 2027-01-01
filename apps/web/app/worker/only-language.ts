/** What reading a text needs of the language, and the way to the page. */
const kept: ReadonlySet<string | symbol> = new Set([
  ...['self', 'onmessage', 'postMessage', 'globalThis', 'undefined', 'NaN', 'Infinity'],
  ...['Object', 'Array', 'String', 'Number', 'RegExp', 'Math', 'JSON', 'Map', 'Set'],
  ...['Promise', 'Error', 'Reflect'],
]);

/**
 * Takes everything from the worker that a browser adds to the language. Otherwise a plugin would reach
 * what is stored for the page, and other pages of the same address.
 */
let owner: object | null = self;
while (owner !== null && owner !== Object.prototype) {
  for (const name of Reflect.ownKeys(owner)) {
    if (kept.has(name) || Reflect.deleteProperty(owner, name)) continue;
    // Some browsers have numbers that stay.
    if (typeof Reflect.get(owner, name) !== 'number') {
      throw new Error(`A worker for plugins cannot give up ${String(name)}`);
    }
  }
  owner = Reflect.getPrototypeOf(owner);
}
