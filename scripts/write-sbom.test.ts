import { expect, it } from 'vitest';
import { withoutAddresses } from './write-sbom.ts';

const withAuthor = (name: string) => ({ components: [{ name: 'example', authors: [{ name }] }] });

it.each([
  ['Ada Example <ada@example.org>', 'Ada Example'],
  ['Ada Example <ada@example.org> (https://example.org)', 'Ada Example (https://example.org)'],
  ['Ada Example<ada@example.org>', 'Ada Example'],
  ['Ada Example', 'Ada Example'],
])('with the author "%s" should keep only the name', (author, name) => {
  expect(withoutAddresses(withAuthor(author))).toEqual(withAuthor(name));
});

it('with an author who is only an address should name nobody', () => {
  expect(withoutAddresses(withAuthor('ada@example.org'))).toEqual({
    components: [{ name: 'example' }],
  });
});

it('with everything else should change nothing', () => {
  const sbom = {
    bomFormat: 'CycloneDX',
    components: [{ name: 'example', purl: 'pkg:npm/example@1.0.0', licenses: ['MIT'] }],
    dependencies: [],
  };

  expect(withoutAddresses(sbom)).toEqual(sbom);
});
