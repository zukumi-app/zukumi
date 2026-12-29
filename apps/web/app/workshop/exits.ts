/** Where the menu of the workshop leads. */
export type WorkshopExit =
  | 'agenda'
  | 'facilitators'
  /** The person wants to end the workshop and to keep what it has led to. */
  | 'finish'
  | 'hide'
  | 'notes'
  | 'ranking'
  | 'reports'
  | 'sort'
  | 'summon'
  | 'turns';
