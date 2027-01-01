import type { BoardObject } from '@zukumi/model';
import type { AgendaStep } from '@zukumi/model/service';

/** What a template puts on a board. */
export interface TemplateContent {
  /** From bottom to top. */
  readonly objects: readonly BoardObject[];
  /** They lead to frames among the objects. */
  readonly steps: readonly AgendaStep[];
  /** Whether a note among them may never lead to whoever has written it. */
  readonly hasAnonymous?: boolean;
}
