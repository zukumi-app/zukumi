import { limits, type SentOperation, type OwnText } from '@zukumi/model';

/** Leaves room for what surrounds the operations in a message. */
const largest = limits.messageBytes / 2;

/**
 * Divides a large change, so that every part stays below the limits of the server. If new objects take
 * the place of deleted ones, each deletion stays together with what follows it.
 */
export function transactionParts(
  operations: readonly SentOperation[],
  replacesDeleted = false,
): SentOperation[][] {
  const units = replacesDeleted ? replacements(operations) : operations.map((one) => [one]);
  const parts: SentOperation[][] = [];
  let bytes = 0;
  let texts = 0;
  for (const unit of units) {
    const size = unit.reduce((sum, operation) => sum + bytesOf(operation), 0);
    const added = unit.filter(({ op }) => op === 'text').length;
    const part = parts.at(-1);
    const isFull =
      part === undefined ||
      part.length + unit.length > limits.operationsPerTransaction ||
      bytes + size > largest ||
      (added > 0 && texts + added > limits.textUpdatesPerTransaction);
    if (isFull) {
      parts.push([...unit]);
      bytes = 0;
      texts = 0;
    } else {
      part.push(...unit);
    }
    bytes += size;
    texts += added;
  }
  return parts;
}

function bytesOf(operation: SentOperation): number {
  return new TextEncoder().encode(JSON.stringify(operation)).length;
}

/** Every deletion with what follows it until the next one. */
function replacements(operations: readonly SentOperation[]): SentOperation[][] {
  const units: SentOperation[][] = [];
  for (const operation of operations) {
    const unit = units.at(-1);
    if (unit === undefined || operation.op === 'delete') units.push([operation]);
    else unit.push(operation);
  }
  return units;
}

/** Only what the part writes itself. By object alone, every part of a table would get all its cells. */
export function textsIn(part: readonly SentOperation[], texts: readonly OwnText[]): OwnText[] {
  return texts.filter(({ object, field }) =>
    part.some((each) => each.op === 'text' && each.object === object && each.field === field),
  );
}
