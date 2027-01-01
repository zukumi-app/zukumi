import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  addDocker,
  goBack,
  leaveUnfinished,
  newer,
  recordOf,
  root,
  saved,
  steps,
  unfinished,
  update,
  zukumi,
} from './deploy-support.ts';

/** With the script of the version from before, which does not know about the record. */
function updateInAnotherWay(): void {
  leaveUnfinished('back');
  writeFileSync(join(root, 'head'), `${newer}\n`);
}

it('with somebody who has updated in another way since should not go back to the old backup', () => {
  updateInAnotherWay();

  const { status, output } = goBack();

  expect(status).toBe(1);
  expect(output).toContain(`The backup of ${saved} lacks what people have written meanwhile`);
  expect(steps()).toEqual([]);
  expect(existsSync(unfinished())).toBe(false);
});

it('with Git failing should keep the record of a way back', () => {
  updateInAnotherWay();
  writeFileSync(join(root, 'git-fails'), '');

  const { status, output } = zukumi('status');

  expect(status).toBe(1);
  expect(output).toContain('Git cannot tell which version this is');
  expect(readFileSync(unfinished(), 'utf8')).toBe(recordOf('back'));
});

it('with somebody who has updated in another way since should delete what was read from the backup', () => {
  updateInAnotherWay();

  zukumi('status');

  const calls = readFileSync(join(root, 'calls'), 'utf8');
  expect(calls).toContain(
    '/bin/rm dump -f /backup-exchange/database /backup-exchange/settings-key',
  );
  expect(calls).toContain('drop database if exists zukumi_recovered');
});

it('with something read from the backup that cannot be deleted should keep the record', () => {
  updateInAnotherWay();
  addDocker("*'/bin/rm dump'*) exit 1 ;;");

  const { status, output } = zukumi('status');

  expect(status).toBe(1);
  expect(output).toContain('what was read from the backup could not be deleted');
  expect(existsSync(unfinished())).toBe(true);
});

it('with somebody who has updated in another way since should say so once in the status', () => {
  updateInAnotherWay();

  const { status, output } = zukumi('status');

  expect(status).toBe(0);
  expect(output).toContain('Somebody has updated again since');
  expect(output).not.toContain('has not ended');
  expect(existsSync(unfinished())).toBe(false);
});

it('with somebody who has updated in another way since should update with a new backup', () => {
  updateInAnotherWay();

  const { status, output } = update();

  expect(status).toBe(0);
  expect(output).toContain('Somebody has updated again since');
  expect(steps()).toEqual(['build', 'stop', 'save', 'new', 'tag', 'up', 'let in']);
});

it('with somebody who goes back should ask with the time of the backup and what will be gone', () => {
  leaveUnfinished('open');

  const { output } = goBack('no');

  expect(output).toContain(`as they were at ${saved}`);
  expect(output).toContain('Everything written since then is gone from the boards');
  expect(steps()).toEqual([]);
});

it('with servers that fail while people get in should warn whoever goes back', () => {
  addDocker("*'--no-build --remove-orphans') exit 1 ;;");

  update();
  const { output } = goBack('no');

  expect(output).toContain('People may have worked after the update');
  expect(readFileSync(unfinished(), 'utf8')).toBe(recordOf('open'));
});

it('with somebody who goes back should bring back the version and the boards from before', () => {
  leaveUnfinished('closed');

  const { status, output } = goBack();

  expect(status).toBe(0);
  expect(output).not.toContain('People may have worked');
  expect(steps()).toEqual(['build', 'stop', 'old', 'tag', 'unpack', 'exchange', 'up', 'let in']);
  expect(existsSync(unfinished())).toBe(false);
});

it.each([
  ['the backup is read', "*' unpack-database '*) exit 1 ;;"],
  ['the databases are exchanged', "*'alter database'*) kill -HUP $ ;;"],
])('with going back interrupted while %s should start over', (_, lines) => {
  leaveUnfinished('closed');
  addDocker(lines);

  const { status, output } = goBack();

  expect(status).not.toBe(0);
  expect(output).toContain('sudo deploy/zukumi back /dev/shm/key.pem');
  expect(readFileSync(unfinished(), 'utf8')).toBe(recordOf('back'));
});

it('with a backup that was deleted after 30 days should say so and still finish the update', () => {
  leaveUnfinished('open');
  const record = recordOf('open').replace(saved, '2026-12-31T02-00-00Z');
  writeFileSync(unfinished(), record);

  const { status, output } = goBack();

  expect(status).toBe(1);
  expect(output).toContain('Nobody can go back any more. Finish the update');
  expect(steps()).toEqual([]);
  expect(readFileSync(unfinished(), 'utf8')).toBe(record);
  expect(update().status).toBe(0);
});

