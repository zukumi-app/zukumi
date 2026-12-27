import type { Table } from './loaded-areas';

/** For parts of a page that few people open. A list of its own, so that no page brings it along. */
export const rareTables = import.meta.glob<Table>(
  '../../i18n/locales/*/{exporting,figures,history,notifications,settings,stickers,templates,turns}.json',
  { import: 'default' },
);
