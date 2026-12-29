import type { PageWorker } from './background';
import type { Handlers, Jobs } from './protocol';
import { serve, type WorkerScope } from './serve';

/** Both ends of a worker in one place. Everything between them is copied, as browsers do it. */
export function fakeWorker<All extends Jobs<All>>(
  handlers: Handlers<All>,
): PageWorker<All> & { isEnded: boolean } {
  const scope: WorkerScope<All> = {
    onmessage: null,
    postMessage: (answer) => {
      later(() => page.onmessage?.(new MessageEvent('message', { data: structuredClone(answer) })));
    },
  };
  const page: PageWorker<All> & { isEnded: boolean } = {
    isEnded: false,
    onmessage: null,
    onmessageerror: null,
    onerror: null,
    postMessage: (order, transfer) => {
      const data = structuredClone(order, { transfer });
      later(() => scope.onmessage?.(new MessageEvent('message', { data })));
    },
    terminate: () => {
      page.isEnded = true;
    },
  };
  const later = (deliver: () => void): void => {
    setTimeout(() => {
      if (!page.isEnded) deliver();
    });
  };
  serve(scope, handlers);
  return page;
}
