import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { git, gitList, parseCommit, personFrom, readObjects } from './git-objects.ts';
import {
  findInCommit,
  findInFile,
  findInName,
  findInText,
  judge,
  parseExceptions,
  parseWords,
  saysNone,
  shownName,
  type Finding,
  type PublishedCommit,
  type PublishedFile,
  type Signature,
  type Signing,
} from './publish-rules.ts';
import { report } from './report.ts';

/** Reasons are part of the file, so everybody can see what was let through and why. */
const exceptionsFile = 'scripts/publish-exceptions.json';
/** Names that nobody should find here, not even in a check. Git ignores the file. */
const wordsFile = '.private-words';
const hooksFolder = '.githooks/';
const byGitHub = 'noreply@github.com';

interface Published {
  readonly files: readonly PublishedFile[];
  readonly commits?: readonly PublishedCommit[];
  /** Names that files have had, and those of branches and tags. */
  readonly oldPaths?: readonly string[];
  readonly refs?: readonly string[];
  /** Hooks that git would ignore. */
  readonly idleHooks?: readonly string[];
}

const modes = {
  /** Every file git would take, as it lies there. For the gate. */
  files: (): Published => {
    const files = filesHere();
    const idleHooks = files
      .map(({ path }) => path)
      .filter((path) => path.startsWith(hooksFolder) && (lstatSync(path).mode & 0o111) === 0);
    return { files, idleHooks };
  },
  /** What the next commit contains and who signs it. */
  staged: (): Published => ({
    files: readFiles(
      gitList('diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z').map((path) => ({
        path,
        object: `:${path}`,
      })),
    ),
    commits: [
      {
        id: 'about to be made',
        people: ['AUTHOR', 'COMMITTER'].map((role) => personFrom(git('var', `GIT_${role}_IDENT`))),
        message: '',
        signatures: isOn('commit.gpgSign') ? [nextSignature()] : [],
      },
    ],
    idleHooks: idleAmong(gitList('ls-files', '--stage', '-z', hooksFolder).map(parseEntry)),
  }),
  /**
   * All branches and tags, also what a later commit has removed again. What came in by a merge or was
   * committed by GitHub itself is the contribution of somebody.
   */
  history: (): Published => {
    const refs = [...allRefs(), ...currentCommit()];
    if (refs.length === 0) return { files: [] };
    const direct = new Set(git('log', '--first-parent', '--format=%H', ...refs).split('\n'));
    const published = reachable(refs, []);
    return {
      ...published,
      commits: published.commits.map((commit) => ({
        ...commit,
        isContribution:
          commit.people.at(-1)?.mail === byGitHub ||
          (commit.people.length > 1 && !direct.has(commit.id)),
      })),
      refs: gitList('for-each-ref', '--format=%(refname)%00').map((name) => name.trim()),
    };
  },
  /** A pull request, where all commits belong to somebody else. */
  contribution: (): Published => {
    const published = reachable(currentCommit(), []);
    const commits = published.commits.map((commit) => ({ ...commit, isContribution: true }));
    return { ...published, commits };
  },
  /** What a push sends. Git tells the hook in lines of local name, object, remote name, object. */
  push: (): Published => {
    const updates = readFileSync(0, 'utf8')
      .split('\n')
      .map((line) => line.split(' '))
      .filter(([, object = '']) => /[1-9a-f]/.test(object));
    // Only what the other side says it has counts. What was fetched once may come from elsewhere.
    const known = [...updates.map(([, , , object = '']) => object), ...thereAlready()].filter(
      isHere,
    );
    return {
      ...reachable(
        updates.map(([, object = '']) => object),
        known,
      ),
      refs: updates.map(([, , name = '']) => name),
    };
  },
} as const;
type Mode = keyof typeof modes;

function isMode(word: string): word is Mode {
  return Object.hasOwn(modes, word);
}

interface Entry {
  readonly mode: string;
  readonly path: string;
}

/** Git starts each entry with the mode, whatever else it tells about it. */
function parseEntry(entry: string): Entry {
  const [about = '', path = ''] = entry.split('\t');
  return { mode: about.split(' ')[0] ?? '', path };
}

function idleAmong(entries: readonly Entry[]): string[] {
  return entries
    .filter(({ mode, path }) => path.startsWith(hooksFolder) && mode !== '100755')
    .map(({ path }) => path);
}

