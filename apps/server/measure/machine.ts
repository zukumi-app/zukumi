import { execFile } from 'node:child_process';
import { availableParallelism, loadavg } from 'node:os';
import { keysOf, pairsOf, recordOf } from '@zukumi/model';

function run(command: string, values: readonly string[]): Promise<{ readonly stdout: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, values, (error, stdout) => {
      if (error === null) resolve({ stdout });
      else reject(new Error(`${command} failed`, { cause: error }));
    });
  });
}

const script = "process.stdout.write(require('node:fs').readFileSync('/sys/fs/cgroup/cpu.stat'))";
/** The instances have no shell, only the runtime. */
const readers = {
  first: ['/nodejs/bin/node', '--eval', script],
  second: ['/nodejs/bin/node', '--eval', script],
  postgres: ['cat', '/sys/fs/cgroup/cpu.stat'],
  valkey: ['cat', '/sys/fs/cgroup/cpu.stat'],
} as const;
export type Service = keyof typeof readers;

/** Since the start of the container. */
export interface ProcessorTime {
  readonly at: number;
  readonly usedMs: number;
  /** Time in which it was held back, because it had used up its share. */
  readonly throttledMs: number;
}

function forAll<Value>(found: ReadonlyMap<Service, Value>): Record<Service, Value> {
  return recordOf(keysOf(readers), (service) => {
    const value = found.get(service);
    if (value === undefined) throw new Error(`Nothing was read of ${service}`);
    return value;
  });
}

export async function readProcessorTimes(): Promise<Record<Service, ProcessorTime>> {
  const times = await Promise.all(
    pairsOf(readers).map(async ([service, command]) => {
      const { stdout } = await run('docker', [
        ...['exec', `zukumi-measure-${service}-1`],
        ...command,
      ]);
      const values = new Map(
        stdout.split('\n').map((line) => {
          const [name = '', value = ''] = line.split(' ');
          return [name, value];
        }),
      );
      const inMs = (name: string): number => Number(values.get(name) ?? 0) / 1000;
      return [
        service,
        { at: performance.now(), usedMs: inMs('usage_usec'), throttledMs: inMs('throttled_usec') },
      ] as const;
    }),
  );
  return forAll(new Map(times));
}

/** The most memory each container has held since its start, in megabytes, with what it keeps of files. */
export async function readMemoryPeaks(): Promise<Record<Service, number>> {
  const path = '/sys/fs/cgroup/memory.peak';
  const print = `process.stdout.write(require('node:fs').readFileSync('${path}'))`;
  const peaks = await Promise.all(
    pairsOf(readers).map(async ([service, [program]]) => {
      const command = program === 'cat' ? [program, path] : [program, '--eval', print];
      const { stdout } = await run('docker', [
        ...['exec', `zukumi-measure-${service}-1`],
        ...command,
      ]);
      return [service, Number(stdout) / 1_000_000] as const;
    }),
  );
  return forAll(new Map(peaks));
}

/** Percent of one core, over the whole time between two readings. */
export function shareOf(
  before: ProcessorTime,
  after: ProcessorTime,
  what: 'usedMs' | 'throttledMs',
): number {
  return (100 * (after[what] - before[what])) / (after.at - before.at);
}

/** Tells whether other programs may have slowed the measurement down. */
export function describeLoad(): string {
  const [lastMinute = 0] = loadavg();
  return `${lastMinute.toFixed(0)} on ${String(availableParallelism())} cores`;
}
