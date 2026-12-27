import { levels, type Level } from '@zukumi/model';

/** Whether something that belongs to a level is shown on the chosen one. */
export const isWithin = (level: Level, chosen: Level) =>
  levels.indexOf(level) <= levels.indexOf(chosen);
