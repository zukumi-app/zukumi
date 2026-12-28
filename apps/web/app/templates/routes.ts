import type { Id, Language } from '@zukumi/model';
import {
  insertedTemplateSchema,
  ownTemplatePageSchema,
  ownTemplateSchema,
  templateListSchema,
  type InsertedTemplate,
  type OwnTemplate,
  type Template,
  type TemplateSave,
} from '@zukumi/model/service';
import { command, request } from '../api/request';
import { collect } from '../api/routes';
import { whenAllSaved } from '../connection/saved-objects';
import type { OfferedTemplate } from './template-list';

export async function loadTemplates(language: Language): Promise<Template[]> {
  const query = new URLSearchParams({ language }).toString();
  return (await request(templateListSchema, `/api/templates?${query}`)).templates;
}

/** Saved by the person, for one of their teams or for the organization. */
export function loadOwnTemplates(): Promise<OwnTemplate[]> {
  return collect((cursor) => {
    const query = cursor === null ? '' : `?${new URLSearchParams({ cursor }).toString()}`;
    return request(ownTemplatePageSchema, `/api/own-templates${query}`);
  });
}

/** The key makes sure that a repeated request saves nothing twice. */
export async function saveTemplate(body: TemplateSave, key: Id): Promise<OwnTemplate> {
  await whenAllSaved();
  const headers = { 'idempotency-key': key };
  return request(ownTemplateSchema, '/api/own-templates', { method: 'POST', body, headers });
}

export function deleteTemplate(template: Id): Promise<void> {
  return command(`/api/own-templates/${template}`, { method: 'DELETE' });
}

/** Built-in ones in the language of the board. A repeated request with the same key adds nothing twice. */
export function insertTemplate(
  board: Id,
  template: OfferedTemplate,
  key: Id,
): Promise<InsertedTemplate> {
  const path = 'key' in template ? `templates/${template.key}` : `own-templates/${template.id}`;
  const headers = { 'idempotency-key': key };
  return request(insertedTemplateSchema, `/api/boards/${board}/${path}`, {
    method: 'POST',
    headers,
  });
}
