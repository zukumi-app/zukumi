const mark = 'zukumi-start-texts-missing';

export interface StartTextPorts {
  hasTexts(): boolean;
  /** Some browsers drop whatever still loads once the person goes to another page. */
  isLeaving(): boolean;
  readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  reload(): void;
}

/**
 * Without its first texts the page would show nothing but their keys. Starts it again once, which also
 * finds the files of a newer version. Resolves when the page may go on.
 */
export async function ensureStartTexts(ports: StartTextPorts): Promise<void> {
  const { storage } = ports;
  if (ports.hasTexts()) {
    storage.removeItem(mark);
    return;
  }
  if (ports.isLeaving() || storage.getItem(mark) !== null) return;
  storage.setItem(mark, '');
  ports.reload();
  await new Promise(() => undefined);
}
