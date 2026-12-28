import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { report } from './report.ts';

export interface Documents {
  /** Text of a Markdown file, undefined for anything else that exists, null if nothing does. */
  read: (path: string) => string | undefined | null;
}

/** Lists links to missing files and to headings that do not exist. External links are not followed. */
export function findBrokenLinks(path: string, documents: Documents): string[] {
  const links = withoutCode(documents.read(path) ?? '').matchAll(/\]\(([^)\s]+)\)/g);
  return [...links].flatMap(([, link = '']) => {
    if (/^(https?|mailto):/.test(link)) return [];
    const [file = '', anchor] = link.split('#');
    const target = file === '' ? path : normalize(join(dirname(path), decodeURI(file)));
    const content = documents.read(target);
    if (content === null) return [`${path} links to the missing file "${link}"`];
    if (anchor === undefined || anchorsOf(content ?? '').has(decodeURIComponent(anchor))) return [];
    return [`${path} links to the missing heading "${link}"`];
  });
}

/** Anchors as the usual Markdown viewers form them, with a number for repeated headings. */
function anchorsOf(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const anchors = new Set<string>();
  for (const [, heading = ''] of withoutCode(markdown).matchAll(/^#{1,6}\s+(.*)$/gm)) {
    const slug = heading
      .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .trim()
      .toLowerCase()
      .replaceAll(/[^\p{L}\p{N}\s_-]/gu, '')
      .replaceAll(/\s/g, '-');
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${String(count)}`);
  }
  return anchors;
}

function withoutCode(markdown: string): string {
  return markdown
    .replaceAll(/^```[\s\S]*?^```/gm, '')
    .replaceAll(/`[^`\n]*`/g, (code) => code.replaceAll(/[[\]]/g, ''));
}

if (import.meta.main) {
  const documentation = new Set(globSync('{*,docs/**/*,.github/**/*,apps/web/i18n/*}.md'));
  const documents: Documents = {
    read: (path) => {
      if (documentation.has(path)) return readFileSync(path, 'utf8');
      return existsSync(path) ? undefined : null;
    },
  };
  const files = globSync(['*.md', 'docs/**/*.md']);
  report(
    'Documentation links',
    files.flatMap((path) => findBrokenLinks(path, documents)),
  );
}
