import type { Language } from '@zukumi/model';
import { array, dictionary, type PdfFile, type Ref, textString } from './pdf-file.ts';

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
  const owners: string[] = [];
  const sections = pages.map(({ page, title, items }, index) => {
    const section = file.reserve();
    const elements = items.map(({ role, alternative, parts }) => ({
      parts,
      ref: file.add(
        dictionary({
          Type: '/StructElem',
          S: `/${role}`,
          P: section,
          Pg: page,
          K: array(parts),
          Alt: alternative === null ? null : textString(alternative.text),
          Lang: alternative === null ? null : `(${alternative.language})`,
        }),
      ),
    }));
    file.set(
      section,
      dictionary({
        Type: '/StructElem',
        S: '/Sect',
        P: document,
        T: title === null ? null : textString(title),
        K: array(elements.map(({ ref }) => ref)),
      }),
    );
    const count = items.reduce((sum, { parts }) => sum + parts.length, 0);
    const ownerOf = (part: number): Ref => {
      const owner = elements.find(({ parts }) => parts.includes(part));
      if (owner === undefined) throw new Error('A part of a page belongs to nothing.');
      return owner.ref;
    };
    owners.push(
      `${String(index)} ${array(Array.from({ length: count }, (_, part) => ownerOf(part)))}`,
    );
    return section;
  });
  file.set(
    document,
    dictionary({ Type: '/StructElem', S: '/Document', P: root, K: array(sections) }),
  );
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
