import { fillLevel, type BoardUsage, type Usage } from '@zukumi/model/service';

const kinds = ['objects', 'megabytes', 'organization'] as const;

export interface QuotaWarning {
  readonly kind: (typeof kinds)[number];
  readonly level: Exclude<BoardUsage['organization'], 'free'>;
  /** Missing for the organisation, whose sum is not everybody's business. */
  readonly usage: Usage | null;
}

/** One warning at a time, and what is full before what will be. */
export function warningFor(board: BoardUsage): QuotaWarning | null {
  const levels = {
    objects: fillLevel(board.objects),
    megabytes: fillLevel(board.megabytes),
    organization: board.organization,
  };
  for (const level of ['full', 'nearly_full'] as const) {
    const kind = kinds.find((candidate) => levels[candidate] === level);
    if (kind !== undefined) {
      return { kind, level, usage: kind === 'organization' ? null : board[kind] };
    }
  }
  return null;
}
