import { existing } from './apply-entry.ts';
import { arrangedOrders } from './arrange.ts';
import { save, type Draft } from './draft.ts';
import { withArrangedLayer } from './object-changes.ts';

/** Makes room between layers that have become too close. */
export function arrangeLayers(draft: Draft): void {
  if (draft.layered.size === 0) return;
  for (const [id, order] of arrangedOrders([...draft.objects.values()], draft.layered)) {
    draft.objects.set(id, withArrangedLayer(existing(draft.objects, id), order, draft.seq));
    save(draft, { op: 'arrange', object: id, order });
  }
}
