import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseServer: string;
    busUrl: string;
  }
}

const file = fileURLToPath(new URL('compose.yml', import.meta.url));

function compose(...parameters: string[]): string {
  return execFileSync('docker', ['compose', '--file', file, ...parameters], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
}

export default function setup(project: TestProject): () => void {
  compose('up', '--wait', '--quiet-pull');
  project.provide('databaseServer', `postgres://test@${compose('port', 'postgres', '5432')}`);
  project.provide('busUrl', `redis://${compose('port', 'valkey', '6379')}`);
  return () => {
    compose('down', '--volumes');
  };
}
