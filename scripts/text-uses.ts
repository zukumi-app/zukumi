import ts from 'typescript';
import type { TextsByKey } from '../apps/web/i18n/text-tree.ts';
import { placeholdersIn } from './compare-text.ts';

/** One place in the code that looks up a text. */
interface Use {
  readonly keys: readonly Key[];
  /** The names of the values it passes, or nothing if they are put together elsewhere. */
  readonly values: ReadonlySet<string> | null;
}

/** A key written out, or a pattern for one that is put together from values. */
type Key = string | RegExp;

const longestUse = 2000;

/**
 * Lists places that ask for a text nobody has written, or whose values do not fit its placeholders.
 * Keys that only arrive in a variable are left to the compiler.
 */
export function findMisfits(
  sources: Readonly<Record<string, string>>,
  texts: TextsByKey,
): string[] {
  return Object.entries(sources).flatMap(([path, source]) =>
    usesIn(source).flatMap((use) => misfitsOf(use, texts).map((finding) => `${path} ${finding}`)),
  );
}

function usesIn(source: string): Use[] {
  return [...source.matchAll(/(?<![\w$])(?:text|t)\(/g)].flatMap(({ index }) => {
    // What follows the call may be part of a template. The parser stops caring at its end.
    const file = ts.createSourceFile(
      'use.ts',
      source.slice(index, index + longestUse),
      ts.ScriptTarget.Latest,
    );
    const call = firstCall(file);
    const [key, values] = call?.arguments ?? [];
    const keys = key === undefined ? [] : keysIn(key);
    return keys.length === 0 ? [] : [{ keys, values: namesIn(values) }];
  });
}

/** The outermost call at the very beginning. */
function firstCall(node: ts.Node): ts.CallExpression | undefined {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) return node;
  return ts.forEachChild(node, (child) => (child.pos === 0 ? firstCall(child) : undefined));
}

function keysIn(node: ts.Expression): Key[] {
  if (ts.isConditionalExpression(node))
    return [...keysIn(node.whenTrue), ...keysIn(node.whenFalse)];
  if (ts.isStringLiteralLike(node))
    return /^[a-z]\w*(?:\.\w+)+$/.test(node.text) ? [node.text] : [];
  if (!ts.isTemplateExpression(node)) return [];
  const { head, templateSpans } = node;
  if (!/^[a-z]\w*\./.test(head.text)) return [];
  const rest = templateSpans.map(({ literal }) => `\\w+${literal.text}`).join('');
  return [new RegExp(`^${head.text}${rest}$`.replaceAll(/\.(?!\])/g, String.raw`\.`))];
}

function namesIn(node: ts.Expression | undefined): ReadonlySet<string> | null {
  if (node === undefined) return new Set();
  if (!ts.isObjectLiteralExpression(node)) return null;
  const names = node.properties.map(({ name }) =>
    name !== undefined && ts.isIdentifier(name) ? name.text : null,
  );
  return names.includes(null) ? null : new Set(names.filter((name) => name !== null));
}

function misfitsOf({ keys, values }: Use, texts: TextsByKey): string[] {
  const asked = keys.map((key) => ({
    name: typeof key === 'string' ? key : key.source,
    // Which of the matching texts it is, only shows when the page runs.
    places: [...texts]
      .filter(([one]) => (typeof key === 'string' ? one === key : key.test(one)))
      .map(([, text]) => valuesOf(text)),
  }));
  return [
    ...asked.flatMap(({ name, places }) => {
      if (places.length === 0) return [`uses the unknown text "${name}"`];
      const isFilled =
        values === null || places.some((names) => [...names].every((one) => values.has(one)));
      return isFilled ? [] : [`gives "${name}" too few values`];
    }),
    ...[...(values ?? [])]
      .filter((value) => !asked.some(({ places }) => places.some((names) => names.has(value))))
      .map((value) => `gives "${value}" to "${asked[0]?.name ?? ''}", which has no place for it`),
  ];
}

/** The count chooses the form of a plural even where the text does not show it. */
function valuesOf(text: string): ReadonlySet<string> {
  const names = placeholdersIn(text);
  return text.includes(' | ') ? new Set([...names, 'count']) : names;
}
