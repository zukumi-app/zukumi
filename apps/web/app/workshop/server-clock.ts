const keptCount = 10;

/**
 * Tells the time of the server. A message is never early, so the smallest of the latest distances
 * is the closest one.
 */
export class ServerClock {
  #distances: number[] = [];

  observe(serverTime: string, receivedAt: number): void {
    this.#distances = [...this.#distances, receivedAt - Date.parse(serverTime)].slice(-keptCount);
  }

  /** After a new connection the clock of this device may have been set. */
  reset(): void {
    this.#distances = [];
  }

  at(local: number): number {
    return this.#distances.length === 0 ? local : local - Math.min(...this.#distances);
  }
}
