import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { basename, extname } from 'node:path';
import { isRecord } from './json.ts';

/** Something that must not become public. It names the place, never the value. */
export interface Finding {
  readonly path: string;
  readonly line?: number;
  readonly problem: string;
  /** Changes with what was found, so that an exception never covers anything else. */
  readonly mark: string;
  /** Worth knowing, but no reason to refuse anything. */
  readonly isHint?: true;
}

export interface PublishedFile {
  readonly path: string;
  readonly content: Buffer;
}

/** `key` is the public one, as SSH writes it. Any other kind leads to a person or a company. */
export type Signature = { readonly kind: 'ssh'; readonly key: string } | { readonly kind: 'other' };

/** What a signature is measured against. */
export interface Signing {
  /** The key this repository uses, if it names one. */
  readonly ownKey: string | undefined;
  /** Whether that can be known at all. On GitHub, nobody has the settings of the project. */
  readonly isKnown: boolean;
}

/** A commit or a tag. */
export interface PublishedCommit {
  readonly id: string;
  readonly people: readonly { readonly name: string; readonly mail: string }[];
  readonly message: string;
  readonly signatures: readonly Signature[];
  /** Made by somebody else, who decides alone what of their own becomes public. */
  readonly isContribution?: boolean;
}

export interface Exception {
  readonly path: string;
  readonly problem: string;
  readonly mark: string;
  readonly reason: string;
}