/** A new branch or tag tells nothing about the others. Without an answer, everything counts as new. */
function thereAlready(): string[] {
  const address = process.argv[3];
  if (address === undefined) return [];
  const { stdout } = spawnSync('git', ['ls-remote', address]);
  return [...stdout.toString().matchAll(/^[\da-f]{40}/gm)].map(([object]) => object);
}

function isHere(object: string): boolean {
  return /[1-9a-f]/.test(object) && spawnSync('git', ['cat-file', '-e', object]).status === 0;
}

function setting(...parameters: string[]): string {
  return spawnSync('git', ['config', ...parameters])
    .stdout.toString()
    .trim();
}

const isOn = (option: string): boolean => setting('--type=bool', '--get', option) === 'true';

/**
 * The public part of the key this repository names for itself. The settings of the person do not count,
 * because their key belongs to their other work.
 */
function ownKey(): string | undefined {
  const named = setting('--local', '--get', 'user.signingKey').replace(/^key::/, '');
  if (named === '') return undefined;
  if (/^(?:ssh|ecdsa|sk)-/.test(named)) return named.split(/\s+/)[1];
  // Never the private part, even if the setting names it.
  const path = `${named.replace(/^~(?=\/)/, homedir()).replace(/\.pub$/, '')}.pub`;
  return existsSync(path) ? readFileSync(path, 'utf8').split(/\s+/)[1] : undefined;
}

/** What git is set to do with the next commit. */
function nextSignature(): Signature {
  const own = setting('--local', '--get', 'user.signingKey');
  const isSsh = setting('--get', 'gpg.format') === 'ssh';
  return isSsh && own !== '' ? { kind: 'ssh', key: ownKey() ?? 'missing' } : { kind: 'other' };
}

function allRefs(): string[] {
  const places = ['refs/heads', 'refs/tags', 'refs/remotes'];
  return git('for-each-ref', '--format=%(objectname)', ...places)
    .split('\n')
    .filter((object) => object !== '');
}

/** Nothing before the first commit. Everything else that goes wrong has to stop the check. */
function currentCommit(): string[] {
  const { status, stdout, stderr } = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (status === 0) return [stdout.toString().trim()];
  if (status === 1) return [];
  throw new Error(`Git cannot read this repository: ${stderr.toString()}`);
}

function filesHere(): PublishedFile[] {
  return gitList('ls-files', '-z', '--cached', '--others', '--exclude-standard').flatMap((path) => {
    const found = lstatSync(path, { throwIfNoEntry: false });
    if (found?.isSymbolicLink() === true)
      return [{ path, content: Buffer.from(readlinkSync(path)) }];
    return found?.isFile() === true ? [{ path, content: readFileSync(path) }] : [];
  });
}

function readFiles(wanted: Parameters<typeof readObjects>[0]): PublishedFile[] {
  return readObjects(wanted).filter(({ type }) => type === 'blob');
}

function reachable(objects: readonly string[], known: readonly string[]) {
  if (objects.length === 0) return { files: [], commits: [], oldPaths: [], idleHooks: [] };
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
    throw new Error('Only a part of the history is here, so nobody can check it');
  }
  const range = [...objects, ...known.map((object) => `^${object}`)];
  const added = git('rev-list', '--objects', ...range)
    .split('\n')
    .map((line) => ({ object: line.slice(0, 40), path: line.slice(41) }))
    .filter(({ path }) => path !== '');
  const present = objects.flatMap((object) =>
    gitList('ls-tree', '-r', '-z', '--full-tree', object).map((entry) => {
      return { ...parseEntry(entry), object: entry.split(/[ \t]/)[2] ?? '' };
    }),
  );
  const files = new Map(
    [...added, ...present].map(({ object, path }) => [`${object} ${path}`, { object, path }]),
  );
  // The list of objects names each content once, even if it has had several names.
  const paths = gitList('log', '-m', '--name-only', '-z', '--format=', ...range);
  const seen = new Set([...files.values()].map(({ path }) => path));
  const commits = git('rev-list', ...range)
    .split('\n')
    .filter((id) => id !== '');
  const tags = objects.filter((object) => git('cat-file', '-t', object).trim() === 'tag');
  return {
    files: readFiles([...files.values()]),
    commits: readObjects(
      [...new Set([...commits, ...tags])].map((object) => ({ path: '', object })),
    )
      .map(parseCommit)
      // GitHub signs what it commits itself, with a key of its own.
      .map((commit) =>
        commit.people.at(-1)?.mail === byGitHub ? { ...commit, signatures: [] } : commit,
      ),
    oldPaths: [...new Set(paths)].filter((path) => !seen.has(path)),
    idleHooks: idleAmong(present),
  };
}

