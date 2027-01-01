import { Turns } from '@zukumi/engine/turns';
import {
  batchesOf,
  isBatch,
  isShare,
  type Answer,
  type Given,
  type Handlers,
  type Jobs,
  type Order,
  type Taken,
} from './protocol';

/** A worker seen from the page, as far as it is needed here. */
export interface PageWorker<All extends Jobs<All>, Name extends keyof All = keyof All> {
  onmessage: ((event: MessageEvent<Answer<All[Name]>>) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  readonly postMessage: (order: Order<Name, All[Name]>, transfer: Transferable[]) => void;
  readonly terminate: () => void;
}

interface Places<All extends Jobs<All>> {
  /** Null where the browser lacks something that the work needs. */
  readonly start: (() => PageWorker<All>) | null;
  /** The same work on the page, loaded only if no worker can do it. */
  readonly here: () => Promise<Handlers<All>>;
  /** False for work that has no list to give. */
  readonly givesItems?: boolean;
}

export interface RunOptions {
  /** Ends the worker at once. Work on the page still comes to its end, but nobody gets the result. */
  readonly signal?: AbortSignal;
  readonly onProgress?: (share: number) => void;
  /** Goes over without a copy and is gone from the page then. */
  readonly transfer?: readonly Transferable[];
}

export type Run<All extends Jobs<All>> = <Name extends keyof All>(
  name: Name,
  taken: Taken<All[Name]>,
  options?: RunOptions,
) => Promise<Given<All[Name]>>;

/**
 * Does long work away from the page. Every job has a worker of its own, so that one can be stopped in
 * the middle and its memory is free afterwards.
 */
export function inBackground<All extends Jobs<All>>(places: Places<All>): Run<All> {
  const { start, here, givesItems = true } = places;
  return async (name, taken, options = {}) => {
    const { signal, onProgress = () => undefined } = options;
    signal?.throwIfAborted();
    const worker = start === null ? null : await started(start, signal);
    if (worker === null) {
      const handlers = await here();
      const given = await handlers[name](taken, onProgress);
      signal?.throwIfAborted();
      return given;
    }
    try {
      signal?.throwIfAborted();
      return await handedOver(worker, name, taken, { ...options, onProgress, givesItems });
    } finally {
      worker.terminate();
    }
  };
}

const notNeeded = (): DOMException =>
  new DOMException('Nobody needs the result any more', 'AbortError');

/** Null if the browser refuses or cannot load it. Nothing has been handed over by then. */
function started<All extends Jobs<All>>(
  start: () => PageWorker<All>,
  signal: AbortSignal | undefined,
): Promise<PageWorker<All> | null> {
  return new Promise((resolve, reject) => {
    function giveUp(cause: unknown): void {
      reportError(new Error('The page does the work of a worker', { cause }));
      resolve(null);
    }
    try {
      const worker = start();
      signal?.addEventListener('abort', () => {
        worker.terminate();
        reject(notNeeded());
      });
      worker.onmessage = () => {
        resolve(worker);
      };
      worker.onerror = ({ message }) => {
        worker.terminate();
        giveUp(message);
      };
    } catch (error) {
      giveUp(error);
    }
  });
}

interface Terms extends RunOptions {
  readonly givesItems: boolean;
}

async function handedOver<All extends Jobs<All>, Name extends keyof All>(
  worker: PageWorker<All, Name>,
  name: Name,
  { content, items }: Taken<All[Name]>,
  terms: Terms,
): Promise<Given<All[Name]>> {
  const { signal, transfer = [] } = terms;
  const answer = answerOf(worker, terms);
  // Whoever waits hears of a failure below, also while parts are still going over.
  answer.catch(() => undefined);
  const turns = new Turns();
  for (const batch of batchesOf(items)) {
    worker.postMessage({ type: 'items', items: batch }, []);
    if (turns.isOver) await turns.pass();
    signal?.throwIfAborted();
  }
  worker.postMessage({ type: 'content', name, content }, [...transfer]);
  return answer;
}

function answerOf<All extends Jobs<All>, Name extends keyof All>(
  worker: PageWorker<All, Name>,
  { signal, onProgress, givesItems }: Terms,
): Promise<Given<All[Name]>> {
  const items: All[Name]['givesItem'][] = [];
  return new Promise((resolve, reject) => {
    const refuse = (): void => {
      reject(new Error('The answer of a worker cannot be read'));
    };
    signal?.addEventListener('abort', () => {
      reject(notNeeded());
    });
    worker.onerror = ({ message }) => {
      reject(new Error(message));
    };
    worker.onmessageerror = refuse;
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        if (isShare(data.share)) onProgress?.(data.share);
        else refuse();
      }
      if (data.type === 'items') {
        if (givesItems && isBatch(data.items)) items.push(...data.items);
        else refuse();
      }
      if (data.type === 'failed') reject(data.error);
      if (data.type === 'content') resolve({ content: data.content, items });
    };
  });
}
