import { Injectable } from '@nestjs/common';

/** Turns to `false` once and for all when the instance is about to end. */
@Injectable()
export class Readiness {
  private isEnding = false;

  get isAccepting(): boolean {
    return !this.isEnding;
  }

  stop(): void {
    this.isEnding = true;
  }
}
