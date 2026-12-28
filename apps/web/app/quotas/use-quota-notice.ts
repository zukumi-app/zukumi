import type { Id } from '@zukumi/model';
import { showNotice } from '~/notice/notices';
import type { QuotaWarning } from './warning';

/** Warns people who can do something about it, before the board or the organisation is full. */
export function useQuotaNotice(): (board: Id) => Promise<void> {
  const text = useText();
  const formats = useFormats();
  return async (board) => {
    // Nobody waits for the warning. When it matters, the server refuses and says why.
    const warning = await loadWarning(board).catch(() => null);
    if (warning === null) return;
    const numbers = new Intl.NumberFormat(formats.value, { maximumFractionDigits: 0 });
    showNotice({
      text: text(`quota.${warning.kind}.${warning.level}`, {
        used: numbers.format(warning.usage?.used ?? 0),
        limit: numbers.format(warning.usage?.limit ?? 0),
      }),
    });
  };
}

async function loadWarning(board: Id): Promise<QuotaWarning | null> {
  const [{ loadBoardUsage }, { warningFor }] = await Promise.all([
    import('./routes'),
    import('./warning'),
  ]);
  return warningFor(await loadBoardUsage(board));
}
