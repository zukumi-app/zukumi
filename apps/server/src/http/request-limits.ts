import {
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Clock } from '../clock.ts';
import { CLOCK, REQUESTS_PER_MINUTE } from '../tokens.ts';
import { RateLimiter } from './rate-limiter.ts';
import { Inject } from '../inject.ts';

const cleanupIntervalMs = 60_000;
/** Counted by all instances together, and by each one in case they cannot. */
export const objectInfosPerMinute = 20;

/** Twice the people of the largest list. */
const peoplePicturesPerMinute = 1000;

/** Limits per minute and instance. */
@Injectable()
export class RequestLimits implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly perPerson: RateLimiter;
  /** Apart from all others, because a list of many people asks for all their pictures at once. */
  readonly peoplePicturesPerPerson: RateLimiter;
  readonly dataExportsPerPerson: RateLimiter;
  readonly searchesPerPerson: RateLimiter;
  readonly imagesPerPerson: RateLimiter;
  /** Enough to look at some objects, but not to find out what everybody does. */
  readonly objectInfosPerPerson: RateLimiter;
  /** For requests that store all contents of a board once more. */
  readonly boardCopiesPerPerson: RateLimiter;
  /** By the hour, for keeping and restoring. Safeguards do not count. */
  readonly versionsPerPerson: RateLimiter;
  /** More than anybody needs. Each one stores a whole board and keeps others from writing meanwhile. */
  readonly safeguardsPerPerson: RateLimiter;
  readonly commentsPerPerson: RateLimiter;
  /** These two count by the hour. */
  readonly problemReportsPerPerson: RateLimiter;
  readonly objectReportsPerPerson: RateLimiter;
  /** High, because many people can share the address of a company proxy. */
  readonly signInsPerAddress: RateLimiter;
  readonly failedSignInsPerAddress: RateLimiter;
  private cleanup: NodeJS.Timeout | undefined;

  constructor(@Inject(CLOCK) clock: Clock, @Inject(REQUESTS_PER_MINUTE) requestsPerMinute: number) {
    this.perPerson = new RateLimiter(requestsPerMinute, clock);
    this.peoplePicturesPerPerson = new RateLimiter(peoplePicturesPerMinute, clock);
    this.dataExportsPerPerson = new RateLimiter(5, clock);
    this.searchesPerPerson = new RateLimiter(30, clock);
    this.imagesPerPerson = new RateLimiter(60, clock);
    this.objectInfosPerPerson = new RateLimiter(objectInfosPerMinute, clock);
    this.boardCopiesPerPerson = new RateLimiter(30, clock);
    this.versionsPerPerson = new RateLimiter(60, clock, 60 * 60);
    this.safeguardsPerPerson = new RateLimiter(20, clock);
    this.commentsPerPerson = new RateLimiter(60, clock);
    this.problemReportsPerPerson = new RateLimiter(10, clock, 60 * 60);
    this.objectReportsPerPerson = new RateLimiter(20, clock, 60 * 60);
    this.signInsPerAddress = new RateLimiter(300, clock);
    this.failedSignInsPerAddress = new RateLimiter(20, clock);
  }

  onApplicationBootstrap(): void {
    this.cleanup = setInterval(() => {
      this.perPerson.forgetEnded();
      this.peoplePicturesPerPerson.forgetEnded();
      this.dataExportsPerPerson.forgetEnded();
      this.searchesPerPerson.forgetEnded();
      this.imagesPerPerson.forgetEnded();
      this.objectInfosPerPerson.forgetEnded();
      this.boardCopiesPerPerson.forgetEnded();
      this.versionsPerPerson.forgetEnded();
      this.safeguardsPerPerson.forgetEnded();
      this.commentsPerPerson.forgetEnded();
      this.problemReportsPerPerson.forgetEnded();
      this.objectReportsPerPerson.forgetEnded();
      this.signInsPerAddress.forgetEnded();
      this.failedSignInsPerAddress.forgetEnded();
    }, cleanupIntervalMs);
  }

  onApplicationShutdown(): void {
    clearInterval(this.cleanup);
  }
}
