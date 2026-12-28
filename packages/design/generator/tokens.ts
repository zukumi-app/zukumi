import { parse } from 'yaml';

type Leaf = string | number;
interface Tree {
  [key: string]: Leaf | Tree;
}

function isTree(value: unknown): value is Tree {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every(
    (entry) => typeof entry === 'string' || typeof entry === 'number' || isTree(entry),
  );
}

const aboutTheDocument = new Set(['version', 'name', 'description']);
const schemes = ['light', 'dark'] as const;
type Scheme = (typeof schemes)[number];

const referencePattern = /^\{([^}]+)\}$/;
const banner = 'Generated from the design document. Do not edit, run "pnpm generate".';

/** Reads the token tree from the YAML front matter of the design document. */
export function readTokens(document: string): Tree {
  const header = /^---\n([\s\S]*?)\n---\n/.exec(document)?.[1];
  if (header === undefined) throw new Error('The design document has no YAML front matter');
  const everything: unknown = parse(header);
  if (!isTree(everything)) throw new Error('The design document has something else than tokens');
  const tokens = Object.fromEntries(
    Object.entries(everything).filter(([key]) => !aboutTheDocument.has(key)),
  );
  assertReferences(tokens, tokens);
  return tokens;
}

export function renderCss(tokens: Tree): string {
  const leaves = flatten(tokens).filter(({ path }) => path[0] !== 'board-objects');
  const block = (scheme: Scheme, selected: typeof leaves) =>
    [
      `  color-scheme: ${scheme};`,
      ...selected.flatMap(({ path, value }) => {
        const rendered = cssValue(tokens, value);
        return rendered === undefined ? [] : [`  ${variableName(path)}: ${rendered};`];
      }),
    ].join('\n');

  const light = leaves.filter(({ path }) => schemeOf(path) !== 'dark');
  const dark = leaves.filter(({ path }) => schemeOf(path) === 'dark');
  return `/* ${banner} */\n:root {\n${block('light', light)}\n}\n\n.dark {\n${block('dark', dark)}\n}\n`;
}

/** Maps the tokens to Tailwind theme names, so that utilities only offer token values. */
export function renderTailwindTheme(tokens: Tree): string {
  const lines = flatten(tokens)
    .filter(({ path }) => schemeOf(path) !== 'dark')
    .flatMap(({ path }) => {
      const name = themeName(path);
      return name === undefined ? [] : [`  ${name}: var(${variableName(path)});`];
    });
  return `/* ${banner} */\n@theme inline {\n${lines.join('\n')}\n}\n`;
}

export function renderTypeScript(tokens: Tree): string {
  // The innermost groups take one line each.
  const json = JSON.stringify(typedTree(tokens, tokens), null, 2).replace(
    /\{\n([^{}]+)\n *\}/g,
    (_, entries: string) => `{ ${entries.trim().replace(/\n */g, ' ')} }`,
  );
  return `// ${banner}\nexport const tokens = ${json} as const;\n`;
}

function flatten(tree: Tree, parent: string[] = []): { path: string[]; value: Leaf }[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = [...parent, key];
    return typeof value === 'object' ? flatten(value, path) : [{ path, value }];
  });
}

function lookup(tokens: Tree, reference: string): Leaf | Tree | undefined {
  return reference
    .split('.')
    .reduce<Leaf | Tree | undefined>(
      (node, key) => (typeof node === 'object' ? node[key] : undefined),
      tokens,
    );
}

function referenceOf(value: Leaf): string | undefined {
  return referencePattern.exec(String(value))?.[1];
}

function assertReferences(tokens: Tree, tree: Tree): void {
  for (const { path, value } of flatten(tree)) {
    const reference = referenceOf(value);
    if (reference !== undefined && lookup(tokens, reference) === undefined) {
      throw new Error(`Unknown reference "${reference}" at "${path.join('.')}"`);
    }
  }
}

function schemeOf(path: string[]): Scheme | undefined {
  if (path[0] !== 'colors') return undefined;
  return schemes.find((scheme) => path.slice(1, -1).includes(scheme));
}

function variableName(path: string[]): string {
  const parts = path
    .filter((part) => schemeOf(path) !== part)
    .map((part) => ({ colors: 'color', components: 'component' })[part] ?? part);
  return `--zk-${parts.map(kebabCase).join('-')}`;
}

function cssValue(tokens: Tree, value: Leaf): string | undefined {
  const reference = referenceOf(value);
  if (reference === undefined) return String(value);
  // A reference to a group, such as a text style, has no single value.
  if (typeof lookup(tokens, reference) === 'object') return undefined;
  return `var(${variableName(reference.split('.'))})`;
}

const textProperties: Record<string, string> = {
  fontSize: '',
  fontWeight: '--font-weight',
  lineHeight: '--line-height',
  letterSpacing: '--letter-spacing',
};

function themeName(path: string[]): string | undefined {
  const [group, name = '', property = ''] = path;
  // A colour without a scheme or a palette is no role. Its name also means something else to others.
  if (group === 'colors') {
    return property === '' ? undefined : variableName(path).replace('--zk-', '--');
  }
  if (group === 'rounded') return `--radius-${name}`;
  const suffix = textProperties[property];
  if (group === 'typography' && suffix !== undefined) return `--text-${name}${suffix}`;
  return undefined;
}

function typedTree(tokens: Tree, tree: Tree): Tree {
  return Object.fromEntries(
    Object.entries(tree).map(([key, value]) => [
      camelCase(key),
      typeof value === 'object' ? typedTree(tokens, value) : typedValue(tokens, value),
    ]),
  );
}

/** Pixels and milliseconds become numbers, a reference becomes its value or the name of its role. */
function typedValue(tokens: Tree, value: Leaf): Leaf {
  const reference = referenceOf(value);
  if (reference !== undefined) {
    const target = lookup(tokens, reference);
    const resolved = typeof target === 'object' ? undefined : typedValue(tokens, target ?? '');
    return typeof resolved === 'number'
      ? resolved
      : camelCase(reference.slice(reference.lastIndexOf('.') + 1));
  }
  const amount = /^(-?[\d.]+)(px|ms)$/.exec(String(value))?.[1];
  return amount === undefined ? value : Number(amount);
}

function kebabCase(text: string): string {
  return text.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function camelCase(text: string): string {
  return text.replaceAll(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());
}