const patterns: Readonly<Record<string, RegExp>> = {
  'private key': /-----BEGIN (?:[A-Z\d]+ )*PRIVATE KEY(?: BLOCK)?-----/,
  'token for a service':
    /\b(?:AKIA[A-Z\d]{16}|AIza[\w-]{35}|gh[pousr]_\w{30,}|github_pat_\w{30,}|gl(?:pat|dt|rt|cbt|ptt|ft|soat|agent)-[\w-]{20,}|npm_\w{30,}|xox[abeprs]-[\w-]{10,}|sk-[\w-]{20,}|[rsp]k_live_\w{16,}|ATATT3x[\w=-]{20,}|gl(?:sa|c)_[\w=]{20,})|hooks\.slack\.com\/services\/T\w+/,
  'signed token': /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/,
  'token in a header': /\bBearer +(?=[\w.~+/=-]*\d)[\w.~+/=-]{20,}/i,
  // Addresses on the own machine appear in tests and are worthless elsewhere.
  'password in an address':
    /\b[a-z][a-z\d+]*:\/\/[^\s:/@'"`]*:[^\s/@'"`$]+@(?!localhost|127\.0\.0\.1|\[::1\])/,
  'assigned secret':
    /(?:password|passwd|secret|token|api_?key)(?![\w.-]*file\b)[\w.-]*["']?\s*[:=]\s*(["'])(?=[^"']*\d)(?=[^"']*[a-z])[^\s"'$`<>{}]{12,}\1/i,
  'token in an address': /\b[a-z][a-z\d+]*:\/\/(?=[^\s/@:]*\d)[\w-]{20,}@/i,
  // These name people or the inside of a company. The two users of the images are neither.
  'path of a home directory':
    /(?:\/Users\/|\/home\/(?!(?:node|nonroot)\b)|\b[A-Z]:\\{1,2}Users\\{1,2}|-Users-)[\w.-]/,
  // Endings reserved for examples belong to nobody, and those of GitHub name no mailbox of a person.
  'mail address':
    /(?<![\w.+-]|\/\/[\w.+-]*)[\w.+-]+@(?!(?:[\w-]+\.)*(?:example\.(?:com|net|org)|example|invalid|test|(?:users\.noreply\.)?github\.com)(?!\.?[\w-]))[a-z][\w-]*(?:\.[\w-]+)*\.[a-z]{2,}\b/i,
  'host of an internal network':
    /(?:(?:\/\/|@)[\w.-]+|\b[\w-]+\.[\w-]+)\.(?:internal|local|lan|corp|intranet)\b(?!\()|(?<![\w.-])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?![\w.-])/i,
  // Nobody sees what such a picture says about its origin.
  'picture inside of a text': /data:image\/(?!svg)[\w.+-]+;base64,[\w+/=]{200}/,
};
/** In settings, values stand without quotes. In code, the same would be the name of something. */
const setting =
  /^\s*(?:-\s+|export\s+|ENV\s+|ARG\s+)?[\w.-]*(?:password|passwd|secret|token|api_?key)(?![\w.-]*file\b)[\w.-]*\s*[:=]\s*(?!\/)(?=\S*\d)(?=\S*[a-z])[^\s"'$`<>{}[\]()]{8,}\s*(?:#.*)?$/i;

// Everything else is unexpected: local settings, keys, dumps, logs, archives and whatever tools leave behind.
const extensions = new Set([
  ...[
    '.cfg',
    '.css',
    '.html',
    '.js',
    '.json',
    '.md',
    '.png',
    '.svg',
    '.ts',
    '.vue',
    '.yaml',
    '.yml',
  ],
]);
const names = new Set([
  ...[
    '.dockerignore',
    '.editorconfig',
    '.gitattributes',
    '.gitignore',
    '.nvmrc',
    '.prettierignore',
  ],
  ...['Dockerfile', 'LICENSE', 'NOTICE', 'pre-commit', 'pre-push'],
  // What an operator types on a server.
  'zukumi',
]);
const largest = 1_000_000;

const noreply = /^(?:[\w+[\]-]+@users\.noreply\.github\.com|noreply@github\.com)$/;
const localWord = 'contains a word of the local list';

/** What the name of a file alone tells. */
export function findInName(path: string, words: readonly RegExp[] = []): Finding[] {
  const about = (problem: string): Finding => ({ path, problem, mark: markOf(path) });
  const isExpected = extensions.has(extname(path)) || names.has(basename(path));
  return [
    ...findInText(path, path, words).map(({ problem }) => about(`${problem}, in its name`)),
    ...(isExpected ? [] : [about('is not a kind of file to publish')]),
  ];
}

/** For the log, which more people can read than a secret should ever reach. */
export function shownName(name: string): string {
  return findInText(name, name).length === 0 ? name : '(name with a secret)';
}

export function findInFile(
  { path, content }: PublishedFile,
  words: readonly RegExp[] = [],
): Finding[] {
  const about = (problem: string): Finding => ({ path, problem, mark: markOf(content) });
  const inName = findInName(path, words);
  if (inName.some(({ problem }) => problem.startsWith('is not a kind'))) return inName;
  const size = content.length > largest ? [about('is larger than 1 MB')] : [];
  if (path.endsWith('.png')) return [...inName, ...size, ...findInPicture(content).map(about)];
  if (content.includes(0) || !isUtf8(content)) {
    return [...inName, ...size, about('is not the text it claims to be')];
  }
  const text = content.toString('utf8');
  const drawing = path.endsWith('.svg') && /<metadata|inkscape:|sodipodi:|xmpmeta/.test(text);
  return [
    ...inName,
    ...size,
    ...(drawing ? [about('has metadata')] : []),
    ...findInText(path, text, words),
  ];
}

export function findInText(path: string, text: string, words: readonly RegExp[] = []): Finding[] {
  const lines = text.split('\n');
  const isSettings = /\.(?:ya?ml|cfg)$|(?:^|\/)(?:Dockerfile|zukumi)$/.test(path);
  const known = lines.flatMap((line, index) => {
    const kinds = Object.entries(patterns).filter(([, pattern]) => pattern.test(line));
    return [
      ...kinds.map(([kind]) => ({ line: index + 1, problem: `looks like a ${kind}` })),
      ...(isSettings && setting.test(line)
        ? [{ line: index + 1, problem: 'looks like a secret in settings' }]
        : []),
    ];
  });
  const local = [...linesWithWords(text, words)].map((line) => ({ line, problem: localWord }));
  return [...known, ...local].map(({ line, problem }) => ({
    ...{ path, line, problem },
    mark: markOf((lines[line - 1] ?? '').trim()),
  }));
}

/** Looks at the whole text, because a name can go on in the next line. */
function linesWithWords(text: string, words: readonly RegExp[]): Set<number> {
  if (words.length === 0) return new Set();
  const plain = text.normalize('NFC');
  // Names in code have their parts joined.
  const apart = plain.replaceAll(/(\p{Ll})(?=\p{Lu})/gu, '$1 ');
  return new Set(
    [plain, apart].flatMap((form) =>
      words.flatMap((word) =>
        [...form.matchAll(word)].map(({ index }) => form.slice(0, index).split('\n').length),
      ),
    ),
  );
}

const signature = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');
/** What a picture needs to look right. Everything else can name a person, a program or a place. */
const parts = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'pHYs', 'sRGB', 'gAMA']);

function findInPicture(content: Buffer): string[] {
  if (!content.subarray(0, 8).equals(signature)) return ['is not the picture it claims to be'];
  let offset = signature.length;
  while (offset + 12 <= content.length) {
    const part = content.toString('latin1', offset + 4, offset + 8);
    if (!parts.has(part)) return ['has metadata'];
    offset += 12 + content.readUInt32BE(offset);
    if (part === 'IEND') return offset === content.length ? [] : ['has something after its end'];
  }
  return ['is not the picture it claims to be'];
}

const privateAddress = 'does not use the noreply address of GitHub';
const foreignKey = 'is signed with another key than the one of this repository';
const upToThem = [privateAddress, foreignKey, 'looks like a mail address'];

export function findInCommit(
  { id, people, message, signatures, isContribution = false }: PublishedCommit,
  words: readonly RegExp[] = [],
  signing: Signing = { ownKey: undefined, isKnown: true },
): Finding[] {
  const path = `commit ${/^[\da-f]{40}$/.test(id) ? id.slice(0, 12) : id}`;
  const strangers = people.filter(({ mail }) => !noreply.test(mail));
  const findings = [
    ...strangers.slice(0, 1).map(({ mail }) => ({
      ...{ path, problem: privateAddress, mark: markOf(mail) },
    })),
    ...(signatures.some((each) => !isOwn(each, signing))
      ? [{ path, problem: foreignKey, mark: markOf(id) }]
      : []),
    ...findInText(path, [...people.map(({ name }) => name), message].join('\n'), words),
  ];
  if (!isContribution) return findings;
  return findings.map((finding) =>
    upToThem.includes(finding.problem) ? { ...finding, isHint: true } : finding,
  );
}

function isOwn(candidate: Signature, { ownKey, isKnown }: Signing): boolean {
  if (candidate.kind === 'other') return false;
  return isKnown ? candidate.key === ownKey : true;
}

/** One word or name in each line. Capital letters do not matter, parts of other words do not count. */
export function parseWords(list: string): RegExp[] {
  if (saysNone(list)) return [];
  return linesOf(list)
    .map((line) => line.split(/\s+/).map(escaped).join('\\s+'))
    .map((word) => new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'giu'));
}

