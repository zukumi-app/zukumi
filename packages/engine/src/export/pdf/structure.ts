import type { Language } from '@zukumi/model';
import { array, dictionary, type PdfFile, type Ref, textString } from './pdf-file.ts';
import { range } from '../../range.ts';

export type StructureRole = 'H1' | 'P' | 'Figure';

/** Something people read or hear, with the places on its page that belong to it. */
export interface StructureItem {
  readonly role: StructureRole;
  /** Read out in place of what is drawn. */
  readonly alternative: { readonly text: string; readonly language: Language } | null;
  /** Numbers of the marked parts of the page. */
  readonly parts: readonly number[];
}

export interface StructurePage {
  readonly page: Ref;
  readonly title: string | null;
  /** In reading order. */
  readonly items: readonly StructureItem[];
}

/**
 * Describes to assistive technology what the pages contain, in the order in which people read. The
 * number of a page is its place in the list.
 */
export function addStructure(file: PdfFile, pages: readonly StructurePage[]): Ref {
  const root = file.reserve();
  const document = file.reserve();
  const sections = pages.map((page) => addSection(file, page, document));
  file.set(
    document,
    dictionary({
      Type: '/StructElem',
      S: '/Document',
      P: root,
      K: array(sections.map(({ ref }) => ref)),
    }),
  );
  const owners = sections.map((section, index) => `${String(index)} ${section.owners}`);
  file.set(
    root,
    dictionary({
      Type: '/StructTreeRoot',
      K: array([document]),
      ParentTree: file.add(dictionary({ Nums: array(owners) })),
      ParentTreeNextKey: pages.length,
    }),
  );
  return root;
}

/** One page, with a list that names the element of each of its marked parts. */
function addSection(
  file: PdfFile,
  { page, title, items }: StructurePage,
  document: Ref,
): { readonly ref: Ref; readonly owners: string } {
  const ref = file.reserve();
  const owners = new Map<number, Ref>();
  const elements = items.map((item) => {
    const element = addElement(file, item, { page, section: ref });
    for (const part of item.parts) owners.set(part, element);
    return element;
  });
  file.set(
    ref,
    dictionary({
      Type: '/StructElem',
      S: '/Sect',
      P: document,
      T: title === null ? null : textString(title),
      K: array(elements),
    }),
  );
  const count = items.reduce((sum, { parts }) => sum + parts.length, 0);
  const ownerOf = (part: number): Ref => {
    const owner = owners.get(part);
    if (owner === undefined) throw new Error('A part of a page belongs to nothing.');
    return owner;
  };
  return { ref, owners: array(range(count).map(ownerOf)) };
}

function addElement(
  file: PdfFile,
  { role, alternative, parts }: StructureItem,
  { page, section }: { readonly page: Ref; readonly section: Ref },
): Ref {
  return file.add(
    dictionary({
      Type: '/StructElem',
      S: `/${role}`,
      P: section,
      Pg: page,
      K: array(parts),
      Alt: alternative === null ? null : textString(alternative.text),
      Lang: alternative === null ? null : `(${alternative.language})`,
    }),
  );
}
