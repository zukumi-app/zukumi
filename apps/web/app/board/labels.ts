import type { EngineLabels } from '@zukumi/engine';
import { labelNamesOf, type BoardObject, type Id, type ObjectOf } from '@zukumi/model';
import { shortText, shortTextOr } from '../announce/describe-change';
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
    | 'notes.pad.take'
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
export function engineLabels(text: Translate, describing: Describing = nothingMore): EngineLabels {
  const { personName, shortName } = describing;
  return {
    personName: shortName,
    fullName: personName,
    takeNote: () => text('notes.pad.take'),
    canvas: text('board.canvas'),
    total: (count) => text('board.total', { count }),
    describe: (object) => {
      const { props } = object;
      const assignee = 'assignee' in props && props.assignee !== null ? props.assignee : null;
      const person = assignee === null ? null : personName(assignee);
      const own = nameOf(object, text, describing);
      const name =
        person === null ? own : text('board.describe.assigned', { object: own, name: person });
      // Nothing but what it is, because its state could tell something about the round.
      const hold = object.kind === 'hidden_sheet' ? null : holdOf([object]);
      return hold === null ? name : text(`board.describe.${hold}`, { object: name });
    },
  };
}

function nameOf(object: BoardObject, text: Translate, describing: Describing): string {
  const { kind } = object;
  if (kind === 'stack') return stackName(describing.notesOf(object.id), text);
  if (kind === 'person_figure') return figureName(describing.personName(object.props.person), text);
  // Nobody expects words of them.
  if (kind === 'hidden_sheet' || kind === 'stroke' || kind === 'pad') return text(`kind.${kind}`);
  return withWords(object, text, describing);
}

/** For objects somebody can write in, or say in words what they show. */
function withWords(object: BoardObject, text: Translate, { authorOf }: Describing): string {
  const { kind } = object;
  const isUndescribed = kind === 'image' && object.props.alternative === '';
  const content = shortTextOr(
    object,
    text(isUndescribed ? 'picture.noWords' : 'board.describe.empty'),
  );
  if (kind === 'note') return noteName(object, content, authorOf(object), text);
  if (kind === 'shape') {
    const variant = text(`variant.${object.props.variant}`);
    return text('board.describe.shape', { variant, text: content });
  }
  if (kind === 'text' || kind === 'connector' || kind === 'frame') {
    return text(`board.describe.${kind}`, { text: content });
  }
  return text('board.describe.other', { kind: text(`kind.${kind}`), text: content });
}

function noteName(
  note: ObjectOf<'note'>,
  content: string,
  author: string | null,
  text: Translate,
): string {
  const color = text(`color.${note.props.color}`);
  const labels = labelNamesOf(note);
  const described =
    labels.length === 0
      ? text('board.describe.note', { color, text: content })
      : text('board.describe.labelled', { color, text: content, labels: labels.join(', ') });
  return author === null
    ? described
    : text('board.describe.by', { object: described, name: author });
}

function stackName(notes: readonly BoardObject[], text: Translate): string {
  const [top] = notes;
  const words = top === undefined ? '' : shortText(top);
  return text('board.describe.stack', {
    count: notes.length,
    text: words === '' ? text('board.describe.empty') : words,
  });
}

function figureName(name: string | null, text: Translate): string {
  return name === null
    ? text('board.describe.unnamedFigure')
    : text('board.describe.figure', { name });
}
