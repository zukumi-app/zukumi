import type { LaterArea } from '~~/i18n/areas';
import type { Table } from './loaded-areas';

/** The tables of one language that load later. */
export type TableList = Readonly<Record<LaterArea, () => Promise<{ readonly default: Table }>>>;
type Load<Result> = () => Promise<Result>;

/** Each language has a list of its own, so that a page does not bring along the files of all others. */
export class TableLists {
  readonly #lists: ReadonlyMap<string, Load<TableList>>;

  constructor(lists: ReadonlyMap<string, Load<TableList>>) {
    this.#lists = lists;
  }

  /** Asks for the list while the page still waits for something else. */
  ahead(language: string): void {
    // Whoever needs a table asks again and hears about the failure.
    this.#list(language).catch(() => undefined);
  }

  async fetch(language: string, area: LaterArea): Promise<Table> {
    const list = await this.#list(language);
    return (await list[area]()).default;
  }

  async #list(language: string): Promise<TableList> {
    const load = this.#lists.get(language);
    if (load === undefined) throw new Error(`There are no tables in "${language}"`);
    return load();
  }
}
