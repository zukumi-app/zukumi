import type { Part } from '../parts.ts';
import type { Mark, Piece, Words } from '../plugin.ts';

/** Without the spaces around it. */
export function trimmed({ start, text }: Part): Part {
  return { start: start + text.length - text.trimStart().length, text: text.trim() };
}

/** A line in which nothing has a meaning. */
export function asWritten({ start, text }: Part): Words {
  return text === '' ? [] : [{ start, end: start + text.length }];
}

/** All that people read of a line or cell. Only signs with a meaning are left out. */
export function piecesIn({ start, text }: Part): Words {
  const pieces: Piece[] = [];
  const marks: Mark[] = [];
  let end = 0;
  for (const { at, length, mark } of [...cutsIn(text), { at: text.length, length: 0 }]) {
    const range = { start: start + end, end: start + at };
    const look = marks.length === 0 ? {} : { marks: [...new Set(marks)] };
    if (at > end) pieces.push({ ...range, ...look });
    if (mark === 'end') marks.pop();
    else if (mark !== undefined) marks.push(mark);
    end = at + length;
  }
  return pieces;
}

/** Signs that are left out. */
interface Cut {
  readonly at: number;
  readonly length: number;
  /** What begins behind them, or that the last one ends before them. */
  readonly mark?: Mark | 'end';
}

/** The same sign once or several times, as far as it has no counterpart yet. */
interface Run {
  readonly sign: string;
  at: number;
  count: number;
}

/** Code, a sign that stands for itself, or signs that can stand around words. */
const signs = /(?<!`)`[^`]+`(?!`)|\\[`*_~[|#>\-+]|\*+|_+|(?<!~)~~(?!~)/g;
const letter = /[\p{L}\p{M}\p{N}]/u;

function cutsIn(text: string): Cut[] {
  const cuts: Cut[] = [];
  const begun: Run[] = [];
  for (const { 0: found, index } of text.matchAll(signs)) {
    const [sign, count] = [found.charAt(0), found.length];
    if (sign === '\\') cuts.push({ at: index, length: 1 });
    else if (sign === '`') {
      cuts.push({ at: index, length: 1, mark: 'code' });
      cuts.push({ at: index + count - 1, length: 1, mark: 'end' });
    } else cuts.push(...marksAt(text, { sign, at: index, count }, begun));
  }
  return cuts.toSorted((a, b) => a.at - b.at);
}

/** Ends what has begun with the same signs, and begins something new with those that are left. */
function marksAt(text: string, run: Run, begun: Run[]): Cut[] {
  // Only two stars or tildes can stand within a word, or names and sums would change.
  const canDivide = run.count > 1 && run.sign !== '_';
  const isEdge = (within: string, outside: string): boolean =>
    within.trim() !== '' && (canDivide || !letter.test(outside));
  const [before, behind] = [text.charAt(run.at - 1), text.charAt(run.at + run.count)];
  const cuts = isEdge(before, behind) ? endsAt(run, begun) : [];
  if (isEdge(behind, before) && run.count > 0) begun.push(run);
  return cuts;
}

/** Finds the counterparts of a run. Whatever has begun between them has none. */
function endsAt(run: Run, begun: Run[]): Cut[] {
  const cuts: Cut[] = [];
  for (;;) {
    const place = begun.findLastIndex((each) => inCommon(each, run) > 0);
    const first = begun[place];
    if (first === undefined) return cuts;
    const length = inCommon(first, run);
    first.count -= length;
    run.count -= length;
    cuts.push({ at: first.at + first.count, length, mark: markOf(run.sign, length) });
    cuts.push({ at: run.at, length, mark: 'end' });
    run.at += length;
    begun.length = first.count === 0 ? place : place + 1;
  }
}

/** Two signs or one. A single one is never half of two. */
function inCommon(a: Run, b: Run): number {
  if (a.sign !== b.sign) return 0;
  if (a.count > 1 && b.count > 1) return 2;
  return a.count % 2 === 1 && b.count % 2 === 1 ? 1 : 0;
}

function markOf(sign: string, length: number): Mark {
  if (sign === '~') return 'strike';
  return length === 2 ? 'bold' : 'italic';
}
