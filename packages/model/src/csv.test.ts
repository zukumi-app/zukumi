import { describe, expect, it } from 'vitest';
import { toCsv, withoutFormulas } from './csv.ts';

/** The one cell of a file without the marks around it. */
const cellOf = (content: string): string => toCsv([[content]]).slice(2, -3);

it('SVE-07 AK1: with rows should write them with commas, quotes and the line ends of the standard', () => {
  expect(
    toCsv([
      ['Text', 'Frame'],
      ['Holz', ''],
    ]),
  ).toBe('\uFEFF"Text","Frame"\r\n"Holz",""\r\n');
});

it('SVE-07 AK1: with quotes, commas and line breaks in a text should keep them in one cell', () => {
  expect(cellOf('Er sagt "ja",\nsofort')).toBe('Er sagt ""ja"",\nsofort');
});

describe('formulas', () => {
  it.each([
    '=1+1',
    '+49 30',
    '-1+1',
    '+1-A1',
    '-A1',
    '-(1)',
    "-2+3+cmd|' /C calc'!A0",
    '+cmd',
    '-5%A1',
    '--5',
    '-5-',
    '-.5',
    '=5',
    '@5',
    '\uFF0B5',
    '\uFF0D5',
    '@SUM(A1)',
    '\uFF1D1+1',
    '\uFF20SUM(A1)',
  ])(
    'SVE-07 AK1: with a cell that begins like "%s" should put an apostrophe in front',
    (content) => {
      expect(cellOf(content)).toBe(`'${content}`);
    },
  );

  it.each(['-5', '+5', '-0.5', '+3,5', '-1.234,56', '-1.200,50', '-1,200.50', '+0'])(
    'SVE-07 AK1: with the plain number "%s" should leave it as it is',
    (content) => {
      expect(cellOf(content)).toBe(content);
    },
  );
});

describe('formulas', () => {
  it.each([
    ';=1+1',
    ';;=1+1',
    '; =1+1',
    '\t=1+1',
    '\r=1+1',
    '\n-1+1',
    'Holz\n-5+A1',
    '-5\n=1+1',
    '-5\t+cmd',
    '-5;=1+1',
  ])('SVE-07 AK1: with %j should leave no formula at the start of a cell or line', (content) => {
    expect(withoutFormulas(content)).not.toMatch(/(^|[;\t\r\n])\s*[=+\-@]/);
  });

  it('SVE-07 AK1: with spaces before a formula should still keep it from running', () => {
    expect(cellOf('  =1+1')).toBe("  '=1+1");
  });

  it.each([
    ['a semicolon, which German programs take for the end of a cell', ';'],
    ['a tab', '\t'],
    ['a line break', '\n'],
  ])('SVE-07 AK1: with a formula after %s should keep it from running', (_, sign) => {
    expect(cellOf(`Holz${sign}=1+1`)).toBe(`Holz${sign}'=1+1`);
  });

  it('SVE-07 AK1: with nothing but line breaks should not take longer for each of them', () => {
    const breaks = '\n'.repeat(300_000);

    expect(withoutFormulas(`${breaks}x${breaks}=1`)).toBe(`${breaks}x${breaks}'=1`);
  });

  it('SVE-07 AK1: with these signs within a text should leave it as it is', () => {
    const content = 'a=b, 3 + 4 - 1, mira@example.org';

    expect(cellOf(content)).toBe(content);
  });
});
