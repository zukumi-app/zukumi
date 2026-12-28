import {
  limits,
  type Id,
  type Seq,
  type SentTransaction,
  type TransactionResult,
} from '@zukumi/model';
import type { AppliedSubmissions, Submission } from './apply-submissions.ts';

interface Waiting {
  readonly actor: Id;
  readonly transactions: readonly SentTransaction[];
  /** One for each transaction that is done. */
  readonly results: TransactionResult[];
  chain: ReadonlyMap<string, Seq>;
  readonly resolve: (results: TransactionResult[]) => void;
  readonly reject: (error: unknown) => void;
}

/**
 * Submissions that wait to be written, in the order they arrived. They are written in steps. A step
 * may end in the middle of a submission and take only a part of what it was given.
 */
export class WriteQueue {
  private readonly waiting: Waiting[] = [];
  /** After a refusal, single transactions show which of them the database does not take. */
  private singleSteps = 0;

  get isEmpty(): boolean {
    return this.waiting.length === 0;
  }

  add(actor: Id, transactions: readonly SentTransaction[]): Promise<TransactionResult[]> {
    return new Promise((resolve, reject) => {
      this.waiting.push({ actor, transactions, results: [], chain: new Map(), resolve, reject });
    });
  }

  /** What to write next. The other functions expect the same step again. */
  nextStep(): Submission[] {
    let room = this.singleSteps > 0 ? 1 : limits.transactionsPerMessage;
    const step: Submission[] = [];
    for (const { actor, transactions, results, chain } of this.waiting) {
      if (room === 0) break;
      const next = transactions.slice(results.length, results.length + room);
      step.push({ actor, transactions: next, chain });
      room -= next.length;
    }
    return step;
  }

  /** Takes over what was written and answers whoever is done. */
  advance({ results, chains }: Pick<AppliedSubmissions, 'results' | 'chains'>): void {
    results.forEach((done, index) => {
      const waiting = this.waiting[index];
      if (waiting === undefined) return;
      waiting.results.push(...done);
      waiting.chain = chains[index] ?? waiting.chain;
    });
    this.singleSteps = Math.max(0, this.singleSteps - 1);
    this.answerDone();
  }

  /**
   * The database refuses something in the step. Returns the id of the transaction if it was the only
   * one, which is then answered as invalid. Otherwise the same transactions follow one by one.
   */
  refuse(step: readonly Submission[]): Id | null {
    const transactions = step.flatMap((submission) => submission.transactions);
    const [refused] = transactions;
    if (refused === undefined || transactions.length > 1) {
      this.singleSteps = transactions.length;
      return null;
    }
    const { id } = refused;
    this.advance({
      results: step.map((submission) =>
        submission.transactions.map(() => ({
          transaction: id,
          status: 'rejected',
          reason: 'invalid',
        })),
      ),
      chains: [],
    });
    return id;
  }

  /** Nobody knows what the database has saved, so the browsers have to ask again. */
  abandon(step: readonly Submission[], error: unknown): void {
    for (const { reject } of this.waiting.splice(0, step.length)) reject(error);
    this.singleSteps = 0;
  }

  private answerDone(): void {
    while (this.waiting[0]?.results.length === this.waiting[0]?.transactions.length) {
      const done = this.waiting.shift();
      if (done === undefined) return;
      done.resolve(done.results);
    }
  }
}
