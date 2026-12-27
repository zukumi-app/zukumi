import type { RejectReason } from '@zukumi/model';
import type { TextKey } from '~/composables/useText';

/** Says why the server has refused a change. Faults that nobody can act on share one text. */
const reasons = {
  forbidden: 'saving.rejected.forbidden',
  limit_reached: 'saving.rejected.limit_reached',
  protected: 'saving.rejected.protected',
  locked_by_round: 'saving.rejected.locked_by_round',
  invalid: 'saving.rejected.other',
  id_taken: 'saving.rejected.other',
  text_base_missing: 'saving.rejected.other',
} as const satisfies Record<RejectReason, TextKey>;

export function rejectionReason(reason: RejectReason): TextKey {
  return reasons[reason];
}
