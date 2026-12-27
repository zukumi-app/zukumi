const holders = new Set<() => void>();

/**
 * For whatever keeps contents of boards in the memory of this tab. The person can change without the page
 * loading again, and nothing may be left for the next one. Returns how to end it.
 */
export function whenPersonLeaves(forget: () => void): () => void {
  holders.add(forget);
  return () => {
    holders.delete(forget);
  };
}

/** The person has left, or may no longer see what they have seen. */
export function forgetMemory(): void {
  for (const forget of holders) forget();
}
