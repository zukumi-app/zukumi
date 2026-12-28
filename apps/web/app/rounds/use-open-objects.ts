import type { Tool } from '@zukumi/engine';
import type { Id } from '@zukumi/model';
import { watch } from 'vue';
import type { RoundMoment } from './round-moment';

/** These add nothing that others see during a round. */
const withoutTrace: ReadonlySet<Tool> = new Set([
  'select',
  'hand',
  'comment',
  'eraser',
  'room',
  'laser',
  'note',
]);

export interface OpenObjectPorts {
  moment: () => RoundMoment | null;
  tool: () => Tool | null;
  /** Says that everybody sees everything but notes at once. */
  tell: () => void;
}

export function isHiding(moment: RoundMoment | null): moment is RoundMoment {
  return moment !== null && moment.phase !== 'announced';
}

/** Tells the person once in every round, at the latest with the first object. */
export function useOpenObjects({ moment, tool, tell }: OpenObjectPorts): { added: () => void } {
  let toldIn: Id | null = null;

  function added(): void {
    const now = moment();
    if (!isHiding(now) || toldIn === now.round.id) return;
    toldIn = now.round.id;
    tell();
  }

  watch([tool, () => isHiding(moment())], ([chosen, isHidden]) => {
    if (isHidden && chosen !== null && !withoutTrace.has(chosen)) added();
  });

  return { added };
}
