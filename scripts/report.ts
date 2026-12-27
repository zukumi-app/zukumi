/** Prints findings and marks the run as failed if there are any. */
export function report(check: string, findings: readonly string[]): void {
  if (findings.length === 0) {
    process.stdout.write(`${check}: ok\n`);
    return;
  }
  process.stderr.write(`${check}: ${String(findings.length)} finding(s)\n`);
  for (const finding of findings) process.stderr.write(`  ${finding}\n`);
  process.exitCode = 1;
}
