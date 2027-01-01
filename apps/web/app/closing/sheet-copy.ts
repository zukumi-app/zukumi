import { detailsOf, type SheetWords } from './sheet-words';

interface Block {
  readonly heading: string;
  readonly list: 'ol' | 'ul';
  readonly items: readonly string[];
  readonly more: string;
}

function blocksOf({ chosen, steps, frames }: SheetWords): Block[] {
  const blocks: Block[] = [
    {
      heading: chosen.heading,
      list: 'ol',
      items: chosen.notes.map(({ text, votes }) => `${text} (${votes})`),
      more: chosen.more,
    },
    {
      heading: steps.heading,
      list: 'ul',
      items: steps.items.map((step) => `${step.text} (${detailsOf(step).join(', ')})`),
      more: steps.more,
    },
    {
      heading: frames.heading,
      list: 'ul',
      items: frames.lines.map(({ line }) => line),
      more: frames.more,
    },
  ];
  return blocks.filter(({ items }) => items.length > 0);
}

/** For programs that know headings and lists, such as mail and minutes. */
export function sheetHtml(words: SheetWords): string {
  const blocks = blocksOf(words).map(({ heading, list, items, more }) => {
    const lines = items.map((item) => tag('li', item)).join('');
    return `${tag('h2', heading)}<${list}>${lines}</${list}>${tag('p', more)}`;
  });
  return [tag('h1', words.topic), tag('p', words.facts), ...blocks, tag('p', words.closing)].join(
    '',
  );
}

/** The same without markup. */
export function sheetText(words: SheetWords): string {
  const blocks = blocksOf(words).map(({ heading, list, items, more }) => {
    const lines = items.map((item, index) =>
      list === 'ol' ? `${String(index + 1)}. ${item}` : `- ${item}`,
    );
    return [heading, ...lines, more].filter((line) => line !== '').join('\n');
  });
  return [`${words.topic}\n${words.facts}`, ...blocks, words.closing]
    .filter((part) => part !== '')
    .join('\n\n');
}

/** Answers whether the browser has allowed it. */
export async function copySheet(words: SheetWords): Promise<boolean> {
  try {
    const item = new ClipboardItem({
      'text/html': new Blob([sheetHtml(words)], { type: 'text/html' }),
      'text/plain': new Blob([sheetText(words)], { type: 'text/plain' }),
    });
    await navigator.clipboard.write([item]);
    return true;
  } catch {
    // The person learns it and can still select the text.
    return false;
  }
}

function tag(name: 'h1' | 'h2' | 'li' | 'p', content: string): string {
  return content === '' ? '' : `<${name}>${escaped(content)}</${name}>`;
}

function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
