import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  addDocker,
  goBack,
  leaveAtExchange,
  leaveUnfinished,
  recordOf,
  restore,
  root,
  saved,
  steps,
  unfinished,
  update,
  zukumi,
} from './deploy-support.ts';

const calls = () => readFileSync(join(root, 'calls'), 'utf8');
const forgetting =
  '/bin/rm dump -f /backup-exchange/database /backup-exchange/settings-key /backup-exchange/database.part /backup-exchange/settings-key.part';

it('with settings saved anew during an update should still keep others from starting', () => {
  writeFileSync(join(root, 'real-lock'), '');
  addDocker(`*' stop entry server keeper watch')
    cp deploy/settings.env new; mv new deploy/settings.env
    bash "$0" start >other 2>&1 || true ;;`);

  const { status } = update();

  expect(status).toBe(0);
  expect(readFileSync(join(root, 'other'), 'utf8')).toContain('somebody else is starting');
});

it('with a recovery that ends well should give people the backup', () => {
  const { status, output } = restore();

  expect(status).toBe(0);
  expect(output).not.toContain('People go on');
  expect(steps()).toEqual(['build', 'stop', 'tag', 'unpack', 'exchange', 'up', 'let in']);
});

it('with a connection that breaks off should delete what was unpacked and say how to go on', () => {
  addDocker("*' unpack-database '*) kill -HUP $$ ;;");

  const { status, output } = restore();

  expect(status).not.toBe(0);
  expect(calls().trimEnd().endsWith(forgetting)).toBe(true);
  expect(output).toContain('People go on with the database from before');
  expect(output).toContain('sudo deploy/zukumi start');
});

it('with no as the last answer should say once how to go on', () => {
  const { status, output } = restore('yes\nno');

  expect(status).toBe(1);
  expect(output).toContain('you have decided against it');
  expect(output.match(/People go on/g)).toHaveLength(1);
  expect(steps()).not.toContain('exchange');
});

it.each([
  ['the exchange', "*'alter database'*"],
  ['the key for the settings', "*'mv \"/$at-credentials'*"],
])('with a connection that breaks off during %s should still end well', (_step, pattern) => {
  addDocker(`${pattern}) kill -HUP $$ ;;`);

  const { status, output } = restore();

  expect(status).toBe(0);
  expect(output).not.toContain('People go on');
});

it.each(['restore', 'back'])(
  'with nobody left to read during the exchange of %s should still close what is kept',
  (command) => {
    if (command === 'back') leaveUnfinished('closed');

    leaveAtExchange(`${command === 'back' ? 'back' : `restore ${saved}`} ${join(root, 'key')}`);

    expect(calls().match(/--command=do \$\$ begin execute/g)).toHaveLength(2);
  },
);

it('with nobody left to read while going back should remember that only the start is missing', () => {
  leaveUnfinished('closed');

  leaveAtExchange(`back ${join(root, 'key')}`);

  expect(readFileSync(unfinished(), 'utf8')).toBe(recordOf('restored'));
});

it('with Ctrl+C should not reach what must happen as a whole', () => {
  writeFileSync(join(root, 'note-groups'), '');
  leaveUnfinished('closed');
  addDocker(`*' stop entry '*) perl -e 'print getpgrp, "\n"' >own ;;
    *'alter database'* | *' sh -euc for at '* | *'begin execute'*) perl -e 'print getpgrp, "\n"' >>groups ;;`);

  goBack();

  const groups = readFileSync(join(root, 'groups'), 'utf8').trim().split(/\s+/);
  expect(groups).toHaveLength(5);
  expect(groups).not.toContain(readFileSync(join(root, 'own'), 'utf8').trim());
});

it('with servers that fail after the exchange should not promise the database from before', () => {
  addDocker("*' --scale entry=0') exit 1 ;;");

  const { status, output } = restore();

  expect(status).toBe(1);
  expect(output).toContain('The backup is in use');
  expect(output).not.toContain('People go on');
});

it('with a way back that is interrupted should delete what was unpacked', () => {
  addDocker("*'--no-build --remove-orphans') exit 1 ;;");
  update();
  addDocker("*' unpack-database '*) kill -HUP $$ ;;");

  goBack();

  expect(calls().split(' unpack-database ').at(-1)).toContain(forgetting);
});

it('with nobody getting in and no update open should say in the status how to start', () => {
  addDocker("*' watch.js status') exit 1 ;; *'dist/watch.js status') exit 1 ;;");

  const { status, output } = zukumi('status');

  expect(status).toBe(1);
  expect(output).toContain('Zukumi stands still');
  expect(output).toContain('sudo deploy/zukumi start');
});

it('with people getting in should not say in the status that it stands still', () => {
  addDocker("*'dist/watch.js status') exit 1 ;; *'--status running entry') echo the-entry ;;");

  expect(zukumi('status').output).not.toContain('stands still');
});
