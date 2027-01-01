import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  addDocker,
  leaveUnfinished,
  recordOf,
  root,
  steps,
  unfinished,
  update,
  zukumi,
} from './deploy-support.ts';

it('with an update should stop all servers before the backup and until the new version starts', () => {
  const { status, output } = update();

  expect(status).toBe(0);
  expect(steps()).toEqual(['build', 'stop', 'save', 'new', 'tag', 'up', 'let in']);
  expect(existsSync(unfinished())).toBe(false);
  expect(output).toContain('Zukumi v0.4.0 runs.');
});

it('with a backup that fails should never take an older one instead', () => {
  addDocker("*'backup.js now') command rm saved-now; exit 1 ;;");

  const { status, output } = update();

  expect(status).toBe(1);
  expect(output).toContain('the backup has failed');
  expect(output).not.toContain('is complete');
  expect(existsSync(unfinished())).toBe(false);
});

it('with no new backup in the list should go on with the version from before', () => {
  addDocker("*'backup.js now') command rm saved-now ;;");

  const { status, output } = update();

  expect(status).toBe(1);
  expect(output).toContain('is not in the list');
  expect(steps()).toEqual(['build', 'stop', 'save', 'go on']);
  expect(existsSync(unfinished())).toBe(false);
});

it('with no as the answer should neither build nor stop anything', () => {
  const { status } = update('no');

  expect(status).toBe(1);
  expect(steps()).toEqual([]);
});

it('with a new version that cannot be built should let people go on', () => {
  addDocker('build*) exit 1 ;;');

  const { status } = update();

  expect(status).not.toBe(0);
  expect(steps()).toEqual(['build']);
});

it.each([
  ['servers that do not stop', "*' stop entry'*) exit 1 ;;", ['build', 'stop', 'go on']],
  ['a failed backup', "*'backup.js now') exit 1 ;;", ['build', 'stop', 'save', 'go on']],
  [
    'somebody who interrupts the backup',
    "*'backup.js now') kill -INT $ ;;",
    ['build', 'stop', 'save', 'go on'],
  ],
  [
    'a connection that breaks off',
    "*'backup.js now') kill -HUP $ ;;",
    ['build', 'stop', 'save', 'go on'],
  ],
])('with %s should go on with the version from before', (_, lines, expected) => {
  addDocker(lines);

  const { status, output } = update();

  expect(status).not.toBe(0);
  expect(steps()).toEqual(expected);
  expect(output).toContain('people can go on with the version from before');
  expect(existsSync(unfinished())).toBe(false);
});

it('with nobody left to read should start the servers without writing anything meanwhile', () => {
  addDocker("*'backup.js now') exit 1 ;; *' start entry'*) echo written; echo written >&2 ;;");

  expect(update().output).not.toContain('written');
});

it('with servers that do not come back should name the command that starts them', () => {
  addDocker("*'backup.js now' | *' start entry'*) exit 1 ;;");

  expect(update().output).toContain('Start it with: sudo deploy/zukumi start');
});

it.each([
  ['a new version that does not start', "*' up '*) exit 1 ;;"],
  ['somebody who interrupts its start', "*' up '*) kill -INT $ ;;"],
  ['a connection that breaks off meanwhile', "*' up '*) kill -HUP $ ;;"],
])('with %s should say how to go back to the backup', (_, lines) => {
  addDocker(lines);

  const { status, output } = update();

  expect(status).not.toBe(0);
  expect(steps()).toEqual(['build', 'stop', 'save', 'new', 'tag', 'up']);
  expect(output).toContain('finish it with: sudo deploy/zukumi update');
  expect(output).toContain('sudo deploy/zukumi back /dev/shm/key.pem');
  expect(readFileSync(unfinished(), 'utf8')).toBe(recordOf('closed'));
});

it('with a new version that does not start should let the watch raise the alarm', () => {
  addDocker("*' up '*) exit 1 ;;");

  update();

  expect(readFileSync(join(root, 'calls'), 'utf8')).toContain('docker start the-watch');
});

it('with a full disk before the new version should go on with the version from before', () => {
  writeFileSync(join(root, 'full'), '');

  const { status } = update();

  expect(status).not.toBe(0);
  expect(steps()).toEqual(['build', 'stop', 'save', 'go on']);
  expect(existsSync(unfinished())).toBe(false);
});

