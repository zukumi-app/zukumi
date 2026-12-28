import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, inject, it, vi } from 'vitest';
import { Bus } from '../src/bus/bus.ts';
import type { BoardHint } from '../src/bus/hints.ts';
import { PresentPeople } from '../src/bus/present-people.ts';
import { BreakableLink } from './support/breakable-link.ts';

const patience = { timeout: 10_000, interval: 10 };
const hint: BoardHint = { type: 'changed', version: 2 };
let board: Id;
let link: BreakableLink;
let bus: Bus;
let otherBus: Bus;

// Everything here talks to a real Valkey.
beforeEach(async () => {
  Logger.overrideLogger(false);
  board = randomUUID();
  link = await BreakableLink.to(inject('busUrl'));
  bus = new Bus(link.url);
  otherBus = new Bus(inject('busUrl'));
  await vi.waitUntil(() => otherBus.isUp, patience);
});

afterEach(async () => {
  bus.onApplicationShutdown();
  otherBus.onApplicationShutdown();
  await link.cut();
});

it('with a confirmed subscription should lose no hint from then on', async () => {
  const received: BoardHint[] = [];

  bus.onBoardHint(
    board,
    (each) => {
      received.push(each);
    },
    () => {
      otherBus.tellBoard(board, hint);
    },
  );

  await vi.waitUntil(() => received.length > 0, patience);
  expect(received).toEqual([hint]);
});

it('Q-12: with the bus back after an outage should confirm again and deliver hints', async () => {
  const received: BoardHint[] = [];
  const confirmed = vi.fn<() => void>();
  bus.onBoardHint(
    board,
    (each) => {
      received.push(each);
    },
    confirmed,
  );
  await vi.waitUntil(() => confirmed.mock.calls.length === 1, patience);
  await link.cut();
  await vi.waitUntil(() => !bus.isUp, patience);

  await link.restore();

  await vi.waitUntil(() => confirmed.mock.calls.length === 2, patience);
  otherBus.tellBoard(board, hint);
  await vi.waitUntil(() => received.length > 0, patience);
  expect(received).toEqual([hint]);
});

it('BRD-01 AK2: with a report about people should let it expire by itself', async () => {
  const instance = randomUUID();
  const person = {
    id: randomUUID(),
    name: 'Aylin Torun',
    color: 'violet',
    label: null,
  } as const;
  const people = new PresentPeople(otherBus);
  people.report(board, instance, [person]);
  await vi.waitUntil(async () => (await people.on([board])).get(board)?.length === 1, patience);

  const remaining = await otherBus.store.call('HTTL', `present:${board}`, 'FIELDS', 1, instance);

  expect(remaining).toEqual([expect.toSatisfy((seconds) => seconds > 0 && seconds <= 10)]);
});

it('BRD-01 AK2: with nobody left should list nobody at once', async () => {
  const instance = randomUUID();
  const person = {
    id: randomUUID(),
    name: 'Aylin Torun',
    color: 'violet',
    label: null,
  } as const;
  const people = new PresentPeople(otherBus);
  people.report(board, instance, [person]);
  await vi.waitUntil(async () => (await people.on([board])).get(board)?.length === 1, patience);

  people.report(board, instance, []);

  await vi.waitUntil(async () => (await people.on([board])).get(board)?.length === 0, patience);
});

it('BRD-01 AK2: with the bus gone should list nobody instead of failing', async () => {
  const people = new PresentPeople(bus);
  await vi.waitUntil(() => bus.isUp, patience);
  await link.cut();
  await vi.waitUntil(() => !bus.isUp, patience);

  const present = await people.on([board]);

  expect(present).toEqual(new Map());
});
