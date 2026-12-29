import type { LaterArea } from '~~/i18n/areas';

export type Table = Record<string, unknown>;

export interface TablePorts {
  fetch: (language: string, area: LaterArea) => Promise<Table>;
  add: (language: string, table: Table) => void;
}

/** Remembers which areas the page needs, so that another language brings all of them along. */
export class LoadedAreas {
  readonly #ports: TablePorts;
  readonly #needed = new Set<LaterArea>();
  readonly #tables = new Map<string, Promise<void>>();

  constructor(ports: TablePorts) {
    this.#ports = ports;
  }

  need(areas: readonly LaterArea[], language: string): Promise<void> {
    for (const area of areas) this.#needed.add(area);
    return this.prepare(language);
  }

  /** Call before showing the language, otherwise texts would be missing for a moment. */
  async prepare(language: string): Promise<void> {
    let loaded = 0;
    // While these load, the page may come to need others.
    while (loaded < this.#needed.size) {
      loaded = this.#needed.size;
      await Promise.all([...this.#needed].map((area) => this.#load(language, area)));
    }
  }

  #load(language: string, area: LaterArea): Promise<void> {
    const name = `${language}/${area}`;
    const table = this.#tables.get(name) ?? this.#fetch(language, area);
    this.#tables.set(name, table);
    // The next attempt starts afresh.
    return table.catch((error: unknown) => {
      this.#tables.delete(name);
      throw error;
    });
  }

  async #fetch(language: string, area: LaterArea): Promise<void> {
    this.#ports.add(language, await this.#ports.fetch(language, area));
  }
}
