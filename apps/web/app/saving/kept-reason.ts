import type { TextKey } from '~/composables/useText';
import type { StoredText } from '~/connection/queue-storage';

/** Says why a text is not on the board. Faults that nobody can act on share one text. */
const reasons = {
  deleted: 'saving.cause.deleted',
  text_replaced: 'saving.cause.text_replaced',
  changed: 'saving.cause.changed',
  forbidden: 'saving.cause.forbidden',
  limit_reached: 'saving.cause.limit_reached',
  invalid: 'saving.cause.technical',
  id_taken: 'saving.cause.technical',
  text_base_missing: 'saving.cause.technical',
  protected: 'saving.cause.protected',
  locked_by_round: 'saving.cause.locked_by_round',
  too_late: 'saving.cause.too_late',
} as const satisfies Record<StoredText['cause'], TextKey>;

export function keptReason({
  cause,
  wasUnnamed,
}: Pick<StoredText, 'cause' | 'wasUnnamed'>): TextKey {
  return wasUnnamed === true ? 'saving.cause.unnamed' : reasons[cause];
}
