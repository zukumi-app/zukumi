import { assigneesOf, labelNamesOf, type BoardObject, type Id } from '@zukumi/model';
import { shortText } from '../announce/describe-change';
import type { TextKey } from '../composables/useText';
import { colorWord } from '../selection/color-word';

type Translate = (key: TextKey, values?: Record<string, string | number>) => string;

export interface Circumstances {
  /** What holds the object, if it is no frame. */
  readonly holder: BoardObject | null;
  /** Who has written a note, if everybody may see that. */
  readonly author: string | null;
  readonly votes: string | null;
  /** Whom a figure stands for, or everybody who takes care of the object, as far as names are known. */
  readonly person: string | null;
  /** How a day is written. */
  readonly dayOf: (day: string) => string;
}

/** The account behind a figure, or everybody who takes care of an object. */
export function peopleIn(object: BoardObject): readonly Id[] {
  return object.kind === 'person_figure' ? [object.props.person] : inChargeOf(object);
}

/** A pad belongs to one person, everything else can have several. */
export function inChargeOf(object: BoardObject): readonly Id[] {
  if (object.kind !== 'pad') return assigneesOf(object);
  return object.props.assignee === null ? [] : [object.props.assignee];
}

/** What an object is, apart from its words. Of a hidden note nothing else is told. */
export function aboutObject(
  object: BoardObject,
  { holder, author, votes, person, dayOf }: Circumstances,
  text: Translate,
): string {
  if (object.kind === 'hidden_sheet') return text('kind.hidden_sheet');
  const isPaper = object.kind === 'note' || object.kind === 'card';
  const about = [
    whatIs(object, person, text),
    ...(isPaper ? [colorWord(object.props.color, text), ...labelNamesOf(object)] : []),
    ...(holder === null ? [] : [text('outline.within', { holder: titleOf(holder, text) })]),
    ...(object.props.locked ? [text('selection.locked')] : []),
    ...(object.props.protected ? [text('selection.protected')] : []),
    ...(votes === null ? [] : [votes]),
  ].join(', ');
  const whole = assignedTo(object, withCardState(about, object, dayOf, text), person, text);
  return author === null ? whole : text('board.describe.by', { object: whole, name: author });
}

/** Says of a card whether it is done and when it is due. */
export function withCardState(
  name: string,
  object: BoardObject,
  dayOf: Circumstances['dayOf'],
  text: (
    key: 'board.describe.done' | 'board.describe.due',
    values: Record<string, string>,
  ) => string,
): string {
  if (object.kind !== 'card') return name;
  const { done, due } = object.props;
  const said = done ? text('board.describe.done', { object: name }) : name;
  return due === null ? said : text('board.describe.due', { object: said, date: dayOf(due) });
}

function assignedTo(
  { kind }: BoardObject,
  about: string,
  person: string | null,
  text: Translate,
): string {
  if (person === null || kind === 'person_figure') return about;
  return text('board.describe.assigned', { object: about, name: person });
}

function whatIs(object: BoardObject, person: string | null, text: Translate): string {
  if (object.kind === 'shape') return text(`variant.${object.props.variant}`);
  if (object.kind !== 'person_figure') return text(`kind.${object.kind}`);
  return person === null
    ? text('board.describe.unnamedFigure')
    : text('board.describe.figure', { name: person });
}

/** A short name, to mention the object elsewhere. */
export function titleOf(object: BoardObject, text: Translate): string {
  const words = object.kind === 'hidden_sheet' ? '' : shortText(object);
  return words === '' ? text(`kind.${object.kind}`) : words;
}