it('with backups that cannot be listed should not say that they are gone', () => {
  leaveUnfinished('open');
  addDocker("*' list') exit 1 ;;");

  const { status, output } = goBack();

  expect(status).toBe(1);
  expect(output).toContain('could not be listed');
  expect(output).not.toContain('30 days');
});

it('with an earlier attempt to go back should close and name every database from before', () => {
  leaveUnfinished('back');

  const { output } = goBack();

  const calls = readFileSync(join(root, 'calls'), 'utf8');
  for (const kept of ['zukumi_before_20270131030000', 'zukumi_before_20270131040000']) {
    expect(output).toContain(`sudo deploy/zukumi forget ${kept}`);
    expect(calls).toContain(`--dbname=${kept} --command=do $$ begin execute`);
  }
});

it('with keys that cannot be exchanged should not count as back yet', () => {
  leaveUnfinished('closed');
  addDocker("*' sh -euc for at '*) exit 1 ;;");

  const { status } = goBack();

  expect(status).not.toBe(0);
  expect(readFileSync(unfinished(), 'utf8')).toBe(recordOf('back'));
});

it.each(['check-backup KEY', `restore ${saved} KEY`, 'back KEY'])(
  'with a connection that breaks off during %s should leave no copy of the private key',
  (command) => {
    if (command.startsWith('back')) leaveUnfinished('closed');
    addDocker('*key-in-memory*) [ -e key-in-memory ] && touch was-there; kill -HUP $$ ;;');

    const { status } = zukumi(command.replace('KEY', join(root, 'key')), 'yes\nyes');

    expect(status).not.toBe(0);
    expect(existsSync(join(root, 'was-there'))).toBe(true);
    expect(existsSync(join(root, 'key-in-memory'))).toBe(false);
  },
);

it('with a machine that stopped while a key was in memory should delete the copy first', () => {
  leaveUnfinished('closed');

  goBack('no');

  const [first] = readFileSync(join(root, 'calls'), 'utf8').split('\n');
  expect(first).toBe('rm -f /dev/shm/zukumi-key.*');
});

it('with an update after all should delete what going back has read', () => {
  leaveUnfinished('back');

  update();

  const calls = readFileSync(join(root, 'calls'), 'utf8');
  expect(calls).toContain(
    '/bin/rm dump -f /backup-exchange/database /backup-exchange/settings-key',
  );
  expect(calls).toContain('drop database if exists zukumi_recovered');
});

it('with an update after going back halfway should close and name what may hold newer work', () => {
  leaveUnfinished('back');

  const { status, output } = update();

  const calls = readFileSync(join(root, 'calls'), 'utf8');
  expect(status).toBe(0);
  expect(output).toContain('What people wrote after the update may only be in one of these');
  expect(output).toContain('sudo deploy/zukumi forget zukumi_before_20270131040000');
  expect(calls).toContain('--dbname=zukumi_before_20270131040000 --command=do $$ begin execute');
  expect(calls).not.toContain('drop database zukumi_before_');
});

it('with an update after going back halfway and no other database should name none', () => {
  leaveUnfinished('back');
  writeFileSync(join(root, 'none-kept'), '');

  const { status, output } = update();

  expect(status).toBe(0);
  expect(output).not.toContain('REMEMBER');
  expect(output).not.toContain('WARNING');
});

it('with going back interrupted at the start should not bring back the boards again', () => {
  leaveUnfinished('restored');

  const { status, output } = zukumi('back');

  expect(status).toBe(0);
  expect(steps()).toEqual(['up', 'let in']);
  expect(output).toContain('forget zukumi_before_20270131030000');
  expect(existsSync(unfinished())).toBe(false);
});

it('with a start that fails after going back should remember that only the start is missing', () => {
  leaveUnfinished('back');
  addDocker("*' up '*'--scale entry=0') exit 1 ;;");

  const { output } = goBack();

  expect(output).toContain('Only the start is missing: sudo deploy/zukumi back');
  expect(readFileSync(unfinished(), 'utf8')).toBe(recordOf('restored'));
});

it('with the script under another name should name that one, because the other one may be older', () => {
  leaveUnfinished('closed');
  renameSync(join(root, 'deploy', 'zukumi'), join(root, 'deploy', 'zukumi-next'));
  addDocker("*' unpack-database '*) exit 1 ;;");

  const { status, output } = zukumi(`back ${join(root, 'key')}`, 'yes', 'zukumi-next');

  expect(status).toBe(1);
  expect(output).toContain('sudo deploy/zukumi-next update');
  expect(output).toContain('sudo deploy/zukumi-next back /dev/shm/key.pem');
  expect(output).not.toMatch(/deploy\/zukumi /);
});
