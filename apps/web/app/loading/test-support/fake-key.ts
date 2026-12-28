export class FakeKey extends Event {
  readonly key: string;
  readonly isComposing: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;

  constructor(
    type: string,
    {
      key,
      isComposing = false,
      ctrlKey = false,
      shiftKey = false,
      ...init
    }: EventInit & { key: string; isComposing?: boolean; ctrlKey?: boolean; shiftKey?: boolean },
  ) {
    super(type, init);
    this.key = key;
    this.isComposing = isComposing;
    this.ctrlKey = ctrlKey;
    this.shiftKey = shiftKey;
  }
}