it('with a connection that breaks off while the version changes should not stop in between', () => {
  writeFileSync(join(root, 'hang-up'), '');

  const { status, output } = update();

  expect(status).toBe(0);
  expect(output).not.toContain('Nothing was changed');
  expect(steps()).toEqual(['build', 'stop', 'save', 'new', 'tag', 'up', 'let in']);
});

it('with a file in the way should go on with the version from before and leave no record', () => {
  writeFileSync(join(root, 'in-the-way'), '');

  const { status } = update();

  expect(status).not.toBe(0);
  expect(steps()).toEqual(['build', 'stop', 'save', 'new', 'go on']);
  expect(existsSync(unfinished())).toBe(false);
});

it.each(['closed', 'open', 'back'])(
  'with an update that has ended early (%s) should do the rest with the backup from before',
  (progress) => {
    leaveUnfinished(progress);

    const { status, output } = update();

    expect(status).toBe(0);
    expect(output).toContain('Zukumi v0.4.0 runs.');
    expect(steps()).toEqual(['build', 'stop', 'new', 'tag', 'up', 'let in']);
    expect(existsSync(unfinished())).toBe(false);
  },
);

it('with an update that has not ended should say so in the status', () => {
  leaveUnfinished('closed');

  const { status, output } = zukumi('status');

  expect(status).toBe(1);
  expect(output).toContain('sudo deploy/zukumi back /dev/shm/key.pem');
});

it.each(['start', 'restore', 'update v0.5.0'])(
  'with an update that has not ended should refuse %s',
  (command) => {
    leaveUnfinished('closed');

    const { status, output } = zukumi(command);

    expect(status).toBe(1);
    expect(output).toContain('has not ended');
    expect(readFileSync(unfinished(), 'utf8')).toBe(recordOf('closed'));
  },
);

it('with a record that cannot be read should change nothing', () => {
  leaveUnfinished('clo');

  const { status, output } = update();

  expect(status).toBe(1);
  expect(output).toContain('cannot be read');
  expect(steps()).toEqual([]);
});

it.each(['update', 'back', 'start', 'stop', 'restore'])(
  'with somebody else at work should not begin to %s',
  (command) => {
    writeFileSync(join(root, 'busy'), '');

    const { status, output } = zukumi(command);

    expect(status).toBe(1);
    expect(output).toContain('somebody else');
    expect(existsSync(join(root, 'calls'))).toBe(false);
  },
);

it('with a file for a secret missing should make it before the start and keep the others', () => {
  const place = join(root, 'deploy', 'secrets');
  rmSync(join(place, 'mail-password'));
  writeFileSync(join(place, 'alarm-url'), 'https://alarms.example.org');

  const { status } = zukumi('start');

  expect(status).toBe(0);
  expect(existsSync(join(place, 'mail-password'))).toBe(true);
  expect(readFileSync(join(place, 'alarm-url'), 'utf8')).toBe('https://alarms.example.org');
});

it('with a container that was only half replaced should remove it before anything starts', () => {
  addDocker(
    "*' label=com.docker.compose.replace '*) [ -e removed ] || echo half ;; 'rm half') : >removed ;;",
  );

  expect(update().status).toBe(0);

  const calls = readFileSync(join(root, 'calls'), 'utf8');
  expect(calls).toContain('label=com.docker.compose.project=zukumi ');
  expect(calls.match(/^docker rm half$/gm)).toHaveLength(1);
  expect(calls.indexOf('docker rm half')).toBeLessThan(calls.search(/ up --detach/));
});

it('with a part that does not start should stop waiting and say where to look', () => {
  addDocker("*' up '*) exit 1 ;;");

  const { status, output } = update();

  expect(status).toBe(1);
  expect(output).toContain(
    'has not started within 30 minutes. See why with: sudo deploy/zukumi logs',
  );
  const starts = readFileSync(join(root, 'calls'), 'utf8').match(/^docker .* up .*$/gm) ?? [];
  expect(starts.length).toBeGreaterThan(0);
  expect(starts.every((each) => each.includes(' --wait-timeout '))).toBe(true);
});
