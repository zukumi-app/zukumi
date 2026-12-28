import { moreTeamSigns, type MoreTeamSign, type TeamLook } from '@zukumi/model/service';
import { shallowRef } from 'vue';
import { lettersOf } from './letters';
import { signPaths } from './signs';

/** What stands on the colour of a team. */
export type MarkSign =
  | { readonly type: 'path'; readonly path: string; readonly grid: 20 | 24 }
  | { readonly type: 'letters'; readonly letters: string };

const more = shallowRef<Readonly<Record<MoreTeamSign, string>> | null>(null);
let loading: Promise<void> | null = null;

export function loadMoreSigns(): Promise<void> {
  loading ??= import('./more-signs').then(
    ({ moreSignPaths }) => {
      more.value = moreSignPaths;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** Letters also stand for a sign that a newer version offers. */
export function markSignOf({
  name = '',
  sign,
  icon,
}: Pick<TeamLook, 'sign' | 'icon'> & { readonly name?: string }): MarkSign {
  if (icon === undefined) return { type: 'path', path: signPaths[sign], grid: 20 };
  const known = moreTeamSigns.find((candidate) => candidate === icon);
  if (known === undefined) return { type: 'letters', letters: lettersOf(name) };
  // Empty for the moment until it has loaded. The next one that is missing tries again.
  if (more.value === null) void loadMoreSigns().catch(() => undefined);
  return { type: 'path', path: more.value?.[known] ?? '', grid: 24 };
}
