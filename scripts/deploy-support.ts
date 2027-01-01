import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach } from 'vitest';

export const saved = '2027-01-31T02-00-00Z';
export const [older, newer] = ['a'.repeat(40), 'b'.repeat(40)] as const;
const secrets = ['alarm-url', 'heartbeat-url', 'mail-password', 'oidc-client-secret'];
let tools: string;
/** The directory of the test. */
export let root: string;

/** Lets Docker end single steps in another way. */
export function addDocker(lines: string): void {
  writeFileSync(join(root, 'docker-steps'), `case "$*" in\n${lines}\nesac\n`);
}

// Stand-ins as functions of the shell, because dozens of programs for each test would take long. They
// start in the directory of the test and keep there what differs.
const standIns = `
id() { echo 0; }
flock() {
  [ ! -e busy ] && { [ ! -e real-lock ] ||
    perl -MFcntl=:flock -e 'open(my $f, "<&=", 9) or die; exit !flock($f, LOCK_EX | LOCK_NB)'; }
}
sync() { [ ! -e full ]; }
# Reads the settings, which happens for every call of Docker.
sed() {
  local key=\${2#s/^} line
  key=\${key%//p}
  while read -r line; do [[ "$line" != "$key"* ]] || echo "\${line#"$key"}"; done <"$3"
}
mktemp() { echo "$PWD/key-in-memory"; }
install() {
  [ "$1" != -d ] || { mkdir -p backups/recoveries; return; }
  while [ $# -gt 2 ]; do shift; done
  echo "$(<"$1")" >"$2"
}
readlink() { echo "$2"; }
dirname() { echo "\${1%/*}"; }
date() { [ ! -e real-times ] || [ "$1" != -r ] || { command date "$@"; return; }; echo 20270131050000; }
mkdir() { [ -d "\${!#}" ] || command mkdir "$@"; }
git() {
  echo "git $*" >>calls
  case "$*" in
    'tag '*) echo v0.4.0 ;;
    'checkout '*)
      [ ! -e hang-up ] || kill -HUP $$
      [ ! -e note-groups ] || perl -e 'print getpgrp, "\n"' >>groups
      [ -e in-the-way ] || echo "\${!#}" >head
      ;;
    'rev-parse HEAD') [ ! -e git-fails ] || return 1; [ ! -e head ] || { echo "$(<head)"; return; }; echo ${older} ;;
    'rev-parse '*) echo ${newer} ;;
    'describe '*'${newer}') echo v0.4.0 ;;
    'describe '*) echo v0.3.0 ;;
  esac
  [ ! -e in-the-way ] || [ "$1" != checkout ]
}
rm() {
  [[ "$*" != *' /dev/shm/'* ]] || echo "rm $*" >>calls
  local each
  for each; do [ ! -e "$each" ] || { command rm "$@"; return; }; done
}
docker() (
  echo "docker $*" >>calls
  case "$*" in
    *' version '*) echo 2.40.0 ;;
    *' list')
      made=', "${saved}"'
      # Not there before an update has made it. The last one is from a clock that was ahead.
      [ "$command" != update ] || [ -e saved-now ] || made=
      echo '{ "backups": ["2027-01-30T02-00-00Z"'"$made"', "2031-01-01T02-00-00Z"] }' ;;
    *'backup.js now') : >saved-now ;;
    *' ps --all --quiet watch') echo the-watch ;;
    *'select datname'*) [ -e none-kept ] || printf '%s\\n' zukumi_before_20270131030000 zukumi_before_20270131040000 ;;
  esac
  [ ! -e docker-steps ] || . ./docker-steps
)
`;

beforeAll(() => {
  tools = mkdtempSync(join(tmpdir(), 'zukumi-tools-'));
  writeFileSync(join(tools, 'stand-ins'), standIns);
});

afterAll(() => {
  rmSync(tools, { recursive: true });
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'zukumi-update-'));
  mkdirSync(join(root, 'deploy', 'secrets'), { recursive: true });
  for (const name of secrets) writeFileSync(join(root, 'deploy', 'secrets', name), '');
  copyFileSync(new URL('../deploy/zukumi', import.meta.url), join(root, 'deploy', 'zukumi'));
  writeFileSync(join(root, 'deploy', 'settings.env'), `ZUKUMI_BACKUPS=${root}/backups\n`);
  writeFileSync(join(root, 'key'), 'a private key');
  return () => {
    rmSync(root, { recursive: true });
  };
});

interface Result {
  readonly status: number | null;
  readonly output: string;
}

export function zukumi(command: string, answer = 'yes', script = 'zukumi'): Result {
  const words = [join(root, 'deploy', script), ...command.split(' ')];
  const { status, stdout, stderr } = spawnSync('bash', words, {
    encoding: 'utf8',
    input: `${answer}\n`,
    env: { PATH: process.env['PATH'], BASH_ENV: join(tools, 'stand-ins') },
  });
  return { status, output: `${stdout}${stderr}` };
}

export const update = (answer?: string): Result => zukumi('update', answer);
export const goBack = (answer = 'yes\nyes'): Result => zukumi(`back ${join(root, 'key')}`, answer);
export const restore = (answer = 'yes\nyes'): Result =>
  zukumi(`restore ${saved} ${join(root, 'key')}`, answer);
export const unfinished = (): string => join(root, 'deploy', 'unfinished-update', 'state');
export const recordOf = (progress: string): string => `${older} ${newer} ${saved} ${progress}\n`;

export function leaveUnfinished(progress: string): void {
  mkdirSync(join(root, 'deploy', 'unfinished-update'));
  writeFileSync(unfinished(), recordOf(progress));
}

/** Runs it with somebody who reads until the exchange begins and is gone before it has happened. */
export function leaveAtExchange(command: string): void {
  addDocker(`*'alter database'*) until [ -e gone ]; do sleep 0.02; done ;;
    *' --scale entry=0') exit 1 ;;`);
  const reader = 'while read -r line; do [[ $line != 6/6* ]] || break; done; exec <&-; : >"$0"';
  spawnSync(
    'bash',
    [
      '-c',
      `"$@" 2>&1 | bash -c '${reader}' "$0"`,
      join(root, 'gone'),
      'bash',
      join(root, 'deploy', 'zukumi'),
      ...command.split(' '),
    ],
    {
      input: 'yes\nyes\n',
      env: { PATH: process.env['PATH'], BASH_ENV: join(tools, 'stand-ins') },
    },
  );
}

/** The steps that matter, in their order. */
export function steps(): string[] {
  const known = {
    build: /^docker build/,
    stop: /compose .* stop entry server keeper watch$/,
    save: /backup\.js now$/,
    new: new RegExp(`^git checkout --quiet --no-overwrite-ignore ${newer}$`),
    old: new RegExp(`^git checkout --quiet --no-overwrite-ignore ${older}$`),
    unpack: / unpack-database /,
    exchange: /alter database/,
    tag: /^docker tag /,
    up: / up .*--no-build.* --scale entry=0$/,
    'let in': / up .*--no-build.* --remove-orphans$/,
    'go on': /compose .* start entry server keeper watch$/,
  };
  const calls = readFileSync(join(root, 'calls'), 'utf8').split('\n');
  return calls.flatMap((call) =>
    Object.entries(known)
      .filter(([, pattern]) => pattern.test(call))
      .map(([name]) => name),
  );
}
