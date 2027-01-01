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
  /** The wait while nothing is due. Without it, short enough for people who watch a countdown. */
  readonly everyMs?: number;
  /** Claims the next one that is due in the database, or returns `null`. */
  claim: (now: Date) => Promise<(() => Promise<void>) | null>;
  /** Cuts short what is under way and may be done later. The server is ending and waits for it. */
  stop?: () => void;
}

const intervalMs = 250;
/** For what nobody waits for. Every instance asks the database, also when nobody is there. */
export const unhurriedMs = 2000;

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
  private readonly askedAt = new Map<DueTask, number>();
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
      const now = this.clock.now().getTime();
      for (const task of this.tasks) if (this.isTurnOf(task, now)) this.track(this.claimAll(task));
    }, intervalMs);
  }

  /** Runs before the boards are finished, because a task may still change them. */
  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    this.isEnding = true;
    for (const task of this.tasks) task.stop?.();
    while (this.running.size > 0) await Promise.all(this.running);
  }

  /** By the clock of the server, which somebody may also have set back. */
  private isTurnOf(task: DueTask, now: number): boolean {
    if (this.beingClaimed.has(task)) return false;
    const { everyMs = 0 } = task;
    const isTurn = Math.abs(now - (this.askedAt.get(task) ?? 0)) >= everyMs;
    if (isTurn) this.askedAt.set(task, now);
    return isTurn;
  }

  /** Several can be due at the same moment. None of them waits for another one. */
  private async claimAll(task: DueTask): Promise<void> {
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
    } finally {
      // More may be waiting, so the next round asks at once.
      this.askedAt.delete(task);
    }
  }

  private track(work: Promise<void>): void {
    this.running.add(work);
    void work.finally(() => {
      this.running.delete(work);
    });
  }
}
