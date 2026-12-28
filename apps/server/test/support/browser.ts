import {
  boardDocumentSchema,
  createBoardClient,
  PROTOCOL_VERSION,
  type BoardObject,
  type Id,
  type Transaction,
  type TransactionResult,
} from '@zukumi/model';
import type { Client } from './client.ts';
import { LiveConnection } from './live.ts';

/** Browser tab of one person: keeps unconfirmed changes and sends them again after a failure. */
export class Browser {
  readonly results = new Map<Id, TransactionResult>();
  private readonly model = createBoardClient({ now: () => Date.now() });
  private live: LiveConnection | null = null;
  private handled = 0;

  private readonly client: Client;
  private readonly board: Id;

  private constructor(client: Client, board: Id) {
    this.client = client;
    this.board = board;
  }

  static async open(client: Client, board: Id): Promise<Browser> {
    const browser = new Browser(client, board);
    const document = await client.get(`/api/boards/${board}/document`, boardDocumentSchema);
    browser.model.load(document, []);
    await browser.connect();
    return browser;
  }

  get connection(): LiveConnection {
    if (this.live === null) throw new Error('The browser is not connected');
    return this.live;
  }

  /** Confirmed and own waiting objects, in a comparable order. */
  get objects(): BoardObject[] {
    return [...this.model.ids()].toSorted().flatMap((id) => this.model.get(id) ?? []);
  }

  get waiting(): number {
    return this.model.pending.length;
  }

  submit(transaction: Transaction): void {
    this.model.submit(transaction, [], this.live !== null);
    this.sendWaiting();
  }

  /** Uses the same session, because the instances share their database. */
  async connect(url = this.client.url): Promise<void> {
    this.client.url = url;
    const live = await LiveConnection.open(this.client, this.board);
    this.live = live;
    this.handled = 0;
    live.onMessage(() => {
      this.handleNew(live);
    });
    live.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand: this.model.stand });
    await live.next('catch_up');
  }

  /** Closes without waiting for answers that are still on the way. */
  async cutConnection(): Promise<void> {
    const { connection } = this;
    this.lose();
    connection.socket.terminate();
    await connection.closed;
  }

  /** The other side is gone. */
  lose(): void {
    this.live = null;
    this.model.connectionLost();
  }

  private handleNew(live: LiveConnection): void {
    if (live !== this.live) return;
    for (const message of live.messages.slice(this.handled)) {
      this.handled += 1;
      const { type } = message;
      if (type !== 'catch_up' && type !== 'entries' && type !== 'results') continue;
      for (const { transaction, result } of this.model.receive(message).settled) {
        this.results.set(transaction.id, result);
      }
      this.sendWaiting();
    }
  }

  private sendWaiting(): void {
    if (this.live === null || this.live.of('catch_up').length === 0) return;
    const transactions = this.model.nextBatch();
    if (transactions !== null) this.live.send({ type: 'transactions', transactions });
  }
}
