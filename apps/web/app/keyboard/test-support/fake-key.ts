export class FakeKey extends Event {
  readonly key: string;
  readonly code: string;
  readonly repeat: boolean;
  readonly isComposing: boolean;
  readonly shiftKey = false;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly #isAltGraph: boolean;

  constructor(name: string, init: Partial<KeyboardEvent> & { isAltGraph?: boolean }) {
    super(name, { cancelable: true });
    this.key = init.key ?? '';
    this.code = init.code ?? `Key${this.key.toUpperCase()}`;
    this.repeat = init.repeat ?? false;
    this.isComposing = init.isComposing ?? false;
    this.ctrlKey = init.ctrlKey ?? false;
    this.metaKey = init.metaKey ?? false;
    this.altKey = init.altKey ?? false;
    this.#isAltGraph = init.isAltGraph ?? false;
  }

  getModifierState(name: string): boolean {
    return name === 'AltGraph' && this.#isAltGraph;
  }
}
