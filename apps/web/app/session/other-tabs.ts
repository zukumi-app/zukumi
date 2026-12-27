import type { Id } from '@zukumi/model';

let channel: BroadcastChannel | undefined;

/** One for both directions, because it does not hear its own messages. */
function channelToTabs(): BroadcastChannel | null {
  try {
    channel ??= new BroadcastChannel('zukumi-left');
    return channel;
  } catch {
    // A browser that forbids to keep anything can refuse this as well. Then no tab has anything to forget.
    return null;
  }
}

/** Tells the other tabs of this browser that the person has signed out. */
export function tellOtherTabs(person: Id): void {
  channelToTabs()?.postMessage(person);
}

/** Calls back when somebody has signed out in another tab. Returns how to stop. */
export function onLeftElsewhere(listener: (person: Id) => void): () => void {
  const source = channelToTabs();
  const hear = ({ data }: MessageEvent<unknown>): void => {
    if (typeof data === 'string') listener(data);
  };
  source?.addEventListener('message', hear);
  return () => {
    source?.removeEventListener('message', hear);
  };
}
