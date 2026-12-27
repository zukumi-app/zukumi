import type { BoardObject, DocumentView, Id, Language } from '@zukumi/model';
import { shortText } from '../announce/describe-change';

type Kind = BoardObject['kind'];
type Translate = (
  key: `kind.${Kind}` | 'exporting.connector',
  values?: Record<string, string>,
) => string;

interface Languages {
  /** In which people write on the board. */
  readonly board: Language;
  /** In which the names of the kinds come. */
  readonly names: Language;
}

/** What people hear in place of an object without text. Null if it only decorates. */
export function alternativeOf(
  object: BoardObject,
  view: DocumentView,
  text: Translate,
  { board, names }: Languages,
): { text: string; language: Language } | null {
  switch (object.kind) {
    case 'image': {
      const { alternative } = object.props;
      return alternative.trim() === ''
        ? { text: text('kind.image'), language: names }
        : { text: alternative, language: board };
    }
    case 'connector': {
      const nameOf = (id: Id | null): string | null => {
        const target = id === null ? undefined : view.get(id);
        return target === undefined ? null : shortText(target) || text(`kind.${target.kind}`);
      };
      const [from, to] = [nameOf(object.props.start.object), nameOf(object.props.end.object)];
      if (from === null || to === null) return null;
      return { text: text('exporting.connector', { from, to }), language: names };
    }
    // Lines somebody has drawn by hand, and empty areas, say nothing that a word could replace.
    case 'stroke':
    case 'shape':
    case 'text':
      return null;
    default:
      return { text: text(`kind.${object.kind}`), language: names };
  }
}
