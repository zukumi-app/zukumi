/**
 * Loaded ahead of the tools in a check, so that a warning of Node.js fails it. Decides at the very end,
 * because a tool may set its exit code after the warning.
 */
let hasWarned = false;

process.on('warning', () => {
  hasWarned = true;
});

process.on('exit', (code) => {
  if (!hasWarned || code !== 0) return;
  process.stderr.write('A warning of Node.js counts as a failure here\n');
  process.exitCode = 1;
});
