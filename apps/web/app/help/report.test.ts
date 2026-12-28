import { problemReportSchema } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { describeBrowser, readRequestId } from './report';

const id = '3f0c1d9e-7a44-4a0b-9d0e-5b6f1c2a7e88';

it('PER-08 AK2: with a copied number should accept it despite spaces and capitals', () => {
  expect(readRequestId(` ${id.toUpperCase()} `)).toBe(id);
});

it('PER-08 AK2: with no number should leave it out', () => {
  expect(readRequestId('  ')).toBeNull();
});

it('PER-08 AK2: with other text should refuse it, because reports contain no content', () => {
  expect(readRequestId('my note about the budget')).toBeUndefined();
});

const mac =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)';

it.each([
  [`${mac} Chrome/143.0.0.0 Safari/537.36`, 'Chrome 143'],
  [`${mac} Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0`, 'Edge 143'],
  [`${mac} Version/26.1 Safari/605.1.15`, 'Safari 26'],
])('PER-08 AK2: with the browser "%s" should name it as %s', (userAgent, name) => {
  expect(describeBrowser(userAgent)).toBe(`${name} (Macintosh; Intel Mac OS X 10_15_7)`);
});

it('PER-08 AK2: with Firefox on Windows should name both', () => {
  const userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0';

  expect(describeBrowser(userAgent)).toBe('Firefox 146 (Windows NT 10.0; Win64; x64; rv:146.0)');
});

it.each([
  ['a very long system', `Mozilla/5.0 (${'x'.repeat(300)}) Firefox/146.0`],
  ['nothing', ''],
])('with %s should still fit into a report', (_case, userAgent) => {
  const report = { requestId: null, browser: describeBrowser(userAgent), version: '1' };

  expect(problemReportSchema.safeParse(report).success).toBe(true);
});
