import type { Message } from './alarms.ts';

const timeLimitMs = 10_000;

/** One line of JSON with a text, as most chats and alarm services take it. */
export async function sendMessage(target: URL, message: Message): Promise<void> {
  const { ok, status } = await fetch(target, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(message),
    // The address is a secret and must not travel on to somebody else.
    redirect: 'error',
    signal: AbortSignal.timeout(timeLimitMs),
  });
  if (!ok) throw new Error(`The alarm was refused with ${String(status)}`);
}

/** Says that everything is well. If it stays away, the other side raises the alarm. */
export async function sendHeartbeat(target: URL): Promise<void> {
  const { ok, status } = await fetch(target, {
    redirect: 'error',
    signal: AbortSignal.timeout(timeLimitMs),
  });
  if (!ok) throw new Error(`The heartbeat was refused with ${String(status)}`);
}
