/** Keeps a habit for the next time. Whatever the person is doing must not fail for want of room. */
export function remember(storage: Pick<Storage, 'setItem'>, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Full, or forbidden by the browser. They only have to choose once more.
  }
}
