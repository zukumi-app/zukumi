import type { BoardSummary } from '@zukumi/model/service';
import { pastTime } from '~/format/time';

/** When the person has opened a board, in words. */
export function useVisitText(): (board: Pick<BoardSummary, 'visitedAt'>) => string {
  const text = useText();
  const formats = useFormats();
  return ({ visitedAt }) => {
    if (visitedAt === null) return text('overview.neverOpened');
    const time = pastTime(visitedAt, Date.now(), formats.value);
    switch (time.type) {
      case 'now':
        return text('overview.openedNow');
      case 'relative':
        return text('overview.opened', { time: time.text });
      case 'date':
        return text('overview.openedOn', { date: time.text });
    }
  };
}
