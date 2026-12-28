import type { Id } from '@zukumi/model';
import { Badges } from './badges.ts';
import { Pins } from './pins.ts';
import { ForeignPointers } from './pointers.ts';
import { signOn } from './sign.ts';
import { ForeignTags } from './tags.ts';

/** What comes to lie over the board once there is something to say: comments, votes and other people. */
export class Decorations {
  readonly badges: Badges;
  readonly tags: ForeignTags;
  readonly pointers: ForeignPointers;
  readonly pins: Pins;

  constructor(
    { host, layer }: { readonly host: HTMLElement; readonly layer: HTMLElement },
    isForFingers: boolean,
    press: (pin: Id) => void,
  ) {
    const signs = signOn(layer);
    this.badges = new Badges(signs);
    this.tags = new ForeignTags(signs);
    this.pointers = new ForeignPointers(signs);
    this.pins = new Pins(signOn(host), isForFingers, press);
  }
}
