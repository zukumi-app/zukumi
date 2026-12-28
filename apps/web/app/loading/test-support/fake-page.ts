import { FakeElement } from './fake-element';

export class FakePage extends EventTarget {
  readonly body = Object.assign(new FakeElement(), { append: () => undefined });
  activeElement: FakeElement = this.body;

  createElement(): FakeElement {
    return new FakeElement(true);
  }
}
