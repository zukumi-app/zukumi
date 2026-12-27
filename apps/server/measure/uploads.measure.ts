import { randomUUID } from 'node:crypto';
import { limits } from '@zukumi/model';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { describeLoad, readMemoryPeaks } from './machine.ts';
import { createFilledBoard, createPeople } from './prepare.ts';
import { report } from './report.ts';

/** As many as one instance takes at once. */
const people = 4;
const uploadsPerPerson = 3;
const rounds = 5;

let database: Database;

beforeAll(() => {
  database = connect(inject('measuredDatabase'));
});

afterAll(async () => {
  await database.destroy();
});

/** Noise in the largest size allowed, in the best quality that is not too large. */
async function createLargestPicture(): Promise<Buffer> {
  const { imageEdge: edge, imageBytes } = limits;
  const noise = sharp({
    create: {
      ...{ width: edge, height: edge, channels: 3, background: '#808080' },
      noise: { type: 'gaussian', mean: 128, sigma: 40 },
    },
  });
  for (const quality of [98, 95, 92, 89, 86]) {
    const picture = await noise.clone().jpeg({ quality }).toBuffer();
    if (picture.length <= imageBytes) return picture;
  }
  throw new Error('No picture is small enough');
}

it('with as many of the largest pictures at once as allowed should keep the instance alive', async () => {
  const url = inject('instances')[0] ?? '';
  const picture = await createLargestPicture();
  const board = await createFilledBoard(database, 500);
  const senders = await createPeople(database, board, people);
  const before = await readMemoryPeaks();
  const statuses: number[] = [];

  for (let round = 0; round < rounds; round += 1) {
    const uploads = senders.flatMap(({ cookie }) =>
      Array.from({ length: uploadsPerPerson }, async () => {
        const response = await fetch(`${url}/api/boards/${board}/media/${randomUUID()}`, {
          method: 'PUT',
          body: new Uint8Array(picture),
          headers: { cookie, origin: url, 'content-type': 'image/jpeg' },
        });
        await response.arrayBuffer();
        return response.status;
      }),
    );
    statuses.push(...(await Promise.all(uploads)));
  }

  const after = await readMemoryPeaks();
  const { status: alive } = await fetch(`${url}/health/ready`);
  const count = (status: number): string =>
    String(statuses.filter((each) => each === status).length);
  report(`${String(people * uploadsPerPerson)} pictures at once, ${String(rounds)} times`, {
    'size of a picture, MB': picture.length / 1_000_000,
    'answers 201': count(201),
    'answers 429': count(429),
    'other answers': String(statuses.filter((each) => each !== 201 && each !== 429).length),
    'most memory of the instance before, MB': before.first,
    'most memory of the instance after, MB': after.first,
    'most memory of the database, MB': after.postgres,
    'load of the machine': describeLoad(),
  });
  expect(alive).toBe(200);
  expect(statuses).toContain(201);
});
