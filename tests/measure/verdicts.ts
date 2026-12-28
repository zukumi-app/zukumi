import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { percentile } from './frames/acting.ts';
import { type Measured, record } from './record.ts';

const rounds = Number(process.env['MEASURED_ROUNDS'] ?? '3');

/**
 * Notes for the table of all measurements which cases of a requirement have failed, and how long
 * browsers were without a connection. Used with `--reporter`.
 */
export default class Verdicts implements Reporter {
  readonly #losses: number[] = [];

  onTestEnd({ title, annotations }: TestCase, { status, annotations: noted }: TestResult): void {
    const [, requirement, subject] = /^([A-Z]+-\d+ AK\d+): (.*)$/.exec(title) ?? [];
    if (requirement === undefined || subject === undefined) return;
    record({
      ...{ requirement, subject, key: 'failed', unit: 'cases', limit: 0 },
      value: status === 'passed' ? 0 : 1,
    });
    const loss = [...annotations, ...noted].find(({ type }) => type === 'loss')?.description;
    if (loss !== undefined) this.#losses.push(Number.parseFloat(loss));
  }

  onEnd(): void {
    if (this.#losses.length === 0) return;
    const perRound = Math.ceil(this.#losses.length / rounds);
    const values = Array.from({ length: rounds }, (_, round): Measured => ({
      ...{ requirement: 'Q-13', subject: `${String(perRound)} losses of an instance` },
      ...{ key: 'reconnected', unit: 'ms', limit: 5000 },
      value: percentile(this.#losses.slice(round * perRound, (round + 1) * perRound), 0.95),
    }));
    record(...values);
  }
}
