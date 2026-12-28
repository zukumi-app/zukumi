import { levels, type Level } from '@zukumi/model/service';

/** Whether something that belongs to a level is shown on the chosen one. */
export const isWithin = (level: Level, chosen: Level): boolean =>
  levels.indexOf(level) <= levels.indexOf(chosen);
