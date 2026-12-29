const channelName = 'zukumi-signed-in';

/** A browser that forbids to keep anything can refuse to connect windows as well. */
function openChannel(): BroadcastChannel | null {
  try {
    return new BroadcastChannel(channelName);
  } catch {
    return null;
  }
}

/** Tells the pages of this browser that wait for it that somebody has signed in. */
export function tellSignedIn(): void {
  const channel = openChannel();
  channel?.postMessage(null);
  channel?.close();
}

/** Calls back when somebody has signed in. Returns how to stop, or `null` if this browser cannot tell. */
export function onSignedIn(listener: () => void): (() => void) | null {
  const channel = openChannel();
  if (channel === null) return null;
  channel.addEventListener('message', () => {
    listener();
  });
  return () => {
    channel.close();
  };
}
