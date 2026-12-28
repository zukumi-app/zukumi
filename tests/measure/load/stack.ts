import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const port = '7462';
const project = 'zukumi-messung';
const repository = fileURLToPath(new URL('../../..', import.meta.url));

export const address = `http://127.0.0.1:${port}`;

function docker(...parameters: string[]): string {
  return execFileSync('docker', parameters, {
    cwd: repository,
    encoding: 'utf8',
    env: { ...process.env, ZUKUMI_PORT: port, ZUKUMI_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
}

function compose(...parameters: string[]): string {
  const files = ['docker-compose.yml', 'tests/measure/load/compose.yml'];
  return docker(
    'compose',
    ...['--project-name', project],
    ...files.flatMap((file) => ['--file', file]),
    ...parameters,
  );
}

/** Builds and starts the real stack with two instances, and removes it with all its data. */
export default function setup(): () => void {
  compose('up', '--build', '--wait', '--quiet-pull', '--quiet-build');
  process.env['MEASURED_DATABASE'] =
    `postgres://zukumi@${compose('port', 'postgres', '5432')}/zukumi`;
  process.env['MEASURED_IMAGE'] = docker(
    'image',
    'inspect',
    '--format',
    '{{.Id}}',
    `${project}:local`,
  );
  return () => {
    compose('down', '--volumes');
    docker('image', 'rm', `${project}:local`);
  };
}
