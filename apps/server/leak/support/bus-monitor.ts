import { once } from 'node:events';
import { Valkey } from 'iovalkey';
import { withoutOwnTime, type Heard } from './traces.ts';

const attempts = 5;

/** Everything any instance says on the bus or stores there. */
export class BusMonitor {
  readonly heard: Heard[] = [];

  private readonly end: () => void;

  private constructor(end: () => void) {
    this.end = end;
  }

  static async listen(url: string, board: string): Promise<BusMonitor> {
    const monitor = await startMonitor(url);
    const listening = new BusMonitor(() => {
      monitor.disconnect();
    });
    monitor.on('monitor', (time: string, command: string[]) => {
      // Other tests may use the same bus.
      if (!command.some((part) => part.includes(board))) return;
      listening.heard.push({
        at: Date.now(),
        channel: `bus ${kindOf(command)}`,
        text: withoutOwnTime(command.join(' '), Number(time)),
      });
    });
    return listening;
  }

  close(): void {
    this.end();
  }
}

/**
 * The library fails if the first thing somebody says arrives together with the answer to the command.
 * Nobody has said anything about the board by then, so another attempt misses nothing.
 */
async function startMonitor(url: string): Promise<Valkey> {
  for (let attempt = 1; ; attempt += 1) {
    const monitor = new Valkey(url, { monitor: true });
    try {
      await once(monitor, 'monitoring');
      return monitor;
    } catch (error) {
      monitor.disconnect();
      if (attempt === attempts) throw error;
    }
  }
}

/** The type of a hint, otherwise the command. */
function kindOf(command: readonly string[]): string {
  const type = /"type":"(\w+)"/.exec(command.at(-1) ?? '')?.[1];
  return type ?? command[0]?.toLowerCase() ?? 'nothing';
}
