import { expect, it } from 'vitest';
import { findOutdated, render } from './generate.ts';
import { readTokens, renderCss, renderTailwindTheme, renderTypeScript } from './tokens.ts';

const document = `---
version: alpha
colors:
  light: { ink: "#111111", on-ink: "#EEEEEE" }
  dark: { ink: "#EEEEEE", on-ink: "#111111" }
rounded: { sm: 8px }
motion: { quick: { duration: 120ms } }
components:
  button: { textColor: "{colors.light.on-ink}", rounded: "{rounded.sm}" }
board-objects:
  text: { fontSize: 24 }
---

# Text
`;

it('with a colour in both schemes should render one variable per scheme', () => {
  const css = renderCss(readTokens(document));

  expect(css).toMatch(/:root \{[^}]*--sr-color-ink: #111111;[^}]*\}/);
  expect(css).toMatch(/\.dark \{[^}]*--sr-color-ink: #EEEEEE;[^}]*\}/);
});

it('with a reference should point to the variable of the role', () => {
  const css = renderCss(readTokens(document));

  expect(css).toContain('--sr-component-button-text-color: var(--sr-color-on-ink);');
});

it('with a colour role should offer it as a Tailwind colour', () => {
  const theme = renderTailwindTheme(readTokens(document));

  expect(theme).toContain('--color-ink: var(--sr-color-ink);');
});

it('with a brand colour outside the schemes should offer no utility for it', () => {
  const withBrand = document.replace('colors:', 'colors:\n  primary: "#123456"');

  const theme = renderTailwindTheme(readTokens(withBrand));

  expect(theme).not.toContain('primary');
});

it('with lengths, durations and references should render typed values', () => {
  const source = renderTypeScript(readTokens(document));

  const json = source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1);
  expect(JSON.parse(json)).toMatchObject({
    motion: { quick: { duration: 120 } },
    components: { button: { textColor: 'onInk', rounded: 8 } },
    boardObjects: { text: { fontSize: 24 } },
  });
});

it('with an unknown reference should fail and name it', () => {
  const broken = document.replace('{rounded.sm}', '{rounded.xl}');

  expect(() => readTokens(broken)).toThrow('Unknown reference "rounded.xl"');
});

it('with no front matter should fail', () => {
  expect(() => readTokens('# Text')).toThrow('no YAML front matter');
});

it('with generated files matching the document should report nothing', () => {
  expect(findOutdated(render(document), render(document))).toEqual([]);
});

it('with a changed value in the document should report the outdated files', () => {
  const current = render(document);

  const outdated = findOutdated(render(document.replace('#111111', '#222222')), current);

  expect(outdated).toEqual(['tokens.css', 'tokens.ts']);
});
