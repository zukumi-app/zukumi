import { type Id, type Point, type Rect } from '../base.ts';
import { outerRect, type Lookup } from '../geometry/object-geometry.ts';
import { type BoardObject } from '../objects.ts';
import { isBlank } from '../rich-text.ts';
import { kindProperty, restoration, textProperty } from '../writes.ts';
import { type ObjectEffect, type TransactionRule } from './rule.ts';

interface PartOfBoard {
  readonly rect: Rect;
  /** `null` for a part of the board without a frame. */
  readonly frame: Id | null;
}

/** Only new notes belong to such a round, wherever they lie. */
interface WholeBoard {
  readonly rect: null;
  readonly frame: null;
  /**
   * Notes that nobody has seen lie in rows from here on, because their own places could tell who has
   * written them. `null` for the middle of a board that was empty before the round.
   */
  readonly from: Point | null;
}

/** Where the notes of a round lie. */
export type RoundArea = PartOfBoard | WholeBoard;

/** Sheets stand for notes of single people, so only the server touches them, at any time. */
export const sheetRule: TransactionRule = ({ before, after, isOnlyArranged }) =>
  !isOnlyArranged && [before?.kind, after?.kind].includes('hidden_sheet')
    ? 'locked_by_round'
    : null;

/** The frame of a round stays as it is from the announcement until the notes are shown. */
export function roundFrameRule({ frame }: RoundArea): TransactionRule {
  return ({ object, isOnlyArranged }) =>
    object === frame && !isOnlyArranged ? 'locked_by_round' : null;
}

/**
 * What nobody may do while notes are hidden. New notes come another way, and an open one without text
 * is not filled, wherever it lies. What is open in the area keeps its text. Only the moderator adds
 * other objects there, for everybody to see.
 */
export function roundRule(
  area: RoundArea,
  { mayPlaceOpenly }: { readonly mayPlaceOpenly: boolean },
): TransactionRule {
  return (effect) => {
    const isForbidden =
      becomesNote(effect) ||
      fillsNote(effect) ||
      (!mayPlaceOpenly && isNew(effect) && isInRound(area, effect.after, effect.get)) ||
      (isWrittenIn(effect) &&
        [effect.before, effect.after].some((object) => isInRound(area, object, effect.get)));
    return isForbidden ? 'locked_by_round' : null;
  };
}

/**
 * Until Incognito is turned off, nobody takes a note from the pad of a single person. The note keeps
 * which pad it comes from, and that would name its writer.
 */
export const personalPadRule: TransactionRule = (effect) => {
  const { after, get } = effect;
  if (after?.kind !== 'note' || after.props.pad === null || !isNew(effect)) return null;
  const pad = get(after.props.pad);
  return pad?.kind === 'pad' && pad.props.assignee !== null ? 'locked_by_round' : null;
};

function becomesNote(effect: ObjectEffect): boolean {
  return effect.after?.kind === 'note' && (isNew(effect) || hasChanged(effect, kindProperty));
}

function fillsNote(effect: ObjectEffect): boolean {
  const { before, after } = effect;
  const text = before?.texts.text?.content;
  return after?.kind === 'note' && isWrittenIn(effect) && (text === undefined || isBlank(text));
}

/** Bringing back a deleted object is allowed, because everybody has seen it before. */
function isNew({ before, after }: ObjectEffect): boolean {
  return (
    before === undefined && after !== undefined && !Object.hasOwn(after.changedSeqs, restoration)
  );
}

function isWrittenIn(effect: ObjectEffect): boolean {
  const fields = Object.keys(effect.after?.texts ?? {});
  return fields.some((field) => hasChanged(effect, textProperty(field)));
}

/** For a restored object only what has changed since it came back. */
function hasChanged({ before, after }: ObjectEffect, property: string): boolean {
  const changed = after?.changedSeqs[property];
  if (changed === undefined) return false;
  return before === undefined
    ? changed === after?.changedSeqs[restoration]
    : changed !== before.changedSeqs[property];
}

/** Whether an object belongs to a round because of where it lies. */
export function isInRound(
  { rect, frame }: Pick<RoundArea, 'rect' | 'frame'>,
  object: BoardObject | undefined,
  get: Lookup,
): boolean {
  if (object === undefined || rect === null) return false;
  if (frame !== null && object.props.parent === frame) return true;
  const { x, y, width, height } = outerRect(object, get);
  const [middleX, middleY] = [x + width / 2, y + height / 2];
  return (
    middleX >= rect.x &&
    middleY >= rect.y &&
    middleX <= rect.x + rect.width &&
    middleY <= rect.y + rect.height
  );
}
