type Listeners<Events> = { readonly [Type in keyof Events]: ((event: Events[Type]) => void)[] };

/** Tells what a test sends to whoever listens for it. */
export class Emitter<Events> {
  readonly #listeners: Listeners<Events>;

  constructor(listeners: Listeners<Events>) {
    this.#listeners = listeners;
  }

  addEventListener<Type extends keyof Events>(
    type: Type,
    listener: (event: Events[Type]) => void,
    { signal }: AddEventListenerOptions,
  ): void {
    const known = this.#listeners[type];
    known.push(listener);
    signal?.addEventListener('abort', () => {
      known.splice(known.indexOf(listener), 1);
    });
  }

  send<Type extends keyof Events>(type: Type, event: Events[Type]): void {
    for (const listener of [...this.#listeners[type]]) listener(event);
  }
}
