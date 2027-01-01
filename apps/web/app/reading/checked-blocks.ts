import { listLevels } from '@zukumi/model';
import type { Block, TextRange } from '@zukumi/plugins';
import { z } from 'zod';

/** More than any text of a board needs. */
const mostCharacters = 1_000_000;
/** Drawing any number of them would end in an error. */
const deepestQuote = 4;
/** Cells times columns of all tables. With any more, the board would stand still for a moment. */
const largestTables = 10_000;

const rangeShape = { start: z.int().min(0), end: z.int() };
const markSchema = z.enum([
  ...['bold', 'italic', 'strike', 'code'],
  ...['comment', 'string', 'number', 'keyword', 'name'],
] as const);
const languageSchema = z.enum(['typescript', 'json', 'html', 'css', 'sql', 'python', 'shell']);
const wordsSchema = z.array(
  z.strictObject({ ...rangeShape, marks: z.array(markSchema).exactOptional() }),
);
const sideSchema = z.enum(['start', 'center', 'end']);
const itemSchema = z.strictObject({
  level: z
    .int()
    .min(0)
    .max(listLevels - 1),
  sign: z.strictObject(rangeShape).exactOptional(),
  words: wordsSchema,
});
const blocksSchema: z.ZodType<Block[]> = z.array(
  z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('heading'),
      level: z.literal([1, 2, 3]),
      words: wordsSchema,
    }),
    z.strictObject({ type: z.literal('paragraph'), lines: z.array(wordsSchema).min(1) }),
    z.strictObject({ type: z.literal('list'), items: z.array(itemSchema).min(1) }),
    z.strictObject({
      type: z.literal('table'),
      rows: z.array(z.array(wordsSchema).min(1)).min(1),
      sides: z.array(sideSchema.nullable()),
    }),
    z.strictObject({
      type: z.literal('code'),
      label: wordsSchema,
      lines: z.array(wordsSchema).min(1),
      language: languageSchema.exactOptional(),
    }),
    z.strictObject({ type: z.literal('quote'), blocks: z.lazy(() => blocksSchema) }),
    z.strictObject({ type: z.literal('separator') }),
  ]),
);

/** All that a plugin may leave out. */
const onlySigns = /^[\s#*_~`|:=>\\-]*$/;
/** Shown as a point or a number, so nothing else may stand there. */
const listSign = /^(?:[-*+]|\d{1,9}[.)])$/;

/** Nothing of an answer is read before its length is known. */
function blocksIn(answer: unknown): Block[] {
  if (typeof answer !== 'string' || answer.length > mostCharacters) {
    throw new Error('A plugin answers something else, or too much');
  }
  return blocksSchema.parse(JSON.parse(answer));
}

/** What a plugin has answered. Throws unless every word of the text is in it, in the same order. */
export function checkedBlocks(answer: unknown, text: string): Block[] {
  const blocks = blocksIn(answer);
  const written = withoutQuotes(blocks);
  let end = 0;
  function pass(next: number): void {
    if (!onlySigns.test(text.slice(end, next))) throw new Error('A plugin leaves out a word');
  }
  for (const range of written.flatMap(rangesIn)) {
    const isNext = range.start >= end && range.end > range.start && range.end <= text.length;
    if (!isNext) throw new Error('A plugin names a wrong place');
    pass(range.start);
    end = range.end;
  }
  pass(text.length);
  const items = written.flatMap((block) => (block.type === 'list' ? block.items : []));
  const signs = items.flatMap(({ sign }) => sign ?? []);
  if (!signs.every((sign) => listSign.test(text.slice(sign.start, sign.end)))) {
    throw new Error('A plugin takes a word for the sign of a list');
  }
  if (sizeOfTables(written) > largestTables) throw new Error('A plugin finds too large a table');
  return blocks;
}

type Written = Exclude<Block, { type: 'quote' }>;

/** What stands in a quote takes its place. */
function withoutQuotes(blocks: readonly Block[], depth = 0): Written[] {
  if (depth > deepestQuote) throw new Error('A plugin puts too many quotes into each other');
  return blocks.flatMap((block) =>
    block.type === 'quote' ? withoutQuotes(block.blocks, depth + 1) : [block],
  );
}

function sizeOfTables(blocks: readonly Written[]): number {
  return blocks
    .flatMap((block) => (block.type === 'table' ? [block.rows] : []))
    .reduce((sum, rows) => {
      const columns = Math.max(...rows.map(({ length }) => length));
      return sum + rows.flat().length * columns;
    }, 0);
}

function rangesIn(block: Written): readonly TextRange[] {
  switch (block.type) {
    case 'heading':
      return block.words;
    case 'paragraph':
      return block.lines.flat();
    case 'list':
      return block.items.flatMap(({ sign, words }) =>
        sign === undefined ? words : [sign, ...words],
      );
    case 'table':
      return block.rows.flat(2);
    case 'code':
      return [...block.label, ...block.lines.flat()];
    case 'separator':
      return [];
  }
}
