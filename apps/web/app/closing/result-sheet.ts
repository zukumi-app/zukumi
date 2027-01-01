import {
  assigneesOf,
  isBlank,
  isVeiled,
  plainText,
  type AnyPaper,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectOf,
} from '@zukumi/model';
import type { VoteInfo } from '@zukumi/model/service';
import { placedSheetsOn } from './placed-sheet';
import { summaryOf, type Summary } from './summary';

type Paper = BoardObject & (ObjectOf<'note'> | ObjectOf<'card'>);

interface ChosenNote {
  readonly id: Id;
  readonly text: string;
  readonly color: AnyPaper;
  readonly votes: number;
}

interface NextStep {
  readonly id: Id;
  readonly text: string;
  readonly assignees: readonly Id[];
  /** Day as YYYY-MM-DD. */
  readonly due: string | null;
}

/** What somebody has to know who was not there. */
export interface ResultSheet {
  /** What people have voted on, `null` without a vote. */
  readonly question: string | null;
  /** How many have voted, `null` without a vote. */
  readonly voters: number | null;
  /** Where the vote took place, `null` for the whole board. */
  readonly frame: { readonly title: string; readonly notes: number } | null;
  /** How many notes say something. */
  readonly notes: number;
  /** Most votes first. */
  readonly chosen: readonly ChosenNote[];
  /** How many more have a place among the first ones, but no room. */
  readonly moreChosen: number;
  /** What is still open, the earliest day first. */
  readonly steps: readonly NextStep[];
  readonly moreSteps: number;
  /** What was collected, without earlier sheets. Empty if the votes already tell what counts. */
  readonly frames: Summary['frames'];
  readonly moreFrames: number;
}

export interface SheetSource {
  readonly view: DocumentView;
  /** The last one, open or closed. */
  readonly vote: VoteInfo | null;
  /** Whether only the person sees the object. */
  readonly isHidden: (object: Id) => boolean;
}

const lastPlace = 3;
const most = { chosen: 6, steps: 20, frames: 50 } as const;

/** Only what everybody on the board can see. */
export function resultSheetOf({ view, vote, isHidden }: SheetSource): ResultSheet {
  const open = openView(view, isHidden);
  const closed = closedVote(open, vote);
  const papers = [...open.ids()].flatMap((id) => paperIn(open, id) ?? []);
  const { ranking, frames } = summaryOf(open, closed?.votes ?? new Map());
  const chosen = ranking.flatMap(({ id, votes }) => {
    const paper = paperIn(open, id);
    return paper === null ? [] : [{ id, text: textOf(paper), color: paper.props.color, votes }];
  });
  const best = bestOf(chosen);
  // With a result of the vote, it already tells what counts.
  const collected = best.length > 0 ? [] : collectedIn(open, frames);
  const steps = papers.flatMap(stepOf).toSorted(byDay);
  return {
    question: closed?.question ?? null,
    voters: closed?.voters ?? null,
    frame: frameOf(open, papers, closed?.frame ?? null),
    notes: papers.filter(isNote).length,
    chosen: best.slice(0, most.chosen),
    moreChosen: Math.max(0, best.length - most.chosen),
    steps: steps.slice(0, most.steps),
    moreSteps: Math.max(0, steps.length - most.steps),
    frames: collected.slice(0, most.frames),
    moreFrames: Math.max(0, collected.length - most.frames),
  };
}

export function isEmptySheet({ chosen, steps, frames }: ResultSheet): boolean {
  return chosen.length + steps.length + frames.length === 0;
}

/** The board without what is hidden from others, and without what stands for it. */
function openView(view: DocumentView, isHidden: (object: Id) => boolean): DocumentView {
  const isOpen = (object: BoardObject | undefined): boolean => {
    if (object === undefined) return true;
    if (object.kind === 'hidden_sheet' || isVeiled(object) || isHidden(object.id)) return false;
    const { parent } = object.props;
    return parent === null || isOpen(view.get(parent));
  };
  const ids = new Set([...view.ids()].filter((id) => isOpen(view.get(id))));
  return {
    size: ids.size,
    get: (id) => (ids.has(id) ? view.get(id) : undefined),
    ids: () => ids.values(),
  };
}

interface ClosedVote extends Pick<VoteInfo, 'question' | 'frame'> {
  readonly voters: number;
  readonly votes: ReadonlyMap<Id, number>;
}

/** Nothing about a vote in a frame others cannot see, because its question could tell what is in there. */
function closedVote(open: DocumentView, vote: VoteInfo | null): ClosedVote | null {
  if (vote === null || vote.result === null) return null;
  const { question, frame, result } = vote;
  if (frame !== null && open.get(frame) === undefined) return null;
  const votes = new Map(result.ranking.map((ranked) => [ranked.object, ranked.votes]));
  return { question, frame, voters: result.voters, votes };
}

/** Frames with something in them that are no sheets themselves. */
function collectedIn(view: DocumentView, frames: Summary['frames']): Summary['frames'] {
  const sheets = placedSheetsOn(view);
  return frames.filter(({ id, texts }) => texts > 0 && !sheets.has(id));
}

/** Whoever shares the last place belongs to them. */
function bestOf(chosen: readonly ChosenNote[]): ChosenNote[] {
  const enough = chosen[lastPlace - 1]?.votes ?? 0;
  return chosen.filter(({ votes }) => votes >= enough);
}

const isNote = ({ kind }: BoardObject): boolean => kind === 'note';

/** A note or card that says something. */
function paperIn(view: DocumentView, id: Id): Paper | null {
  const object = view.get(id);
  if (object?.kind !== 'note' && object?.kind !== 'card') return null;
  const content = object.texts['text']?.content;
  return content === undefined || isBlank(content) ? null : object;
}

function textOf({ texts }: BoardObject): string {
  const content = texts['text']?.content;
  return content === undefined ? '' : plainText(content).replaceAll(/\s+/g, ' ').trim();
}

/** Every card that is not done, and every note somebody takes care of. */
function stepOf(paper: Paper): NextStep[] {
  const assignees = assigneesOf(paper);
  const step = { id: paper.id, text: textOf(paper), assignees };
  if (paper.kind === 'card') {
    return paper.props.done ? [] : [{ ...step, due: paper.props.due }];
  }
  return assignees.length === 0 ? [] : [{ ...step, due: null }];
}

/** Whatever has no day comes last. */
function byDay(a: NextStep, b: NextStep): number {
  if (a.due === b.due) return 0;
  if (a.due === null || b.due === null) return a.due === null ? 1 : -1;
  return a.due < b.due ? -1 : 1;
}

function frameOf(
  view: DocumentView,
  papers: readonly Paper[],
  id: Id | null,
): ResultSheet['frame'] {
  const frame = id === null ? undefined : view.get(id);
  if (frame === undefined || textOf(frame) === '') return null;
  const isWithin = ({ props }: BoardObject): boolean => {
    const holder = props.parent === null ? undefined : view.get(props.parent);
    return holder !== undefined && (holder.id === frame.id || isWithin(holder));
  };
  const notes = papers.filter((paper) => isNote(paper) && isWithin(paper)).length;
  return notes === 0 ? null : { title: textOf(frame), notes };
}
