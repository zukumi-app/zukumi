import type { Level } from '@zukumi/model/service';
import { isWithin } from './level';

/**
 * The only list of what the bars leave out on lower levels. Whatever is not in it is there on every
 * level, and so are all tools and commands.
 */
export const optionLevels = {
  /** Any colour and any text size instead of only the usual ones. */
  freeChoice: 'advanced',
  opacity: 'advanced',
  lineWidth: 'advanced',
  lineStyle: 'advanced',
  /** Whether connectors go around objects and jump over other lines. */
  lineHabits: 'advanced',
  textAlignment: 'advanced',
  /** Underlined and struck through. */
  textLines: 'advanced',
  captionDirection: 'advanced',
  frameLook: 'advanced',
  /** One side of a frame instead of all. */
  frameSides: 'expert',
  /** Edges that are more than a plain or a dashed line. */
  playfulEdges: 'expert',
  /** Styles of lines beyond solid, dashed and dotted. */
  rareLines: 'expert',
} as const satisfies Readonly<Record<string, Level>>;

export type BarOption = keyof typeof optionLevels;

/** Whether a bar shows an option. What an object already has is never hidden. */
export const isOffered = (option: BarOption, level: Level, isInUse = false): boolean =>
  isInUse || isWithin(optionLevels[option], level);
