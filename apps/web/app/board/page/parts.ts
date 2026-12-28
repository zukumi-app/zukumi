import type { LaterParts } from '~/loading/use-later-parts';
import WorkshopButton from '~/workshop/WorkshopButton.vue';
import type CommentCardType from '~/comments/CommentCard.vue';
import type PagePanelType from './PagePanel.vue';
import type PageStripType from './PageStrip.vue';
import type PageDialogsType from './PageDialogs.vue';
import type RoundBarType from '~/rounds/RoundBar.vue';
import type WorkshopMenuType from '~/workshop/WorkshopMenu.vue';
import type BoardEndedType from '~/board/BoardEnded.vue';
import type VersionViewType from '~/versions/VersionView.vue';
import type GiveReasonType from '~/access/GiveReason.vue';
import type AskForAccessType from '~/access/AskForAccess.vue';

/** What nobody needs for the first click, in the order in which people come to need it. */
export interface PageParts {
  readonly NewCommentCard: typeof CommentCardType;
  readonly ThreadCard: typeof CommentCardType;
  readonly PagePanel: typeof PagePanelType;
  readonly PageStrip: typeof PageStripType;
  readonly RoundBar: typeof RoundBarType;
  readonly PageDialogs: typeof PageDialogsType;
  readonly WorkshopMenu: typeof WorkshopMenuType;
  readonly BoardEnded: typeof BoardEndedType;
  readonly VersionView: typeof VersionViewType;
  readonly GiveReason: typeof GiveReasonType;
  readonly AskForAccess: typeof AskForAccessType;
}

export function pageParts(
  { part, partWithField, rarePart }: LaterParts,
  wantMenu: () => void,
): PageParts {
  const withTexts = useAreaLoader();
  const loadCommentCard = () => import('~/comments/CommentCard.vue');
  return {
    NewCommentCard: partWithField(loadCommentCard, { keepsText: true }),
    ThreadCard: part(loadCommentCard),
    PagePanel: part(() => import('./PagePanel.vue')),
    PageStrip: part(() => import('./PageStrip.vue')),
    RoundBar: part(() => import('~/rounds/RoundBar.vue')),
    PageDialogs: part(() => import('./PageDialogs.vue')),
    WorkshopMenu: part(
      () => import('~/workshop/WorkshopMenu.vue'),
      () => h(WorkshopButton, { onClick: wantMenu }),
    ),
    BoardEnded: part(() => import('~/board/BoardEnded.vue')),
    VersionView: rarePart(withTexts(['history'], () => import('~/versions/VersionView.vue'))),
    GiveReason: rarePart(withTexts(['sharing'], () => import('~/access/GiveReason.vue'))),
    AskForAccess: rarePart(withTexts(['sharing'], () => import('~/access/AskForAccess.vue'))),
  };
}
