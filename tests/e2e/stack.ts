import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const port = '7441';
const repository = fileURLToPath(new URL('../..', import.meta.url));

/** Set to test an instance that is already running. */
const running = process.env['ZUKUMI_ADDRESS'];

export const needsStack = running === undefined;
/** Where people work: the local stack and the preview. Tests would leave their boards there. */
const forbiddenPorts = ['7440', '7450'];
if (running !== undefined && forbiddenPorts.includes(new URL(running).port)) {
  throw new Error(`Tests never write to ${running}. Use a stack of their own on port ${port}.`);
}
/** Pages delivered without a server behind them can only be tested with invented answers. */
export const needsServer = process.env['ZUKUMI_WITHOUT_SERVER'] === undefined;
/** Known links to the demo boards exist only on a stack for people, so a run has to say it uses one. */
export const hasDemoLinks = process.env['ZUKUMI_ENV'] === 'local';
export const address = running ?? `http://127.0.0.1:${port}`;

/** Names the stack behind an address of its own, for tests that stop parts of it. */
export const project = process.env['ZUKUMI_PROJECT'] ?? 'zukumi-e2e';

/** Controls a stack of its own, so that tests never touch the data of the local one. */
export function compose(...parameters: string[]): void {
  execFileSync('docker', ['compose', '--project-name', project, ...parameters], {
    cwd: repository,
    env: { ...process.env, ZUKUMI_PORT: port, ZUKUMI_ENV: 'test' },
    stdio: 'inherit',
  });
}

/** Ends one of the two servers at once, as a crash would. */
export function killInstance(instance: 1 | 2): void {
  execFileSync('docker', ['kill', `${project}-server-${String(instance)}`], { stdio: 'ignore' });
}

/** Live connections an instance has opened so far. Only the stack itself can ask for it. */
export function connectionsOpenedBy(instance: 1 | 2): number {
  const read = `fetch('http://127.0.0.1:3000/health/metrics').then((r) => r.text()).then(console.log)`;
  const container = `${project}-server-${String(instance)}`;
  const metrics = execFileSync('docker', ['exec', container, '/nodejs/bin/node', '--eval', read]);
  const name = 'zukumi_connections_opened_total';
  const text = metrics.toString();
  if (!text.includes(`# TYPE ${name} counter`))
    throw new Error(`Instance ${String(instance)} does not count connections`);
  // Without a line of its own until the first one.
  return Number(new RegExp(`^${name} (\\d+)$`, 'm').exec(text)?.[1] ?? 0);
}

/** Starts what is missing and waits until it answers. Leaves everything else as it is. */
export function reviveInstances(): void {
  compose('up', '--detach', '--wait', '--no-build', '--no-recreate');
}
