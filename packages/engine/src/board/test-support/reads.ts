/** Everything whose value somebody reads from now on, each time it happens. */
export function readsOf<Thing extends object>(things: readonly Thing[], key: keyof Thing): Thing[] {
  const read: Thing[] = [];
  const watch = (thing: Thing): void => {
    const value = thing[key];
    Object.defineProperty(thing, key, {
      get: () => {
        read.push(thing);
        return value;
      },
    });
  };
  things.forEach(watch);
  return read;
}
