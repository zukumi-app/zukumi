import { Injectable, Logger } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import { objectInfosPerMinute, RequestLimits } from '../http/request-limits.ts';
import { describeError } from '../log.ts';
import { CLOCK } from '../tokens.ts';
import { Inject } from '../inject.ts';

const windowSeconds = 60;

/**
 * Keeps people from finding out what everybody does by asking for one object after the other. All
 * instances count together. Without the bus, each one counts on its own.
 */
@Injectable()
export class AskingLimit {
  private readonly logger = new Logger(AskingLimit.name);

  private readonly clock: Clock;
  private readonly bus: Bus;
  private readonly limits: RequestLimits;

  constructor(
    @Inject(CLOCK) clock: Clock,
    @Inject(Bus) bus: Bus,
    @Inject(RequestLimits) limits: RequestLimits,
  ) {
    this.clock = clock;
    this.bus = bus;
    this.limits = limits;
  }

  /** `false` if the person has used up the limit. */
  async take(person: Id): Promise<boolean> {
    if (!this.limits.objectInfosPerPerson.take(person)) return false;
    if (!this.bus.isUp) return true;
    const window = Math.floor(this.clock.now().getTime() / (windowSeconds * 1000));
    const key = `object-info:${person}:${String(window)}`;
    try {
      const answers = await this.bus.store.multi().incr(key).expire(key, windowSeconds).exec();
      return Number(answers?.[0]?.[1] ?? 0) <= objectInfosPerMinute;
    } catch (error) {
      this.logger.warn('count not readable', describeError(error));
      return true;
    }
  }
}
