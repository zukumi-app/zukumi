import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

type Files = Readonly<
  Record<string, { readonly type: string; readonly moduleIds?: readonly string[] }>
>;

const packageSchema = z.object({
  name: z.string(),
  version: z.string().default(''),
  // Old packages use other forms. Then the text has to say it.
  license: z.string().optional().catch(undefined),
  dependencies: z.record(z.string(), z.string()).default({}),
});

const packageDirectory = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/;
const licenseFile = /^(?:licen[cs]e|copying|notice)/i;
const line = '-'.repeat(80);

function readPackage(directory: string): z.infer<typeof packageSchema> {
  return packageSchema.parse(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')));
}

/** Name, version and licence of a package, with the texts its authors ask to pass on. */
function noticeOf(directory: string): string {
  const { name, version, license } = readPackage(directory);
  const texts = readdirSync(directory)
    .filter((file) => licenseFile.test(file))
    .toSorted()
    .map((file) => readFileSync(join(directory, file), 'utf8').trim());
  if (license === undefined && texts.length === 0) throw new Error(`${name} names no licence`);
  return [`${name} ${version}${license === undefined ? '' : ` (${license})`}`, ...texts].join(
    '\n\n',
  );
}

/** Directories of the packages that modules of the build come from. */
function packagesOf(files: Files): Set<string> {
  const ids = Object.values(files).flatMap(({ moduleIds = [] }) => moduleIds);
  return new Set(
    ids.flatMap((id) => packageDirectory.exec(id.replace(/^\0/, ''))?.[1] ?? []).filter(existsSync),
  );
}

/** What the app uses directly. Styles and fonts are part of the build, but no modules of it. */
function directPackages(app: string): string[] {
  return Object.keys(readPackage(app).dependencies)
    .filter((name) => !name.startsWith('@zukumi/'))
    .map((name) => join(app, 'node_modules', name));
}

/** The notices kept by hand, followed by those of every package that is part of the build. */
export function allNotices(app: string, own: string, files: Files): string {
  const notices = [...directPackages(app), ...packagesOf(files)].map(noticeOf);
  const sorted = [...new Set(notices)].toSorted((a, b) => (a < b ? -1 : 1));
  return `${[own.trim(), ...sorted].join(`\n\n${line}\n\n`)}\n`;
}

interface NoticesPlugin {
  readonly name: string;
  readonly applyToEnvironment: (environment: { readonly name: string }) => boolean;
  readonly generateBundle: (options: unknown, files: Files) => void;
}

/** Writes the licences of everything the browser gets to a file that is delivered with the app. */
export function licenseNotices(app: string, own: string, target: string): NoticesPlugin {
  return {
    name: 'license-notices',
    applyToEnvironment: ({ name }) => name === 'client',
    generateBundle: (_options, files) => {
      writeFileSync(target, allNotices(app, readFileSync(own, 'utf8'), files));
    },
  };
}
