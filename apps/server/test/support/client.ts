import { idSchema, type Id } from '@zukumi/model';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export interface Answer {
  readonly status: number;
  readonly headers: Headers;
  readonly body: unknown;
}

const madeSchema = z.object({ id: idSchema });

/** The id in an answer about something that has been made. */
export function idIn({ body }: Pick<Answer, 'body'>): Id {
  return madeSchema.parse(body).id;
}

interface RequestOptions {
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

/** Browser of one person. It keeps the session cookie and sends the own origin. */
export class Client {
  cookie = '';

  /** Changes when the person ends up on another instance. */
  url: string;

  constructor(url: string) {
    this.url = url;
  }

  async request(method: string, path: string, options: RequestOptions = {}): Promise<Answer> {
    const { body, headers } = options;
    const response = await fetch(new URL(path, this.url), {
      method,
      headers: {
        origin: new URL(this.url).origin,
        ...(this.cookie !== '' && { cookie: this.cookie }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const [cookie] = response.headers.getSetCookie();
    if (cookie !== undefined) this.cookie = cookie.split(';', 1)[0] ?? '';
    const text = await response.text();
    const received: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, headers: response.headers, body: received };
  }

  /** Reads a resource and checks its form. */
  async get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const { status, body } = await this.request('GET', path);
    if (status !== 200) throw new Error(`GET ${path} failed with ${String(status)}`);
    return schema.parse(body);
  }

  async createBoard(name = 'Test board'): Promise<Id> {
    const answer = await this.request('POST', '/api/boards', {
      headers: { 'idempotency-key': randomUUID() },
      body: { name, language: 'en' },
    });
    return idIn(answer);
  }

  async share(board: Id, account: Id, right: string): Promise<void> {
    const { status } = await this.request('PUT', `/api/boards/${board}/access/${account}`, {
      body: { right },
    });
    if (status !== 204) throw new Error(`Sharing failed with ${String(status)}`);
  }
}
