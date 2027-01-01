import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { report } from './report.ts';

/** The word as tools write it, not as a part of the name of a file. */
const warning = /warn(ing)?s?(?![-./\w])/i;

/** The lines of an output that warn, without their colours. */
export function warningsIn(output: string): string[] {
  return stripVTControlCharacters(output)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => warning.test(line));
}

/** Shows an output while it is written, and hands over all of it. */
async function pass(from: Readable, to: NodeJS.WritableStream): Promise<string> {
  const parts: string[] = [];
  from.setEncoding('utf8');
  for await (const part of from) {
    const text = String(part);
    to.write(text);
    parts.push(text);
  }
  return parts.join('');
}

/** Runs a build that fails as soon as any tool in it warns. */
async function build(command: string, parameters: readonly string[]): Promise<void> {
  const running = spawn(command, parameters, { stdio: ['inherit', 'pipe', 'pipe'] });
  const ended = new Promise<number | null>((resolve, reject) => {
    running.on('error', reject);
    running.on('close', resolve);
  });
  const [status, ...outputs] = await Promise.all([
    ended,
    pass(running.stdout, process.stdout),
    pass(running.stderr, process.stderr),
  ]);
  report('build without warnings', outputs.flatMap(warningsIn));
  if (status !== 0) process.exitCode = 1;
}

if (import.meta.main) {
  const [command, ...parameters] = process.argv.slice(2);
  if (command === undefined) throw new Error('Name the command that builds');
  await build(command, parameters);
}