/** Somebody has decided that there is nothing to protect, instead of forgetting the list. */
export function saysNone(list: string): boolean {
  const lines = linesOf(list);
  return lines.length === 1 && lines[0]?.toLowerCase() === 'none';
}

function linesOf(list: string): string[] {
  return list
    .normalize('NFC')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

function escaped(word: string): string {
  return word.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

export function parseExceptions(json: string): Exception[] {
  const list: unknown = JSON.parse(json);
  if (!Array.isArray(list) || !list.every(isException)) {
    throw new Error(
      'Each exception needs path, problem, mark and a reason of at least ten characters',
    );
  }
  if (list.some(({ problem }) => problem.startsWith(localWord))) {
    throw new Error('An exception for a word of the local list would show everybody where it is');
  }
  return list;
}

function isException(value: unknown): value is Exception {
  if (!isRecord(value)) return false;
  const { path, problem, mark, reason } = value;
  const hasPlace = [path, problem, mark].every((each) => typeof each === 'string' && each !== '');
  return hasPlace && typeof reason === 'string' && reason.trim().length >= 10;
}

interface Judgement {
  readonly open: readonly Finding[];
  readonly hints: readonly Finding[];
  readonly allowed: readonly Exception[];
  readonly unused: readonly Exception[];
}

/** Splits what was found by the exceptions, and names those that no longer cover anything. */
export function judge(findings: readonly Finding[], exceptions: readonly Exception[]): Judgement {
  const covers = (exception: Exception, finding: Finding): boolean =>
    exception.path === finding.path &&
    exception.problem === finding.problem &&
    exception.mark === finding.mark;
  const open = findings.filter((finding) => !exceptions.some((each) => covers(each, finding)));
  return {
    open: open.filter(({ isHint }) => isHint !== true),
    hints: open.filter(({ isHint }) => isHint === true),
    allowed: exceptions.filter((each) => findings.some((finding) => covers(each, finding))),
    unused: exceptions.filter((each) => !findings.some((finding) => covers(each, finding))),
  };
}

function markOf(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 12);
}
