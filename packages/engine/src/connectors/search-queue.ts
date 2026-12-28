interface Entry {
  readonly state: number;
  readonly priority: number;
}

/** Binary heap. The state decides between equal priorities, so that the result never varies. */
export class SearchQueue {
  readonly #entries: Entry[] = [];

  push(state: number, priority: number): void {
    const entry = { state, priority };
    let index = this.#entries.length;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      const above = this.#entries[parent];
      if (above === undefined || !comesBefore(entry, above)) break;
      this.#entries[index] = above;
      index = parent;
    }
    this.#entries[index] = entry;
  }

  pop(): number | undefined {
    const [first] = this.#entries;
    const last = this.#entries.pop();
    if (last !== undefined && this.#entries.length > 0) this.#sink(last);
    return first?.state;
  }

  #sink(entry: Entry): void {
    let index = 0;
    for (;;) {
      const [left, right] = [this.#entries[2 * index + 1], this.#entries[2 * index + 2]];
      const isRight = left !== undefined && right !== undefined && comesBefore(right, left);
      const child = isRight ? right : left;
      if (child === undefined || !comesBefore(child, entry)) break;
      this.#entries[index] = child;
      index = 2 * index + (isRight ? 2 : 1);
    }
    this.#entries[index] = entry;
  }
}

function comesBefore(a: Entry, b: Entry): boolean {
  return a.priority === b.priority ? a.state < b.state : a.priority < b.priority;
}
