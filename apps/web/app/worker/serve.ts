import { batchesOf, type Answer, type Handlers, type Jobs, type Order } from './protocol';

/** The inside of a worker, as far as it is needed here. */
export interface WorkerScope<All extends Jobs<All>> {
  onmessage: ((event: MessageEvent<Order<keyof All, All[keyof All]>>) => void) | null;
  readonly postMessage: (answer: Answer<All[keyof All]>) => void;
}

/** Lets a worker do one job for the page that has started it. */
export function serve<All extends Jobs<All>>(
  scope: WorkerScope<All>,
  handlers: Handlers<All>,
): void {
  const items: All[keyof All]['takesItem'][] = [];

  async function work(name: keyof All, content: All[keyof All]['takes']): Promise<void> {
    const given = await handlers[name]({ content, items }, (share) => {
      scope.postMessage({ type: 'progress', share });
    });
    for (const batch of batchesOf(given.items)) scope.postMessage({ type: 'items', items: batch });
    scope.postMessage({ type: 'content', content: given.content });
  }

  scope.onmessage = ({ data }) => {
    if (data.type === 'items') {
      items.push(...data.items);
      return;
    }
    work(data.name, data.content).catch((error: unknown) => {
      scope.postMessage({ type: 'failed', error: asError(error) });
    });
  };
  scope.postMessage({ type: 'ready' });
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error('The work has failed', { cause: error });
}
