import type { Id, Language } from '@zukumi/model';
import type { InsertedTemplate } from '@zukumi/model/service';
import { createBoard } from '../api/routes';
import { insertTemplate } from './routes';
import { idOf, type OfferedTemplate } from './template-list';

/**
 * Keeps the keys of its requests, so that trying again continues where the last attempt has failed
 * and nothing comes into being twice.
 */
export class TemplateAttempt {
  readonly #newId: () => Id;
  readonly #keys = new Map<string, Id>();

  constructor(newId: () => Id = () => crypto.randomUUID()) {
    this.#newId = newId;
  }

  insertInto(board: Id, template: OfferedTemplate): Promise<InsertedTemplate> {
    return insertTemplate(board, template, this.#keyFor(`${board} ${idOf(template)}`));
  }

  /** A new board that is named after its template. */
  async createBoard(template: OfferedTemplate, language: Language): Promise<Id> {
    const { name } = template;
    const { id } = await createBoard({ name, language }, this.#keyFor(idOf(template)));
    await this.insertInto(id, template);
    return id;
  }

  #keyFor(purpose: string): Id {
    const key = this.#keys.get(purpose) ?? this.#newId();
    this.#keys.set(purpose, key);
    return key;
  }
}
