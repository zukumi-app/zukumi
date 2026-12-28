/** Asks a field to write something, or tells that it has. */
export class FakeInputEvent extends Event {
  readonly inputType: string;
  readonly data: string | null;

  constructor(type: string, { inputType = '', data = null, ...options }: InputEventInit = {}) {
    super(type, options);
    this.inputType = inputType;
    this.data = data;
  }
}
