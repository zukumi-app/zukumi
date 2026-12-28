import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { Valkey } from 'iovalkey';
import type { z } from 'zod';
import { parseJson } from '../json.ts';
import { describeError } from '../log.ts';
import { BUS_URL } from '../tokens.ts';
import { boardHintSchema, sessionHintSchema, type BoardHint, type SessionHint } from './hints.ts';
import { Inject } from '../inject.ts';

const sessionChannel = 'sessions';

interface Subscription {
  receive: (message: string) => void;
  confirmed: () => void;
}

/**
 * Carries hints between instances. It may fail at any time: hints are lost then, and everyone who
 * relies on them also looks into the database regularly.
 */
@Injectable()
export class Bus implements OnApplicationShutdown {
  private readonly logger = new Logger(Bus.name);
  private readonly publisher: Valkey;
  private readonly subscriber: Valkey;
  private readonly subscriptions = new Map<string, Subscription>();

  constructor(@Inject(BUS_URL) url: string) {
    this.publisher = this.connect(url);
    this.subscriber = this.connect(url);
    this.subscriber.on('ready', () => {
      this.subscribeTo([...this.subscriptions.keys()]);
    });
    this.subscriber.on('message', (channel: string, message: string) => {
      this.subscriptions.get(channel)?.receive(message);
    });
  }

  get isUp(): boolean {
    return this.publisher.status === 'ready' && this.subscriber.status === 'ready';
  }

  /** For data that expires by itself. Commands fail at once while the connection is down. */
  get store(): Valkey {
    return this.publisher;
  }

  tellBoard(board: Id, hint: BoardHint): void {
    this.publish(boardChannel(board), hint);
  }

  tellSessions(hint: SessionHint): void {
    this.publish(sessionChannel, hint);
  }

  /**
   * There is one listener per board. It is told when hints start to arrive, also after an outage, and
   * gets the function that ends the subscription.
   */
  onBoardHint(board: Id, listener: (hint: BoardHint) => void, confirmed: () => void): () => void {
    return this.subscribe(boardChannel(board), boardHintSchema, listener, confirmed);
  }

  onSessionHint(listener: (hint: SessionHint) => void): () => void {
    return this.subscribe(sessionChannel, sessionHintSchema, listener, () => undefined);
  }

  onApplicationShutdown(): void {
    this.publisher.disconnect();
    this.subscriber.disconnect();
  }

  private connect(url: string): Valkey {
    const connection = new Valkey(url, {
      connectTimeout: 2_000,
      commandTimeout: 1_000,
      retryStrategy: (attempt) => Math.min(attempt * 100, 1_000),
      // A hint that waits for the connection would arrive too late to be of use.
      enableOfflineQueue: false,
      autoResendUnfulfilledCommands: false,
      maxRetriesPerRequest: 0,
      autoResubscribe: false,
    });
    // Without a listener, the client writes errors to the console.
    let isFailureNoted = false;
    connection.on('error', (error: unknown) => {
      // During an outage every attempt fails the same way.
      if (!isFailureNoted) this.logger.warn('connection failed', describeError(error));
      isFailureNoted = true;
    });
    connection.on('ready', () => {
      this.logger.log('connected');
      isFailureNoted = false;
      connection.once('close', () => {
        this.logger.warn('connection lost');
      });
    });
    return connection;
  }

  private publish(channel: string, hint: unknown): void {
    if (this.publisher.status !== 'ready') return;
    this.publisher.publish(channel, JSON.stringify(hint)).catch((error: unknown) => {
      this.logger.warn('hint lost', describeError(error));
    });
  }

  private subscribe<T>(
    channel: string,
    schema: z.ZodType<T>,
    listener: (hint: T) => void,
    confirmed: () => void,
  ): () => void {
    this.subscriptions.set(channel, {
      receive: (message) => {
        const hint = schema.safeParse(parseJson(message));
        // A newer version may send kinds of hints this one does not know.
        if (hint.success) listener(hint.data);
      },
      confirmed,
    });
    this.subscribeTo([channel]);
    return () => {
      this.subscriptions.delete(channel);
      if (this.subscriber.status !== 'ready') return;
      this.subscriber.unsubscribe(channel).catch((error: unknown) => {
        this.logger.warn('unsubscribing failed', describeError(error));
      });
    };
  }

  /** While the connection is down there is nothing to do, coming back subscribes to everything. */
  private subscribeTo(channels: readonly string[]): void {
    if (this.subscriber.status !== 'ready' || channels.length === 0) return;
    this.subscriber.subscribe(...channels).then(
      () => {
        for (const channel of channels) this.subscriptions.get(channel)?.confirmed();
      },
      (error: unknown) => {
        this.logger.warn('subscribing failed', describeError(error));
      },
    );
  }
}

function boardChannel(board: Id): string {
  return `board:${board}`;
}
