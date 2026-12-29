import { expect, type Page } from '@playwright/test';
import { objectsIn, type SavedLine } from './answers.ts';

const backspace = 'Backspace';
const alphabets = ['abcdefgh', 'KLMNOPQR', '12345678'] as const;

/** Repeats the same sequence for the same start value. */
function numbersFrom(start: number): () => number {
  let value = start;
  return () => {
    value = (value * 1_103_515_245 + 12_345) % 2_147_483_648;
    return value / 2_147_483_648;
  };
}

export interface Typing {
  readonly keys: readonly string[];
  readonly pauses: readonly number[];
}

/** What each person types: letters of their own, many spaces, line breaks and corrections. */
export function typingFor(people: number, start: number): Typing[] {
  const next = numbersFrom(start);
  return alphabets.slice(0, people).map((letters) => {
    const keys = Array.from({ length: 24 }, (_, index) => {
      const choice = next();
      if (choice < 0.28) return 'Space';
      // Nobody corrects more than they have written themselves.
      if (choice < 0.36 && index > 3) return backspace;
      if (choice < 0.42) return 'Enter';
      return letters[Math.floor(next() * letters.length)] ?? 'Space';
    });
    return { keys, pauses: keys.map(() => 15 + next() * 90) };
  });
}

export async function typeOn(page: Page, { keys, pauses }: Typing): Promise<void> {
  for (const [index, key] of keys.entries()) {
    await page.keyboard.press(key, { delay: pauses[index] ?? 0 });
  }
}

const written: Readonly<Record<string, string>> = { Space: ' ', Enter: '\n' };

/** What is left of the own characters, in their order, when every key has worked exactly once. */
export function leftOf({ keys }: Typing): string[] {
  const left: string[] = [];
  for (const key of keys) {
    if (key === backspace) left.pop();
    else left.push(written[key] ?? key);
  }
  return left;
}

/** Nothing is missing, nothing is there twice, and the letters of each person are in their order. */
export function expectAllOf(added: string, typings: readonly Typing[]): void {
  const left = typings.map(leftOf);
  expect(Array.from(added).sort()).toEqual(left.flat().sort());
  for (const characters of left) {
    const letters = characters.filter((each) => each.trim() !== '');
    expect(Array.from(added).filter((each) => letters.includes(each))).toEqual(letters);
  }
}

/** The lines of the only text on the board, as the server has saved them. */
export async function savedLines(page: Page, board: string): Promise<readonly SavedLine[]> {
  const response = await page.request.get(`/api/boards/${board}/document`);
  const objects = await objectsIn(response);
  return objects[0]?.texts?.['text']?.content.content ?? [];
}

export async function savedText(page: Page, board: string): Promise<string> {
  return (await savedLines(page, board))
    .map(({ content = [] }) => content.map(({ text }) => text).join(''))
    .join('\n');
}

export async function shownText(page: Page): Promise<string> {
  return (await page.locator('.writing-field > p').allTextContents()).join('\n');
}

export async function expectShown(page: Page, text: string): Promise<void> {
  await expect.poll(() => shownText(page)).toBe(text);
}
