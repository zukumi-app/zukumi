import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';

const folder = '.githooks';

// Git skips a hook that is not executable and says so only in passing.
const idle = readdirSync(folder).filter(
  (name) => (statSync(`${folder}/${name}`).mode & 0o111) === 0,
);
if (idle.length > 0) {
  const files = idle.map((name) => `${folder}/${name}`).join(' ');
  process.stderr.write(
    `Git would ignore these hooks, because they are not executable. Run this first:\n  chmod +x ${files}\n`,
  );
  process.exitCode = 1;
} else {
  execFileSync('git', ['config', 'core.hooksPath', folder]);
  process.stdout.write('The hooks are on. Every commit and every push is checked from now on.\n');
}
