const mebibyte = 1024 * 1024;
const perSecond = 2 * mebibyte;
const burst = 4 * mebibyte;

/**
 * How much a connection may bring to read. Reading takes about 25 ms per MiB, whatever it says and
 * whoever sends it. The burst holds more than a browser sends at once after an interruption.
 */
export class ByteBudget {
  private left = burst;
  private countedAt: number;

  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;

    this.countedAt = now();
  }

  /**
   * Takes everything, also more than is left, because nothing may get lost. Returns for how many
   * milliseconds nothing more should be read.
   */
  spend(bytes: number): number {
    const time = this.now();
    const regained = ((time - this.countedAt) / 1000) * perSecond;
    this.left = Math.min(burst, this.left + regained) - bytes;
    this.countedAt = time;
    return Math.max(0, (-this.left / perSecond) * 1000);
  }
}
