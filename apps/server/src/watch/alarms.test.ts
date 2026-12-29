import { expect, it } from 'vitest';
import { Alarms } from './alarms.ts';
import type { Finding } from './findings.ts';

const start = new Date('2027-01-31T12:00:00.000Z');
const after = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
const disk: Finding = { code: 'disk_low', detail: 'data: 9.0 GB free, 9 %' };
const down: Finding = { code: 'server_down', detail: '0 of 2 ready' };

/** Says what is due and takes it as told. */
function tell(alarms: Alarms, findings: readonly Finding[], minutes: number): string | undefined {
  const { message, confirm } = alarms.next(findings, after(minutes));
  confirm();
  return message?.text;
}

it('with something new should tell it once', () => {
  const alarms = new Alarms('board.example.org');

  const told = [tell(alarms, [disk], 0), tell(alarms, [disk], 1)];

  expect(told).toEqual([
    'Zukumi on board.example.org\nALARM Little space is left on a disk (data: 9.0 GB free, 9 %)',
    undefined,
  ]);
});

it('with nobody told should try again with the next look', () => {
  const alarms = new Alarms('board.example.org');
  alarms.next([disk], after(0));

  expect(tell(alarms, [disk], 1)).toContain('ALARM');
});

it('with a server that starts anew should wait before it tells anybody', () => {
  const alarms = new Alarms('board.example.org');

  const told = [0, 1, 2].map((minutes) => tell(alarms, [down], minutes));

  expect(told).toEqual([undefined, undefined, expect.stringContaining('No server answers')]);
});

it('with something that was over before anybody was told should say nothing', () => {
  const alarms = new Alarms('board.example.org');

  const told = [tell(alarms, [down], 0), tell(alarms, [], 1), tell(alarms, [down], 2)];

  expect(told).toEqual([undefined, undefined, undefined]);
});

it('with something over should say so once', () => {
  const alarms = new Alarms('board.example.org');
  tell(alarms, [disk], 0);

  const told = [tell(alarms, [], 1), tell(alarms, [], 2)];

  expect(told).toEqual([
    'Zukumi on board.example.org\nOVER Little space is left on a disk',
    undefined,
  ]);
});

it('with something that lasts should remind once a day', () => {
  const alarms = new Alarms('board.example.org');
  tell(alarms, [disk], 0);

  const told = [23 * 60, 24 * 60, 25 * 60].map((minutes) => tell(alarms, [disk], minutes));

  expect(told).toEqual([undefined, expect.stringContaining('ALARM'), undefined]);
});
