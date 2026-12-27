import { lanesOf, plainText, type Id, type ObjectOf } from '@zukumi/model';

export interface NamedLane {
  readonly id: Id;
  readonly size: number;
  /** Empty if nobody has named it. */
  readonly name: string;
}

export function namedLanes({ props, texts }: ObjectOf<'lanes'>): NamedLane[] {
  return lanesOf(props).map(({ id, value: { size } }) => {
    const content = texts[`title/${id}`]?.content;
    return { id, size, name: content === undefined ? '' : plainText(content) };
  });
}
