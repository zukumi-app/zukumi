import { loadGlyphs } from '@zukumi/design/glyphs';
import type { Language, Rect } from '@zukumi/model';
import { type Drawing, facesIn, type ReadingItem } from '../drawing.ts';
import type { Look } from '../look.ts';
import { POINTS_PER_UNIT } from '../readability.ts';
import { Lettering } from './lettering.ts';
import { type Link, linksOf, PagePainter, type PictureTools } from './page-painter.ts';
import { array, dictionary, PdfFile, type Ref, textString } from './pdf-file.ts';
import { Turns } from '../../turns.ts';
import { operator, Resources } from './resources.ts';
import { addStructure, type StructurePage, type StructureRole } from './structure.ts';

export interface PdfOptions extends Look {
  readonly title: string;
  /** In which the texts on the board are written. */
  readonly language: Language;
  readonly background: boolean;
}

/** The longest side that every program can show, in points. */
const LONGEST_SIDE = 14_400;
const roles: Readonly<Record<ReadingItem['role'], StructureRole>> = {
  heading: 'H1',
  paragraph: 'P',
  figure: 'Figure',
};

/**
 * One page for each drawing, with text that stays text. The document names its title, its language,
 * the order of reading and what pictures show.
 */
export async function toPdf(
  drawings: readonly Drawing[],
  { title, language, background, ...look }: PdfOptions,
  tools: PictureTools,
): Promise<Blob> {
  const file = new PdfFile();
  const faces = await Promise.all(
    [...facesIn(drawings)].map(async (face) => [face, await loadGlyphs(face)] as const),
  );
  const resources = new Resources(file, new Lettering(new Map(faces)));
  const painter = new PagePainter(resources, look, tools);
  const tree = file.reserve();
  const pages: StructurePage[] = [];
  for (const [index, drawing] of drawings.entries()) {
    const { content, items } = await paintPage(drawing, painter, background);
    const scale = scaleOf(drawing.view);
    const page = file.add(
      dictionary({
        Type: '/Page',
        Parent: tree,
        MediaBox: array([0, 0, drawing.view.width * scale, drawing.view.height * scale]),
        Resources: resources.ref,
        Contents: await file.addStream({}, content),
        StructParents: index,
        Tabs: '/S',
        Annots: array(
          drawing.groups.flatMap(linksOf).map((link) => addLink(file, link, drawing.view, scale)),
        ),
      }),
    );
    pages.push({ page, title: drawing.title, items });
  }
  await resources.finish();
  const root = addCatalog(file, tree, { pages, language });
  const info = file.add(dictionary({ Title: textString(title) }));
  return new Blob(file.finish(root, info), { type: 'application/pdf' });
}

function addCatalog(
  file: PdfFile,
  tree: Ref,
  { pages, language }: { readonly pages: readonly StructurePage[]; readonly language: Language },
): Ref {
  file.set(
    tree,
    dictionary({
      Type: '/Pages',
      Kids: array(pages.map(({ page }) => page)),
      Count: pages.length,
    }),
  );
  return file.add(
    dictionary({
      Type: '/Catalog',
      Pages: tree,
      Lang: `(${language})`,
      MarkInfo: '<< /Marked true >>',
      ViewerPreferences: '<< /DisplayDocTitle true >>',
      StructTreeRoot: addStructure(file, pages),
      Outlines: addBookmarks(file, pages),
    }),
  );
}

async function paintPage(
  { view, groups, reading }: Drawing,
  painter: PagePainter,
  background: boolean,
): Promise<{ content: string; items: StructurePage['items'] }> {
  const scale = scaleOf(view);
  const read = new Set(reading.map(({ object }) => object));
  const parts = new Map<string, number>();
  const content = [
    'q',
    // The board counts downwards, the page upwards.
    operator('cm', scale, 0, 0, -scale, -view.x * scale, (view.y + view.height) * scale),
    ...(background ? [asDecoration(painter.cover(view))] : []),
  ];
  const turns = new Turns();
  for (const group of groups) {
    if (turns.isOver) await turns.pass();
    const painted = await painter.paint(group);
    if (!read.has(group.object)) {
      content.push(asDecoration(painted));
      continue;
    }
    // The role within the content is only a hint, the structure decides.
    content.push(`/Span << /MCID ${String(parts.size)} >> BDC\n${painted}\nEMC`);
    parts.set(group.object, parts.size);
  }
  const items = reading.flatMap(({ object, role, alternative }) => {
    const part = parts.get(object);
    return part === undefined ? [] : [{ role: roles[role], alternative, parts: [part] }];
  });
  return { content: [...content, 'Q'].join('\n'), items };
}

function asDecoration(painted: string): string {
  return `/Artifact BMC\n${painted}\nEMC`;
}

function scaleOf({ width, height }: Rect): number {
  return Math.min(POINTS_PER_UNIT, LONGEST_SIDE / Math.max(width, height));
}

function addLink(file: PdfFile, { href, rect }: Link, view: Rect, scale: number): Ref {
  const left = (rect.x - view.x) * scale;
  const bottom = (view.y + view.height - rect.y - rect.height) * scale;
  return file.add(
    dictionary({
      Type: '/Annot',
      Subtype: '/Link',
      Rect: array([left, bottom, left + rect.width * scale, bottom + rect.height * scale]),
      Border: '[0 0 0]',
      Contents: textString(href),
      A: dictionary({ S: '/URI', URI: addressString(href) }),
    }),
  );
}

/** Only characters that addresses may have, whatever a person has written. */
function addressString(href: string): string {
  const bytes = new TextEncoder().encode(encodeURI(decodeSafely(href)));
  return `<${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}>`;
}

function decodeSafely(href: string): string {
  try {
    return decodeURI(href);
  } catch {
    // Somebody has written a percent sign that stands for itself.
    return href;
  }
}

/** The titles of the frames, to jump to their pages. */
function addBookmarks(file: PdfFile, pages: readonly StructurePage[]): Ref | null {
  const titled = pages.flatMap(({ page, title }) => (title === null ? [] : [{ page, title }]));
  if (titled.length === 0) return null;
  const list = file.reserve();
  const refs = titled.map(() => file.reserve());
  titled.forEach(({ page, title }, index) => {
    const ref = refs[index];
    if (ref === undefined) return;
    file.set(
      ref,
      dictionary({
        Title: textString(title),
        Parent: list,
        Prev: refs[index - 1] ?? null,
        Next: refs[index + 1] ?? null,
        Dest: array([page, '/Fit']),
      }),
    );
  });
  file.set(
    list,
    dictionary({
      Type: '/Outlines',
      First: refs[0] ?? null,
      Last: refs.at(-1) ?? null,
      Count: refs.length,
    }),
  );
  return list;
}
