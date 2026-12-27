import { expect, it } from 'vitest';
import { rulesFor } from './print-sheets';

const across = { paper: { width: 297, height: 210 } };
const upright = { paper: { width: 210, height: 297 } };

it('SVE-09 AK2: with sheets turned both ways should give each its own size of page', () => {
  const rules = rulesFor([across, upright]);

  expect(rules).toContain('@page { size: 297mm 210mm; margin: 0; }');
  expect(rules).toContain('@page across { size: 297mm 210mm; margin: 0; }');
  expect(rules).toContain('@page upright { size: 210mm 297mm; margin: 0; }');
});

it('SVE-09 AK1: with sheets to print should hide everything else of the page', () => {
  expect(rulesFor([across])).toContain('body > :not(.print-sheets) { display: none !important; }');
});
