import {
  boardObjectSchema,
  idSchema,
  limits,
  plainText,
  tableCells,
  withoutAssignees,
  withoutFormulas,
  type BoardObject,
  type Id,
  type ObjectOf,
} from '@zukumi/model';
import { z } from 'zod';

const attribute = 'data-zukumi-objects';
const clipSchema = z.object({
  /** Where the objects come from, because pictures belong to their board. */
  board: idSchema,
  objects: z.array(boardObjectSchema).min(1).max(limits.operationsPerTransaction),
});

export interface Clip {
  readonly board: Id;
  readonly objects: readonly BoardObject[];
}

/** What other programs get: the text of the objects in the given order, tables cell by cell. */
export function clipText(objects: readonly BoardObject[]): string {
  return objects
    .flatMap((object) =>
      object.kind === 'table'
        ? tableCells(object)
            .map((row) =>
              row.map((cell) => withoutFormulas(cell.replaceAll(/\s+/g, ' '))).join('\t'),
            )
            .join('\n')
        : textsOf(object),
    )
    .filter((text) => text.trim() !== '')
    .join('\n');
}

/** The same text, with the objects themselves in an attribute that only a board reads. */
export function clipHtml(clip: Clip): string {
  const content = clip.objects
    .map((object) => {
      if (object.kind === 'table') return tableHtml(object);
      const lines = textsOf(object).flatMap((text) => text.split('\n'));
      return lines.map((line) => `<p>${escaped(line)}</p>`).join('');
    })
    .join('');
  return `<div ${attribute}="${encodeURIComponent(JSON.stringify(clip))}">${content}</div>`;
}

function textsOf({ texts }: BoardObject): string[] {
  return Object.values(texts)
    .map(({ content }) => plainText(content))
    .filter((text) => text.trim() !== '');
}

function tableHtml(table: ObjectOf<'table'>): string {
  const rows = tableCells(table).map((cells, index) => {
    const tag = table.props.header && index === 0 ? 'th' : 'td';
    const row = cells.map(
      (cell) => `<${tag}>${escaped(withoutFormulas(cell)).replaceAll('\n', '<br>')}</${tag}>`,
    );
    return `<tr>${row.join('')}</tr>`;
  });
  return `<table>${rows.join('')}</table>`;
}

/** Some hundred objects. Checking them takes longer than a page may stand still. */
const LARGE = 300_000;

export function isLargeClip(html: string): boolean {
  return html.length > LARGE && html.includes(`${attribute}="`);
}

/**
 * Objects from another board or tab, `null` for everything else. Checked like any foreign input. A tab
 * that does not know of several people in charge may have left them in.
 */
export function readClip(html: string): Clip | null {
  const encoded = new RegExp(`${attribute}="([^"]*)"`).exec(html)?.[1];
  if (encoded === undefined) return null;
  const parsed = clipSchema.safeParse(decoded(encoded));
  if (!parsed.success) return null;
  const { board, objects } = parsed.data;
  return { board, objects: objects.map((object) => withoutAssignees(object)) };
}

function decoded(encoded: string): unknown {
  try {
    return JSON.parse(decodeURIComponent(encoded));
  } catch {
    // Someone else wrote it. The schema refuses this like any other wrong value.
    return null;
  }
}

function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
