const perSecond = 60;
const burst = 200;

/** Lets a connection send a limited number of messages on average and more for a short time. */
export class MessageBudget {
  private left = burst;
  private countedAt: number;

  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;

    this.countedAt = now();
  }

  /** `false` if the budget is used up. */
  spend(): boolean {
    const time = this.now();
    this.left = Math.min(burst, this.left + ((time - this.countedAt) / 1000) * perSecond);
    this.countedAt = time;
    if (this.left < 1) return false;
    this.left -= 1;
    return true;
  }
}
