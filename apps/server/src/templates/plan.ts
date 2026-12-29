import type { TemplateGroup, TemplateOffer } from '@zukumi/model/service';
import type { Block } from './blocks/block.ts';

/** Its name, the question it asks and, if there is one, a hint: `name`, `name_ask`, `name_hint`. */
export interface FramePlan {
  readonly name: string;
  /** From top to bottom. The last one takes the room that is left. */
  readonly blocks: readonly Block[];
}

/**
 * What people do in a step. They write for themselves under `write`, and without any names under
 * `write_anonymously`. The text of the first step is called `step_1`.
 */
export interface StepPlan {
  readonly do: 'talk' | 'show' | 'write' | 'write_anonymously' | 'vote';
  /** Name of the frame. */
  readonly in: string;
  readonly minutes: number;
}

export interface TemplatePlan extends Pick<TemplateOffer, 'minutes' | 'people'> {
  readonly group: TemplateGroup;
  /** From left to right. */
  readonly frames: readonly FramePlan[];
  /** Name of the frame that stands for the template in the list, the first one if missing. */
  readonly cover?: string;
  readonly steps: readonly StepPlan[];
}
