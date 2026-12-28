import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { Clock } from '../clock.ts';
import { describeError } from '../log.ts';
import { CLOCK } from '../tokens.ts';
import { Inject } from '../inject.ts';

/** Something that has to happen at a certain time, on exactly one instance. */
export interface DueTask {
  readonly name: string;
  /** Claims the next one that is due in the database, or returns `null`. */
  claim: (now: Date) => Promise<(() => Promise<void>) | null>;
}

const intervalMs = 250;

/**
 * Asks the database for due tasks. Nothing is kept in memory, so another instance takes over if this
 * one fails.
 */
@Injectable()
export class Deadlines implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(Deadlines.name);
  private readonly tasks: DueTask[] = [];
  private readonly beingClaimed = new Set<DueTask>();
  private readonly running = new Set<Promise<void>>();
  private timer: NodeJS.Timeout | undefined;
  private isEnding = false;

  private readonly clock: Clock;

  constructor(@Inject(CLOCK) clock: Clock) {
    this.clock = clock;
  }

  /** Has to be called before the server listens. */
  add(task: DueTask): void {
    this.tasks.push(task);
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      for (const task of this.tasks) this.track(this.claimAll(task));
    }, intervalMs);
  }

  /** Runs before the boards are finished, because a task may still change them. */
  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    this.isEnding = true;
    while (this.running.size > 0) await Promise.all(this.running);
  }

  /** Several can be due at the same moment. None of them waits for another one. */
  private async claimAll(task: DueTask): Promise<void> {
    if (this.beingClaimed.has(task)) return;
    this.beingClaimed.add(task);
    try {
      let work = await task.claim(this.clock.now());
      while (work !== null) {
        this.track(this.run(task, work));
        work = this.isEnding ? null : await task.claim(this.clock.now());
      }
    } catch (error) {
      this.logger.warn('looking for due tasks failed', {
        task: task.name,
        ...describeError(error),
      });
    } finally {
      this.beingClaimed.delete(task);
    }
  }

  private async run(task: DueTask, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error('due task failed', { task: task.name, ...describeError(error) });
    }
  }

  private track(work: Promise<void>): void {
    this.running.add(work);
    void work.finally(() => {
      this.running.delete(work);
    });
  }
}
