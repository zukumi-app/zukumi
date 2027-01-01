import type { AnyPaper, Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import type { TextKey } from '~/composables/useText';
import type { ResultSheet } from './result-sheet';

export interface NamedPerson {
  readonly name: string;
  readonly color: PersonRef['color'];
  /** Id of their picture, only for the preview. */
  readonly picture: Id | null;
}

export interface WordsForStep {
  readonly id: Id;
  readonly text: string;
  /** In charge, `null` for nobody and while nobody may be named. */
  /** As far as their names are known. */
  readonly people: readonly (NamedPerson & { readonly id: Id })[];
  /** Says that nobody is in charge, otherwise empty. */
  readonly nobody: string;
  readonly due: string;
}

/** The sheet in the language of the person. Preview, copy and board all show the same words. */
export interface SheetWords {
  readonly title: string;
  readonly topic: string;
  /** Day and numbers, in one line. */
  readonly facts: string;
  readonly chosen: {
    readonly heading: string;
    readonly notes: readonly {
      readonly id: Id;
      readonly text: string;
      readonly color: AnyPaper;
      readonly votes: string;
    }[];
    readonly more: string;
  };
  readonly steps: {
    readonly heading: string;
    readonly items: readonly WordsForStep[];
    readonly more: string;
  };
  readonly frames: {
    readonly heading: string;
    readonly lines: readonly { readonly id: Id; readonly line: string }[];
    readonly more: string;
  };
  /** Where everything else can be found, or empty. */
  readonly closing: string;
}

export interface SheetLanguage {
  readonly text: (key: TextKey, values?: Record<string, string | number>) => string;
  /** Writes a day as people there do. */
  readonly day: (day: Date, timeZone?: 'UTC') => string;
}

interface Occasion {
  readonly board: string;
  readonly today: Date;
  /** Nobody while nobody may be named. */
  readonly people: ReadonlyMap<Id, NamedPerson>;
}

export function wordsOf(
  sheet: ResultSheet,
  language: SheetLanguage,
  { board, today, people }: Occasion,
): SheetWords {
  const { text } = language;
  const { frame, moreChosen, moreSteps, moreFrames } = sheet;
  return {
    title: text('closing.sheet.title'),
    topic: sheet.question ?? board,
    facts: factsOf(sheet, language, today),
    chosen: {
      heading: text('closing.sheet.chosen'),
      notes: sheet.chosen.map(({ votes, ...note }) => ({
        ...note,
        votes: text('vote.count', { count: votes }),
      })),
      more: moreChosen === 0 ? '' : text('closing.sheet.moreChosen', { count: moreChosen }),
    },
    steps: {
      heading: text('closing.sheet.steps'),
      items: sheet.steps.map((step) => wordsForStep(step, language, people)),
      more: moreSteps === 0 ? '' : text('closing.sheet.moreSteps', { count: moreSteps }),
    },
    frames: {
      heading: text('closing.sheet.frames'),
      lines: sheet.frames.map(({ id, title, texts }, index) => ({
        id,
        line: text('closing.frame', {
          title: title === '' ? text('exporting.untitled', { number: index + 1 }) : title,
          count: texts,
        }),
      })),
      more: moreFrames === 0 ? '' : text('closing.sheet.moreFrames', { count: moreFrames }),
    },
    closing:
      frame === null ? '' : text('closing.sheet.where', { count: frame.notes, frame: frame.title }),
  };
}

function factsOf(
  { notes, voters }: ResultSheet,
  { text, day }: SheetLanguage,
  today: Date,
): string {
  const counts = [
    ...(notes === 0 ? [] : [text('closing.sheet.notes', { count: notes })]),
    ...(voters === null ? [] : [text('closing.sheet.voters', { count: voters })]),
  ];
  return [day(today), ...(counts.length === 0 ? [] : [counts.join(', ')])].join(' · ');
}

function wordsForStep(
  { id, text: task, assignees, due }: ResultSheet['steps'][number],
  { text, day }: SheetLanguage,
  people: Occasion['people'],
): WordsForStep {
  return {
    id,
    text: task,
    people: assignees.flatMap((account) => {
      const person = people.get(account);
      return person === undefined ? [] : [{ id: account, ...person }];
    }),
    // Somebody whose name is not known here is still somebody.
    nobody: assignees.length === 0 ? text('closing.sheet.nobody') : '',
    due:
      due === null
        ? text('closing.sheet.noDay')
        : text('closing.sheet.due', { due: day(new Date(due), 'UTC') }),
  };
}

/** Who takes care of it and until when, as far as it is known. */
export function detailsOf({ people, nobody, due }: WordsForStep): string[] {
  const names = people.map(({ name }) => name).join(', ');
  return [names, nobody, due].filter((part) => part !== '');
}
