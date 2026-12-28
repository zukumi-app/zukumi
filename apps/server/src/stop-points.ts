/** Ends the process at a named place, so that tests can prove what the other instances make of it. */
export class StopPoints {
  private readonly stopAt: string | null;

  constructor(stopAt: string | null) {
    this.stopAt = stopAt;
  }

  reach(name: string): void {
    if (name === this.stopAt) process.kill(process.pid, 'SIGKILL');
  }
}
