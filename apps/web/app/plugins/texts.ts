import { LoadedAreas, type Table } from '~/texts/loaded-areas';

// Each table is a file of its own.
const tables = import.meta.glob<Table>(
  [
    '../../i18n/locales/*/*.json',
    '!**/{common,overview}.json',
    '!**/{exporting,figures,history,notifications,settings,stickers,templates,turns}.json',
  ],
  { import: 'default' },
);

async function tableOf(language: string, area: string): Promise<Table | undefined> {
  const path = `../../i18n/locales/${language}/${area}.json`;
  const load = tables[path] ?? (await import('~/texts/rare-tables')).rareTables[path];
  if (load !== undefined) return load();
  const { pseudoTables } = await import('~/texts/pseudo-tables');
  return pseudoTables[`../../.data/${language}/${area}.json`]?.();
}

export default defineNuxtPlugin((nuxtApp) => ({
  provide: {
    areas: new LoadedAreas({
      fetch: async (language, area) => {
        const table = await tableOf(language, area);
        if (table === undefined) throw new Error(`There is no table ${language}/${area}`);
        return table;
      },
      add: (language, table) => {
        nuxtApp.$i18n.mergeLocaleMessage(language, table);
      },
    }),
  },
}));
