import { isFree } from '../keyboard/free-focus';
import { untilLoaded } from '../loading/retry';
import { EarlyWriting } from './early-writing';
import type { WritingContext } from './writing-context';
import type {
  OpenField,
  WritingDeskOptions,
  WrittenSession,
  WritingBoard,
} from './writing-contract';
import type { WritingHandover } from './writing-handover';
import type { WritingInvitation } from './writing-invitation';
import type { WritingStarts } from './writing-starts';

export interface WritingParts {
  readonly starts: WritingStarts;
  readonly invitation: WritingInvitation;
}

/** Makes writing possible on a board that has just opened, first in a plain field, then in the full one. */
export function preparation(
  context: WritingContext,
  parts: WritingParts,
): (opened: WritingBoard) => Promise<void> {
  const { surroundings } = context;
  /** Loaded after the first picture. The canvas is of use without it, and a plain field takes its place. */
  const loadField = untilLoaded(
    () =>
      Promise.all([import('./writing-desk'), import('./text-field'), import('./writing-handover')]),
    surroundings.askAgain,
  );

  let handover: WritingHandover | null = null;
  // Before the full field is there, nobody could take anything over.
  const composed = (): void => handover?.handOver();

  return async (opened) => {
    context.desk = opened;
    const { session, engine } = opened;
    const parent = surroundings.parent.value;
    if (session === null || parent === null) {
      surroundings.earlyKeys.close();
      return;
    }
    const isElsewhere = !isFree(document.activeElement);
    const early = earlyWriting(context, composed, { engine, parent });
    context.early = early;
    context.begun = surroundings.begun.read();
    beginFirst(context, parts, session);
    if (isElsewhere) surroundings.earlyKeys.close();
    else void surroundings.earlyKeys.replay();

    const [{ WritingDesk }, { openTextField }, { WritingHandover: Handover }] = await loadField();
    // The board has closed meanwhile, and what was typed waits for the next time.
    if (context.early !== early) return;
    const openIn =
      (element: HTMLElement): OpenField =>
      (options) =>
        openTextField({ ...options, parent: element });
    context.openIn = openIn;
    context.writing = new WritingDesk({
      engine,
      session,
      openField: openIn(parent),
      ...answersOf(context),
    });
    handover = new Handover(context, parts.starts);
    handover.goOnWithBegun();
    handover.handOver();
  };
}

function earlyWriting(
  { surroundings, object }: WritingContext,
  composed: () => void,
  { engine, parent }: { engine: WritingBoard['engine']; parent: HTMLElement },
): EarlyWriting {
  return new EarlyWriting({
    engine,
    parent,
    labelFor: (target) => surroundings.nameOf(target),
    changed: (target) => {
      object.value = target?.id ?? null;
    },
    composed,
    full: () => {
      surroundings.full();
    },
  });
}

/** Begins where the person has already asked to, or invites them to an empty board. */
function beginFirst(
  context: WritingContext,
  { starts, invitation }: WritingParts,
  session: WrittenSession,
): void {
  const { wish, begun, surroundings } = context;
  const carried = surroundings.takeCarried();
  carried?.openOn(context, invitation);
  if (wish !== null) starts.begin(wish);
  else if (
    carried === null &&
    surroundings.mayEdit.value &&
    session.isUntouched &&
    begun.length === 0
  )
    invitation.lay();
  context.wish = null;
}

/** What the full field asks the page and tells it. */
function answersOf({
  surroundings,
  object,
  format,
}: WritingContext): Omit<WritingDeskOptions, 'engine' | 'session' | 'openField'> {
  return {
    labelFor: (target) => surroundings.nameOf(target),
    isFixed: (target) => surroundings.isFixed(target),
    staysEmpty: (target) => surroundings.staysEmpty(target),
    changed: (target) => {
      object.value = target;
    },
    formatted: (next) => {
      format.value = next;
    },
    checked: (isDone) => {
      surroundings.checked(isDone);
    },
    asked: (wish) => {
      surroundings.asked(wish);
    },
    full: () => {
      surroundings.full();
    },
    interrupted: () => {
      surroundings.interrupted();
    },
    added: (operations) => {
      surroundings.added(operations);
    },
  };
}
