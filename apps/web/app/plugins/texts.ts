import { LoadedAreas } from '~/texts/loaded-areas';
import { TableLists, type TableList } from '~/texts/table-lists';

const lists = import.meta.glob<TableList>('../../.data/locales/*/index.js', {
  import: 'default',
  // The build writes them into a hidden directory.
  exhaustive: true,
});
const languageIn = (path: string): string => path.split('/').at(-2) ?? '';

export default defineNuxtPlugin((nuxtApp) => {
  const tables = new TableLists(
    new Map(Object.entries(lists).map(([path, load]) => [languageIn(path), load])),
  );
  // The page still has to find out who is there.
  tables.ahead(nuxtApp.$i18n.locale.value);
  return {
    provide: {
      areas: new LoadedAreas({
        fetch: (language, area) => tables.fetch(language, area),
        add: (language, table) => {
          nuxtApp.$i18n.mergeLocaleMessage(language, table);
        },
      }),
    },
  };
});
