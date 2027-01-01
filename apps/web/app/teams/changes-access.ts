import type { PlacePreview } from '@zukumi/model/service';

/** Whether a move gives anybody access, takes it away or changes what they may do. */
export function changesAccess({ gainCount, loseCount, shifts = [] }: PlacePreview): boolean {
  return gainCount + loseCount + shifts.length > 0;
}
