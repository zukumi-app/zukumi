import type { Language } from '../plugin.ts';

/** Comments say little about the language, because most of them share the signs for these. */
const comments = /^(?:\s|\/\/.*|\/\*[\s\S]*?\*\/|#\s.*|--\s.*)+/;

/** What gives a language away, in this order. */
const signs: readonly (readonly [Language, RegExp])[] = [
  ['html', /^<[!a-z]/i],
  ['json', /^(?:\{\s*"|\[\s*[[{"\d-])/],
  [
    'sql',
    /^(?:select|insert\s+into|update\s+\S+\s+set|delete\s+from|(?:create|alter|drop)\s+[a-z]+|with\s+\w+\s+as)\s/i,
  ],
  [
    'python',
    /^[ \t]*(?:(?:def|class|for|if|elif|else|while|with|try|except|async)\b.*:[ \t]*(?:#.*)?|(?:from[ \t]+[\w.]+[ \t]+)?import[ \t]+\w[\w., ]*)$/m,
  ],
  [
    'css',
    /^(?:@[a-z-]+\s|(?!(?:abstract|class|declare|export|interface|return)\b)[^{};=]*\{\s*[\w-]+\s*:)/,
  ],
  [
    'shell',
    /^(?:#!.*sh\b|\$\s|(?:export\s+)?[A-Z_]+=|(?:apt|apt-get|bash|brew|cat|cd|chmod|cp|curl|docker|echo|git|grep|kubectl|ls|make|mkdir|mv|node|npm|npx|pip|pnpm|python3?|rm|sh|ssh|sudo|wget|yarn)(?:\s|$))/,
  ],
];

const names: readonly (readonly [Language, string])[] = [
  ['typescript', 'typescript ts tsx javascript js jsx mjs cjs'],
  ['json', 'json json5 jsonc'],
  ['html', 'html xml svg vue'],
  ['css', 'css scss less'],
  ['sql', 'sql postgresql mysql sqlite'],
  ['python', 'python py'],
  ['shell', 'shell sh bash zsh console'],
];

/** The language with this name, as people write it above a program. */
export function languageNamed(name: string): Language | null {
  const wanted = name.toLowerCase();
  return names.find(([, all]) => all.split(' ').includes(wanted))?.[0] ?? null;
}

/** The language somebody has most likely written in. Whatever is left looks like JavaScript. */
export function languageOf(text: string): Language {
  const code = text.replace(comments, '');
  return signs.find(([, sign]) => sign.test(code))?.[0] ?? 'typescript';
}
