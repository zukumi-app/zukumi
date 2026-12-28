import type { Id } from '@zukumi/model';
import { problemSchema, type ProblemCode } from '@zukumi/model/service';
import type { z } from 'zod';

/**
 * `offline`: no answer arrived. `timed_out`: it took longer than anybody should wait, which says nothing
 * about the connection. `board_closed`: the board was closed before everything was saved that this needs.
 * `unexpected`: the answer does not follow the contract.
 */
export type FailureCode = ProblemCode | 'board_closed' | 'offline' | 'timed_out' | 'unexpected';

export class ApiError extends Error {
  override readonly name = 'ApiError';

  readonly code: FailureCode;
  readonly requestId: string | null;

  constructor(code: FailureCode, requestId: string | null = null) {
    super(code);
    this.code = code;
    this.requestId = requestId;
  }
}

export interface RequestOptions {
  readonly method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** A picture goes as it is, everything else as JSON. */
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  /** Takes the place of the usual time limit. */
  readonly signal?: AbortSignal;
  /** Arrives even if the page is closed meanwhile. Browsers allow this only for small bodies. */
  readonly outlivesPage?: boolean;
}

const timeoutMs = 15_000;

interface Sender {
  readonly person: { readonly id: Id };
}

let sender: Sender | null = null;

/** Names the person this tab was loaded for, or nobody. */
export function actFor(me: Sender | null): void {
  sender = me;
}

/** All tabs share one cookie. With this, the server refuses changes that belong to somebody else. */
export function senderHeaders(): Record<string, string> {
  return sender === null ? {} : { 'x-zukumi-person': sender.person.id };
}

/** Sends a request and checks the answer against its schema. */
export async function request<T>(
  schema: z.ZodType<T>,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  return checked(schema, await send(path, options));
}

/** Loads a file. It may take as long as it keeps arriving. */
export async function requestFile(path: string, signal: AbortSignal): Promise<Blob> {
  const response = await send(path, { signal });
  return response.blob().catch((error: unknown) => {
    throw withoutAnswer(error);
  });
}

/** Sends a request whose answer has no content. */
export async function command(path: string, options: RequestOptions): Promise<void> {
  await send(path, options);
}

export function failureCode(error: unknown): FailureCode {
  return error instanceof ApiError ? error.code : 'unexpected';
}

export async function send(
  path: string,
  {
    method = 'GET',
    body,
    headers,
    signal = AbortSignal.timeout(timeoutMs),
    outlivesPage = false,
  }: RequestOptions,
): Promise<Response> {
  const response = await fetch(path, {
    method,
    headers: {
      ...(body !== undefined && {
        'content-type': body instanceof Blob ? body.type : 'application/json',
      }),
      ...senderHeaders(),
      ...headers,
    },
    ...(body !== undefined && { body: body instanceof Blob ? body : JSON.stringify(body) }),
    signal,
    keepalive: outlivesPage,
  }).catch((error: unknown) => {
    throw withoutAnswer(error);
  });
  if (response.ok || response.status === 304) return response;
  throw refusal(response.status, await readJson(response));
}

function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'TimeoutError';
}

function withoutAnswer(error: unknown): ApiError {
  return new ApiError(isTimeout(error) ? 'timed_out' : 'offline');
}

/** What an answer other than the expected one means. */
export function refusal(status: number, body: unknown): ApiError {
  const problem = problemSchema.safeParse(body);
  if (problem.success) return new ApiError(problem.data.code, problem.data.requestId);
  // An entry without a running server answers on its own.
  return new ApiError(status >= 502 ? 'unavailable' : 'unexpected');
}

export async function checked<T>(schema: z.ZodType<T>, response: Response): Promise<T> {
  const result = schema.safeParse(await readJson(response));
  if (!result.success) throw new ApiError('unexpected', response.headers.get('x-request-id'));
  return result.data;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    // It had begun to arrive.
    if (isTimeout(error)) throw withoutAnswer(error);
    return undefined;
  }
}