function describe({ path, line, problem, mark }: Finding): string {
  return `${shownName(path)}${line === undefined ? '' : `:${String(line)}`} ${problem} (mark ${mark})`;
}

/** What a hook asks for. Once something is public, nobody can take it back. */
const isBeforePublishing = (mode: Mode): boolean => mode === 'staged' || mode === 'push';

function readWords(mode: Mode): RegExp[] {
  if (existsSync(wordsFile) && spawnSync('git', ['check-ignore', '-q', wordsFile]).status !== 0) {
    throw new Error(`Git would publish ${wordsFile}`);
  }
  const list = existsSync(wordsFile) ? readFileSync(wordsFile, 'utf8') : '';
  const words = parseWords(list);
  if (words.length > 0 || saysNone(list)) return words;
  const missing = `names were not checked, because ${wordsFile} is missing or empty`;
  if (isBeforePublishing(mode)) {
    throw new Error(
      `Refused, ${missing}. Put one name or word in each line, or only "none" if there is nothing to protect.`,
    );
  }
  process.stdout.write(`  note: ${missing}\n`);
  return [];
}

/** On the way there it is enough to know about it. Nobody can publish without passing the others. */
function notesFor(
  mode: Mode,
  { idle, isUnsure }: { readonly idle: readonly string[]; readonly isUnsure: boolean },
): string[] {
  const unsure = isUnsure
    ? ['nobody compared the keys of signatures, because none is set here']
    : [];
  if (mode !== 'files') return unsure;
  const isOff =
    setting('--get', 'core.hooksPath') !== '.githooks' && process.env['CI'] === undefined;
  return [...idle, ...(isOff ? ['the hooks are off, "pnpm hooks" turns them on'] : []), ...unsure];
}

function findIn(published: Published, words: readonly RegExp[], signing: Signing): Finding[] {
  const { files, commits = [], oldPaths = [], refs = [] } = published;
  return [
    ...files.flatMap((file) => findInFile(file, words)),
    ...oldPaths.flatMap((path) => findInName(path, words)),
    ...commits.flatMap((commit) => findInCommit(commit, words, signing)),
    ...refs.flatMap((ref) => findInText(ref, ref, words)),
  ];
}

function run(mode: Mode): void {
  const words = readWords(mode);
  const key = ownKey();
  // Whoever signs here has to name the key first. Later, the key may be known to nobody.
  const signing = { ownKey: key, isKnown: key !== undefined || isBeforePublishing(mode) };
  const published = modes[mode]();
  const { open, hints, allowed, unused } = judge(
    findIn(published, words, signing),
    parseExceptions(readFileSync(exceptionsFile, 'utf8')),
  );
  for (const { path, problem } of hints)
    process.stdout.write(`  hint: ${shownName(path)} ${problem}\n`);
  for (const { path, problem, reason } of allowed) {
    process.stdout.write(`  allowed: ${shownName(path)} ${problem}, because: ${reason}\n`);
  }
  const idle = [...new Set(published.idleHooks)].map(
    (path) => `${path} is not executable, so git ignores it`,
  );
  const isUnsure = !signing.isKnown && (published.commits ?? []).length > 0;
  for (const note of notesFor(mode, { idle, isUnsure })) {
    process.stdout.write(`  note: ${note}\n`);
  }
  // Exceptions for commits and for files that are gone belong to the history.
  const here = new Set(mode === 'files' ? published.files.map(({ path }) => path) : []);
  report('Publish', [
    ...open.map(describe),
    ...unused
      .filter(({ path }) => here.has(path))
      .map(({ path }) => `${path} no longer needs its exception`),
    ...(mode === 'files' ? [] : idle),
  ]);
}

// An older Node.js would do nothing here and look as if everything was fine.
if (!('main' in import.meta)) throw new Error('This needs the version of Node.js in .nvmrc');
if (import.meta.main) {
  const mode = process.argv[2] ?? 'files';
  if (!isMode(mode)) throw new Error(`Use one of ${Object.keys(modes).join(', ')}`);
  run(mode);
}
