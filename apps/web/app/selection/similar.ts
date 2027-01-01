import { styleOf, type BoardObject, type Id } from '@zukumi/model';

/** All objects that have the kind and colour of one of the given ones. */
export function similarTo(objects: readonly BoardObject[], all: Iterable<BoardObject>): Id[] {
  const looks = new Set(objects.map(lookOf));
  return [...all].filter((object) => looks.has(lookOf(object))).map(({ id }) => id);
}

/** The colour people would name: paper or fill, otherwise that of the text or line. */
function lookOf(object: BoardObject): string {
  const { fill, ink, stroke, marker } = styleOf(object);
  return `${object.kind}/${fill ?? ink ?? stroke ?? marker ?? ''}`;
}
