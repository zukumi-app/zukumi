import type { EngineLabels } from '@zukumi/engine';
import { labelNamesOf, type BoardObject, type Id } from '@zukumi/model';
import { shortText } from '../announce/describe-change';
import { holdOf } from '../selection/fixed';

type Translate = (
  key:
    | 'board.canvas'
    | 'board.total'
    | 'board.describe.note'
    | 'board.describe.by'
    | 'board.describe.locked'
    | 'board.describe.protected'
    | 'board.describe.veiled'
    | 'board.describe.labelled'
    | 'board.describe.text'
    | 'board.describe.shape'
    | 'board.describe.connector'
    | 'board.describe.frame'
    | 'board.describe.other'
    | 'board.describe.empty'
    | 'board.describe.assigned'
    | 'board.describe.stack'
    | 'board.describe.figure'
    | 'board.describe.unnamedFigure'
    | 'picture.noWords'
    | `kind.${BoardObject['kind']}`
    | `color.${Extract<BoardObject, { kind: 'note' }>['props']['color']}`
    | `variant.${Extract<BoardObject, { kind: 'shape' }>['props']['variant']}`,
  values?: Record<string, string | number>,
) => string;

/** What the descriptions need beyond the object itself. */
export interface Describing {
  readonly personName: (account: Id) => string | null;
  /** For the foot of an object, which has little room. */
  readonly shortName: (account: Id) => string | null;
  readonly authorOf: (object: BoardObject) => string | null;
  /** The notes of a stack, the top one first. */
  readonly notesOf: (stack: Id) => readonly BoardObject[];
}
const nothingMore: Describing = {
  personName: () => null,
  shortName: () => null,
  authorOf: () => null,
  notesOf: () => [],
};

/** Names of the objects for screen readers. Colours are named, not only shown. */
export function engineLabels(
  text: Translate,
  { personName, shortName, authorOf, notesOf }: Describing = nothingMore,
): EngineLabels {
  function nameOf(object: BoardObject): string {
    const isUndescribed = object.kind === 'image' && object.props.alternative === '';
    const content =
      shortText(object) || text(isUndescribed ? 'picture.noWords' : 'board.describe.empty');
    switch (object.kind) {
      case 'note': {
        const color = text(`color.${object.props.color}`);
        const labels = labelNamesOf(object);
        const described =
          labels.length === 0
            ? text('board.describe.note', { color, text: content })
            : text('board.describe.labelled', {
                color,
                text: content,
                labels: labels.join(', '),
              });
        const name = authorOf(object);
        return name === null ? described : text('board.describe.by', { object: described, name });
      }
      case 'text':
        return text('board.describe.text', { text: content });
      case 'shape': {
        const variant = text(`variant.${object.props.variant}`);
        return text('board.describe.shape', { variant, text: content });
      }
      case 'connector':
        return text('board.describe.connector', { text: content });
      case 'frame':
        return text('board.describe.frame', { text: content });
      case 'hidden_sheet':
        return text('kind.hidden_sheet');
      case 'stack': {
        const notes = notesOf(object.id);
        const [top] = notes;
        const words = top === undefined ? '' : shortText(top);
        return text('board.describe.stack', {
          count: notes.length,
          text: words || text('board.describe.empty'),
        });
      }
      case 'person_figure': {
        const name = personName(object.props.person);
        return name === null
          ? text('board.describe.unnamedFigure')
          : text('board.describe.figure', { name });
      }
      // Nobody expects words of them.
      case 'stroke':
      case 'pad':
        return text(`kind.${object.kind}`);
      default:
        return text('board.describe.other', { kind: text(`kind.${object.kind}`), text: content });
    }
  }

  return {
    personName: shortName,
    fullName: personName,
    canvas: text('board.canvas'),
    total: (count) => text('board.total', { count }),
    describe: (object) => {
      const { props } = object;
      const assignee = 'assignee' in props && props.assignee !== null ? props.assignee : null;
      const person = assignee === null ? null : personName(assignee);
      const own = nameOf(object);
      const name =
        person === null ? own : text('board.describe.assigned', { object: own, name: person });
      // Nothing but what it is, because its state could tell something about the round.
      const hold = object.kind === 'hidden_sheet' ? null : holdOf([object]);
      return hold === null ? name : text(`board.describe.${hold}`, { object: name });
    },
  };
}
