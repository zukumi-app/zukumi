import { isNowhere } from '../keyboard/free-focus';
import type { WritingContext } from './writing-context';
import type { WritingStarts } from './writing-starts';
import type { Writing } from './writing-surroundings';

type OpeningCommands = Pick<Writing, 'write' | 'writeAt' | 'end' | 'takeBack' | 'leave'>;
type FieldCommands = Pick<
  Writing,
  | 'run'
  | 'check'
  | 'insert'
  | 'refocus'
  | 'regainFocus'
  | 'revertText'
  | 'moveOn'
  | 'next'
  | 'save'
  | 'beginStep'
  | 'close'
>;

/** Where writing begins and ends, also while the full field is still loading. */
export function openingCommands(context: WritingContext, starts: WritingStarts): OpeningCommands {
  return {
    write: (intent) => {
      if (context.desk === null) context.wish = intent;
      else starts.begin(intent);
    },
    writeAt: (object, field, host) => {
      starts.begin({ type: 'write', object, field, draft: false, caret: 'end' }, false, host);
    },
    end: () => {
      context.wish = null;
      context.early?.leave();
      context.writing?.end();
    },
    takeBack: () => {
      const { wish, desk, early, writing } = context;
      const hadWish = wish !== null;
      if (wish?.draft === true) desk?.engine.setDraft(null);
      context.wish = null;
      if (early !== null) return early.takeBack() || hadWish;
      writing?.end();
      return hadWish;
    },
    leave: () => {
      context.early?.leave();
      context.writing?.press('leave');
    },
  };
}

/** What happens in the open field. */
export function fieldCommands(context: WritingContext): FieldCommands {
  function keepEarly(): void {
    const { early, begun, handed, surroundings } = context;
    if (early !== null) surroundings.begun.write([...handed, ...begun, ...early.begun]);
  }

  return {
    run: (command) => {
      context.writing?.run(command);
    },
    check: (item) => {
      context.writing?.check(item);
    },
    insert: (text) => {
      context.writing?.insert(text);
    },
    refocus: () => {
      (context.early ?? context.writing)?.refocus();
    },
    regainFocus: () => {
      const { early, writing } = context;
      const isOpen = early === null ? writing?.isWriting === true : early.isOpen;
      if (!isOpen || !isNowhere(document.activeElement)) return false;
      (early ?? writing)?.refocus();
      return !isNowhere(document.activeElement);
    },
    revertText: (phase, direction) => {
      context.writing?.revertPhase(phase, direction);
    },
    moveOn: (own) => context.writing?.moveOn(own) ?? false,
    next: () => {
      context.writing?.press('next_right');
    },
    save: () => {
      context.writing?.save();
      keepEarly();
    },
    beginStep: () => {
      context.writing?.beginStep();
    },
    close: () => {
      keepEarly();
      context.early?.close();
      context.early = null;
      context.writing?.stop();
    },
  };
}

/** The next character belongs to the chosen object, if a field waits for it. */
export function waitingCommands(
  context: WritingContext,
  starts: WritingStarts,
): Pick<Writing, 'isReady' | 'resume'> {
  return {
    isReady: () => {
      const { writing } = context;
      return writing !== null && writing.object !== null && !writing.isWriting;
    },
    resume: () => {
      const { writing, candidate } = context;
      if (writing === null || writing.isWriting) return;
      if (writing.object === null) starts.waitIn(candidate.value);
      else writing.resume();
    },
  };
}
