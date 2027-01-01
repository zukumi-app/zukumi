import { FakeElement } from './fake-element';

export class FakePage extends EventTarget {
  readonly body = Object.assign(new FakeElement(), {
    append: (element: FakeElement) => {
      element.isConnected = true;
    },
  });
  activeElement: FakeElement = this.body;

  createElement(): FakeElement {
    return new FakeElement(true);
  }
}
