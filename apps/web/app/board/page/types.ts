import type { MoreAction } from '~/board/more-action';
import type { BoardLookups, BoardShown } from '~/board/view/types';
import type { CommentedBoard } from '~/comments/board-comments';
import type { BoardHandle } from '~/follow/gathering';

/** What the page can ask of the open board. */
export type PageBoard = BoardHandle & CommentedBoard & BoardShown & BoardLookups;

/** What stands beside the board, at most one at a time. */
export type Panel =
  | 'comments'
  | 'deleted'
  | 'events'
  | 'frames'
  | 'outline'
  | 'people'
  | 'plan'
  | 'reports'
  | 'speaker'
  | 'turns'
  | 'versions';

export type PanelAction = Extract<
  MoreAction,
  Panel & ('comments' | 'deleted' | 'events' | 'people' | 'versions')
>;
export type MenuAction = Exclude<MoreAction, PanelAction | 'details' | 'duplicate' | 'move'>;
