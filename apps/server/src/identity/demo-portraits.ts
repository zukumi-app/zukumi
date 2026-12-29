import { createHash } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { readPortrait } from '../content.ts';
import { demoId, demoPersons } from './demo-persons.ts';

export interface DemoPortrait {
  /** Another one for another drawing, because browsers keep a picture by its id. */
  readonly id: Id;
  readonly account: Id;
  readonly key: string;
  readonly type: 'image/png';
  readonly bytes: Buffer;
  readonly checksum: Buffer;
}

/** Drawn for the demo, so that pictures can be tried without a sign-in service. */
export const demoPortraits: readonly DemoPortrait[] = demoPersons.map(({ id: account, key }) => {
  const bytes = readPortrait(key);
  const checksum = createHash('sha256').update(bytes).digest();
  const id = demoId(`portrait/${key}/${checksum.toString('hex')}`);
  return { id, account, key, type: 'image/png', bytes, checksum };
});
