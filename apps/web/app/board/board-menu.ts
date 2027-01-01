import { can, isGuest, type Id, type PersonRole, type Right } from '@zukumi/model';
import type { BoardDetails } from '@zukumi/model/service';
import { isExportOffered } from '../exporting/offered';
import { mayCopy } from '../overview/may-copy';
import { moveRange } from '../teams/place-choices';
import { mayKeepAsTemplate } from '../templates/may-keep';
import type { MoreAction, OwnAction } from './more-action';

export type MenuAction = MoreAction | OwnAction;
export type Submenu = 'board' | 'files' | 'past' | 'view';

export interface BoardSubmenu {
  readonly submenu: Submenu;
  /** Separated by lines. */
  readonly parts: readonly (readonly MenuAction[])[];
}

export type BoardMenuEntry = MenuAction | BoardSubmenu;

export interface BoardMenuContext {
  readonly board: Pick<BoardDetails, 'exportRight' | 'isVisit' | 'place' | 'startView'>;
  readonly right: Right;
  readonly role: PersonRole;
  readonly person: Id;
  readonly mayShare: boolean;
  /** `null` where there are no comments. */
  readonly unread: number | null;
  /** How much the header has room for. What stands there is missing here. */
  readonly header: 'narrow' | 'medium' | 'wide';
  /** Phones know no full screen for pages. */
  readonly canFillScreen: boolean;
  /** Whether people use their fingers, so that there may be no keyboard to call something with. */
  readonly isTouch: boolean;
}

type Offers = Readonly<Partial<Record<MenuAction, boolean>>>;

function offersFor(context: BoardMenuContext): Offers {
  const { board, right, role, person, mayShare, unread, header, canFillScreen, isTouch } = context;
  const isNarrow = header === 'narrow';
  const mayChange = can(right, 'change_settings');
  const mayTake = isExportOffered(right, board);
  const hasAccount = !isGuest(role);
  const hasComments = unread !== null;
  const seesPast = can(right, 'see_history') && !board.isVisit;
  return {
    comments: isNarrow && hasComments,
    people: isNarrow,
    share: isNarrow && mayShare,
    search: header !== 'wide',
    outline: header !== 'wide',

    new: hasAccount,
    duplicate: mayCopy({ ...board, right }),
    move: moveRange({ ...board, right }, { person, managesTeam: false }) !== null,
    favorite: role !== 'link_guest' && !board.isVisit,
    details: hasAccount,
    // Everybody may know what applies here.
    settings: true,

    start: mayChange,
    no_start: mayChange && board.startView !== null,
    show_comments: hasComments,
    pointers: true,
    grid: can(right, 'edit_objects'),
    full_screen: canFillScreen,

    versions: seesPast,
    deleted: seesPast,
    events: hasAccount,

    export: mayTake,
    print: mayTake,
    file: mayTake,
    template: mayKeepAsTemplate(board, right),

    commands: isTouch,
    my_space: true,
    help: true,
  };
}

const outline: readonly (readonly BoardMenuEntry[])[] = [
  ['comments', 'search', 'outline', 'people', 'share'],
  [
    {
      submenu: 'board',
      parts: [['new', 'duplicate', 'move'], ['favorite', 'details'], ['settings']],
    },
    {
      submenu: 'view',
      parts: [['start', 'no_start'], ['show_comments', 'pointers', 'grid'], ['full_screen']],
    },
    { submenu: 'past', parts: [['versions', 'deleted', 'events']] },
    {
      submenu: 'files',
      parts: [
        ['export', 'print'],
        ['file', 'template'],
      ],
    },
  ],
  ['commands', 'my_space', 'help'],
];

const hasContent = ({ length }: { readonly length: number }) => length > 0;

/** Sections of the menu of the board, with only what the person may do. */
export function boardMenu(context: BoardMenuContext): BoardMenuEntry[][] {
  const offers = offersFor(context);
  const isOffered = (action: MenuAction) => offers[action] === true;

  return outline
    .map((section) =>
      section.flatMap((entry): BoardMenuEntry[] => {
        if (typeof entry === 'string') return isOffered(entry) ? [entry] : [];
        const parts = entry.parts.map((part) => part.filter(isOffered)).filter(hasContent);
        const [only, ...others] = parts.flat();
        if (only === undefined) return [];
        // Nobody should open a menu for a single entry.
        return others.length === 0 ? [only] : [{ submenu: entry.submenu, parts }];
      }),
    )
    .filter(hasContent);
}
