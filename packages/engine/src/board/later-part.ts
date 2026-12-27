/** A part of the engine that is still on its way when the board can be used already. */
export class LaterPart<T> {
  readonly #load: () => Promise<T>;
  #part: T | null;
  #loading: Promise<T> | null = null;

  constructor(load: () => Promise<T>, part: T | null = null) {
    this.#load = load;
    this.#part = part;
  }

  /** Null as long as it is not there. */
  get ready(): T | null {
    return this.#part;
  }

  /** Acts at once if the part is there, otherwise as soon as it is. */
  use(act: (part: T) => void): void {
    if (this.#part === null) void this.#loaded().then(act);
    else act(this.#part);
  }

  /** Asks for the part before anybody needs it. */
  prepare(): void {
    if (this.#part !== null || this.#loading !== null) return;
    this.#loaded().catch(() => {
      // Whoever needs it asks again, and hears about a failure then.
    });
  }

  #loaded(): Promise<T> {
    this.#loading ??= this.#load().then(
      (part) => {
        this.#part = part;
        return part;
      },
      (error: unknown) => {
        this.#loading = null;
        throw error;
      },
    );
    return this.#loading;
  }
}
