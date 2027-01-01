import type { EngineLabels } from '@zukumi/engine';
import { labelNamesOf, type BoardObject, type Id, type PaperColor } from '@zukumi/model';
import { shortText, shortTextOr } from '../announce/describe-change';
import { inChargeOf, withCardState } from '../outline/about';
import { fieldsOf } from '../outline/words';
import { holdOf } from '../selection/fixed';
import { colorWord } from '../selection/color-word';

type Translate = (
  key:
    | 'board.canvas'
    | 'board.total'
    | 'board.describe.note'
    | 'board.describe.card'
    | 'board.describe.done'
    | 'board.describe.due'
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
    | 'board.describe.checked'
    | 'board.describe.away'
    | 'board.describe.stack'
    | 'board.describe.figure'
    | 'board.describe.unnamedFigure'
    | 'notes.pad.take'
    | 'picture.noWords'
    | `kind.${BoardObject['kind']}`
    | `color.${PaperColor}`
    | `variant.${Extract<BoardObject, { kind: 'shape' }>['props']['variant']}`,
  values?: Record<string, string | number>,
) => string;

/** What the descriptions need beyond the object itself. */
export interface Describing {
  readonly personName: (account: Id) => string | null;
  /** For the foot of an object, which has little room. */
  readonly shortName: (account: Id) => string | null;
  /** False also while nobody may know. */
  readonly isAway: (account: Id) => boolean;
  readonly authorOf: (object: BoardObject) => string | null;
  /** The notes of a stack, the top one first. */
  readonly notesOf: (stack: Id) => readonly BoardObject[];
  /** How a day is written. */
  readonly dayOf: (day: string) => string;
}
export const nothingMore: Describing = {
  personName: () => null,
  shortName: () => null,
  isAway: () => false,
  authorOf: () => null,
  notesOf: () => [],
  dayOf: (day) => day,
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
      const people = inChargeOf(object).flatMap(
        (account) => spokenName(account, text, describing) ?? [],
      );
      const own = withChecks(nameOf(object, text, describing), object, text);
      const name =
        people.length === 0
          ? own
          : text('board.describe.assigned', { object: own, name: people.join(', ') });
      // Nothing but what it is, because its state could tell something about the round.
      const hold = object.kind === 'hidden_sheet' ? null : holdOf([object]);
      return hold === null ? name : text(`board.describe.${hold}`, { object: name });
    },
  };
}

/** Says how much of its checklists is done. */
function withChecks(name: string, object: BoardObject, text: Translate): string {
  const items = fieldsOf(object)
    .flatMap((field) => object.texts[field]?.content.content ?? [])
    .filter(({ attrs, content = [] }) => attrs?.list === 'check' && content.length > 0);
  if (items.length === 0) return name;
  const done = items.filter(({ attrs }) => attrs?.checked === true).length;
  return text('board.describe.checked', { object: name, done, all: items.length });
}

/** The board only shows by the ring whether somebody is here. */
function spokenName(
  account: Id,
  text: Translate,
  { personName, isAway }: Describing,
): string | null {
  const name = personName(account);
  return name !== null && isAway(account) ? text('board.describe.away', { name }) : name;
}

function nameOf(object: BoardObject, text: Translate, describing: Describing): string {
  const { kind } = object;
  if (kind === 'stack') return stackName(describing.notesOf(object.id), text);
  if (kind === 'person_figure')
    return figureName(spokenName(object.props.person, text, describing), text);
  // Nobody expects words of them.
  if (kind === 'hidden_sheet' || kind === 'stroke' || kind === 'pad') return text(`kind.${kind}`);
  return withWords(object, text, describing);
}

/** For objects somebody can write in, or say in words what they show. */
function withWords(object: BoardObject, text: Translate, describing: Describing): string {
  const { kind } = object;
  const isUndescribed = kind === 'image' && object.props.alternative === '';
  const content = shortTextOr(
    object,
    text(isUndescribed ? 'picture.noWords' : 'board.describe.empty'),
  );
  if (kind === 'note' || kind === 'card') return paperName(object, content, describing, text);
  if (kind === 'shape') {
    const variant = text(`variant.${object.props.variant}`);
    return text('board.describe.shape', { variant, text: content });
  }
  if (kind === 'text' || kind === 'connector' || kind === 'frame') {
    return text(`board.describe.${kind}`, { text: content });
  }
  return text('board.describe.other', { kind: text(`kind.${kind}`), text: content });
}

function paperName(
  paper: Extract<BoardObject, { kind: 'note' | 'card' }>,
  content: string,
  { authorOf, dayOf }: Describing,
  text: Translate,
): string {
  const color = colorWord(paper.props.color, text);
  const plain = text(`board.describe.${paper.kind}`, { color, text: content });
  const labels = labelNamesOf(paper).join(', ');
  const labelled =
    labels === '' ? plain : text('board.describe.labelled', { object: plain, labels });
  const described = withCardState(labelled, paper, dayOf, text);
  const author = authorOf(paper);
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
