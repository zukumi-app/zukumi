import { execFileSync } from 'node:child_process';
import { compose, project } from '../stack.ts';
import { isRecord, isText, listOf, parseJson } from '../../../scripts/json.ts';

const mark = 'next-';

/** Gives each hashed file and everything that mentions it a new name, as if all of them had changed. */
const rename = `
const { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const root = '/next/app/apps/web/.output/public/';
const files = () => readdirSync(root, { recursive: true });
for (const name of files()) if (/[.](br|gz)$/.test(name)) rmSync(root + name);
const hashed = readdirSync(root + '_nuxt').filter((name) => /[.](js|css|woff2)$/.test(name));
const mentions = new RegExp(hashed.map((name) => name.replaceAll('.', '[.]')).join('|'), 'g');
for (const name of files().filter((name) => /[.](js|css|html)$/.test(name))) {
  const text = readFileSync(root + name, 'utf8');
  writeFileSync(root + name, text.replace(mentions, (found) => '${mark}' + found));
}
for (const name of hashed) renameSync(root + '_nuxt/' + name, root + '_nuxt/${mark}' + name);
`;

/**
 * Takes a word out of what the servers accept, as in a version from before it existed. Fails if no
 * file knows it, because the version would then not be older at all.
 */
const forget = `
const { readdirSync, readFileSync, writeFileSync } = require('node:fs');
const root = '/next/app/apps/server/dist/';
let found = 0;
for (const name of readdirSync(root).filter((name) => name.endsWith('.js'))) {
  const text = readFileSync(root + name, 'utf8');
  const older = text.replace(/onlyIfBlank: [^,\\n]*[.]exactOptional[(][)],?/g, () => (found++, ''));
  writeFileSync(root + name, older);
}
if (found === 0) throw new Error('No server file accepts the word');
`;

const image = `${project}:local`;

/** The time without any server, in milliseconds. All are replaced at once. */
export interface Gap {
  readonly from: number;
  readonly to: number;
}

/** Builds the next version from the image of the running one and replaces all instances with it. */
export function rollOut(): Gap {
  return replaceInstances(rename);
}

/** Puts older instances in place of all running ones. */
export function rollBack(): { readonly gap: Gap; readonly bringBack: () => Gap } {
  const newer = `${project}:newer`;
  execFileSync('docker', ['tag', image, newer]);
  const gap = replaceInstances(forget);
  const bringBack = (): Gap => {
    execFileSync('docker', ['tag', newer, image]);
    execFileSync('docker', ['rmi', newer], { stdio: 'ignore' });
    return startInstances();
  };
  return { gap, bringBack };
}

/** The script finds all files of the running version below its own folder. */
function replaceInstances(script: string): Gap {
  const instructions = [
    `FROM ${image} AS running`,
    'FROM node:26.15.1-trixie-slim AS changed',
    'COPY --from=running / /next',
    `RUN ["node", "--eval", ${JSON.stringify(script)}]`,
    // Starts empty, because the files of the running version would otherwise still be below.
    'FROM scratch',
    'COPY --from=changed /next /',
    'ENV NODE_ENV=production NODE_OPTIONS=--enable-source-maps HOST=0.0.0.0',
    'WORKDIR /app',
    'USER 65532',
    'ENTRYPOINT ["/nodejs/bin/node"]',
    'CMD ["apps/server/dist/main.js"]',
  ].join('\n');
  execFileSync('docker', ['build', '--quiet', '--tag', image, '-'], { input: instructions });
  return startInstances();
}

function startInstances(): Gap {
  compose('up', '--detach', '--wait', '--no-build');
  const [settle] = containersOf('settle');
  if (settle === undefined) throw new Error('The setup has not run again');
  // An old server only ends once its successor is created. The setup waits until all new ones are healthy.
  const created = containersOf('server').map((server) => Date.parse(server.Created));
  return { from: Math.max(...created), to: Date.parse(settle.State.StartedAt) };
}

interface Container {
  readonly Created: string;
  readonly State: {
    readonly StartedAt: string;
    readonly ExitCode: number;
    readonly Status: string;
  };
  readonly Image: string;
}

const isContainer = (value: unknown): value is Container =>
  isRecord(value) && isText(value['Created']) && isText(value['Image']) && isRecord(value['State']);

/** Containers of a service, also those that have ended. */
function containersOf(service: string): readonly Container[] {
  const filters = [`project=${project}`, `service=${service}`].flatMap((label) => [
    '--filter',
    `label=com.docker.compose.${label}`,
  ]);
  const listed = execFileSync('docker', ['ps', '--all', '--quiet', ...filters]).toString();
  const ids = listed.split(/\s+/).filter((id) => id !== '');
  const described = execFileSync('docker', ['inspect', ...ids]).toString();
  return parseJson(described, listOf(isContainer), 'What Docker says');
}

/** Whether the setup has run once more after the last old server was gone. */
export function hasSettled(): boolean {
  const servers = containersOf('server');
  const [settle] = containersOf('settle');
  if (settle === undefined || servers.length === 0) return false;
  const { Status, ExitCode, StartedAt } = settle.State;
  return (
    Status === 'exited' &&
    ExitCode === 0 &&
    servers.every(({ Image, State }) => Image === settle.Image && State.StartedAt < StartedAt)
  );
}

export function isOfNextVersion(url: string): boolean {
  return new URL(url).pathname.startsWith(`/_nuxt/${mark}`);
}
