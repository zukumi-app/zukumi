/** What the menu of the board leaves to the page. Everything else it does itself. */
export type MoreAction =
  | 'commands'
  | 'comments'
  | 'deleted'
  | 'details'
  | 'duplicate'
  | 'events'
  | 'export'
  | 'favorite'
  | 'file'
  | 'help'
  | 'move'
  | 'no_start'
  | 'outline'
  | 'people'
  | 'print'
  | 'search'
  | 'settings'
  | 'share'
  | 'start'
  | 'template'
  | 'versions';

/** What concerns only the person, right where it is clicked. */
export type OwnAction = 'full_screen' | 'grid' | 'my_space' | 'new' | 'pointers' | 'show_comments';
