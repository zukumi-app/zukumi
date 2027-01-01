import { execFileSync } from 'node:child_process';
import type { PublishedCommit, Signature } from './publish-rules.ts';

export function git(...parameters: string[]): string {
  return execFileSync('git', parameters, { encoding: 'utf8', maxBuffer: 1024 ** 3 });
}

/** For output that git ends with a zero, because names can contain everything else. */
export function gitList(...parameters: string[]): string[] {
  return git(...parameters)
    .split('\0')
    .filter((entry) => entry !== '');
}

interface Wanted {
  readonly path: string;
  readonly object: string;
}
interface Found extends Wanted {
  readonly type: string;
  readonly content: Buffer;
}

/** Reads all of them with one process, because one for each would take minutes. */
export function readObjects(wanted: readonly Wanted[]): Found[] {
  if (wanted.length === 0) return [];
  const output = execFileSync('git', ['cat-file', '--batch', '-z'], {
    input: wanted.map(({ object }) => `${object}\0`).join(''),
    maxBuffer: 1024 ** 3,
  });
  let offset = 0;
  return wanted.map(({ path, object }) => {
    const end = output.indexOf('\n', offset);
    const [, type, size] = output.toString('utf8', offset, end).split(' ');
    if (type === undefined || size === undefined) throw new Error(`Git does not know ${object}`);
    const content = output.subarray(end + 1, end + 1 + Number(size));
    offset = end + 2 + Number(size);
    return { path, object, type, content };
  });
}

/** Commits and tags with a message look the same: lines about them, an empty one, the message. */
export function parseCommit({ object, content }: Found): PublishedCommit {
  const text = content.toString('utf8');
  const end = text.indexOf('\n\n');
  const [about, message] = [text.slice(0, end), text.slice(end + 2)];
  // A merge can contain the tag it brought in, each line of it after a space.
  const people = [...about.matchAll(/^ ?(?:author|committer|tagger) (.*)$/gm)].map(([, who = '']) =>
    personFrom(who),
  );
  return { id: object, people, message, signatures: signaturesIn(text) };
}

const armoured =
  /^(?:gpgsig(?:-sha256)? | )?-----BEGIN (PGP SIGNATURE|PGP MESSAGE|SSH SIGNATURE|SIGNED MESSAGE)-----$([\s\S]+?)^ ?-----END \1-----$/gm;

/** Commits have them among the lines about them, tags at the end of their message. */
function signaturesIn(text: string): Signature[] {
  const found = [...text.matchAll(armoured)].map(([, kind, content = '']): Signature =>
    kind === 'SSH SIGNATURE' ? { kind: 'ssh', key: keyInSignature(content) } : { kind: 'other' },
  );
  const announced = text.split('\n\n', 1)[0]?.match(/^gpgsig/gm)?.length ?? 0;
  // One that nobody can read must not pass as none.
  return found.length < announced ? [...found, { kind: 'other' }] : found;
}

/** The public key stands in the signature, after its name and version. Lengths take four bytes. */
function keyInSignature(content: string): string {
  const bytes = Buffer.from(content, 'base64');
  const start = 'SSHSIG'.length + 4;
  if (bytes.toString('latin1', 0, 6) !== 'SSHSIG' || bytes.length < start + 4) return 'unreadable';
  return bytes.subarray(start + 4, start + 4 + bytes.readUInt32BE(start)).toString('base64');
}

export function personFrom(identity: string): { name: string; mail: string } {
  const [, name = '', mail = ''] = /^(.*?) ?<(.*?)>/.exec(identity) ?? [];
  return { name, mail };
}
