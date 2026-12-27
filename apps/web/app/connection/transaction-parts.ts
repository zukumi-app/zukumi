import { limits, type Operation } from '@zukumi/model';

/** Leaves room for what surrounds the operations in a message. */
const largest = limits.messageBytes / 2;

/** Divides a large change, so that every part stays below the limits of the server. */
export function transactionParts(operations: readonly Operation[]): Operation[][] {
  const parts: Operation[][] = [];
  let bytes = 0;
  let texts = 0;
  for (const operation of operations) {
    const size = new TextEncoder().encode(JSON.stringify(operation)).length;
    const isText = operation.op === 'text';
    const part = parts.at(-1);
    const isFull =
      part === undefined ||
      part.length === limits.operationsPerTransaction ||
      bytes + size > largest ||
      (isText && texts === limits.textUpdatesPerTransaction);
    if (isFull) {
      parts.push([operation]);
      bytes = 0;
      texts = 0;
    } else {
      part.push(operation);
    }
    bytes += size;
    if (isText) texts += 1;
  }
  return parts;
}
