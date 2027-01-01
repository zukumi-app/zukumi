import { tokens } from '@zukumi/design';
import { kinds, type Mark, objectKinds, type ObjectKind, type ParagraphAttrs } from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import type { DrawGroup, DrawItem, LaidOutText, Outline, PathCommand } from '../kinds/draw-item.ts';
import { rectanglePath } from '../kinds/paths.ts';
import { Scene } from '../scene/scene.ts';
import { mixed, TestDocument, testMeasure, testObject } from '../test-support.ts';
import {
  fixedSize,
  layoutText,
  plainParagraph,
  type SplitWord,
  styledParagraphs,
} from '../text/index.ts';
import { toSvg, type SvgOptions } from './svg.ts';

const splitWord: SplitWord = (word) =>
  word.length > 10 ? [{ offset: 5, joint: true, poor: false }] : [];

function options(values: Partial<SvgOptions> = {}): SvgOptions {
  return {
    view: { x: 0, y: 0, width: 400, height: 300 },
    colors: 'css_variables',
    background: false,
    title: null,
    language: 'de',
    pictureOf: ({ media }) => `/media/${media}`,
    ...values,
  };
}

function group(items: DrawItem[], values: Partial<DrawGroup> = {}): DrawGroup {
  return {
    object: 'a',
    matrix: [1, 0, 0, 1, 10, 20],
    bounds: { x: 10, y: 20, width: 100, height: 100 },
    opacity: 1,
    items,
    ...values,
  };
}

function path(
  stroke: Outline | null,
  commands?: PathCommand[],
): Extract<DrawItem, { type: 'path' }> {
  const square = rectanglePath({ x: 0, y: 0, width: 100, height: 100 });
  return { type: 'path', path: commands ?? square, fill: 'note-straw', stroke };
}

/** Text of 20 units in a box, at twice its size. */
function text(content: string, width = 100): Extract<DrawItem, { type: 'text' }> {
  const paragraphs = content.split('\n');
  const box = { width, height: null, align: 'start', attempts: fixedSize(20) } as const;
  const laidOut: LaidOutText = {
    paragraphs,
    layout: layoutText(paragraphs.map(plainParagraph), box, testMeasure, splitWord),
    boxWidth: width,
  };
  return { type: 'text', text: laidOut, color: 'note-ink', x: 5, y: 7, scale: 2 };
}

/** Attributes of every element with a name. */
function attributesOf(svg: string, name: string): Record<string, string>[] {
  return [...svg.matchAll(new RegExp(`<${name}((?: [\\w:-]+="[^"]*")*)/?>`, 'g'))].map(
    ([, list = '']) =>
      Object.fromEntries(
        [...list.matchAll(/ ([\w:-]+)="([^"]*)"/g)].map(([, key = '', value = '']) => [key, value]),
      ),
  );
}

describe('document', () => {
  it('SVE-05 AK3: with a view should show exactly this part of the board', () => {
    const view = { x: -50, y: 20.5, width: 400, height: 300 };

    const [root] = attributesOf(toSvg([], options({ view })), 'svg');

    expect(root).toMatchObject({ viewBox: '-50 20.5 400 300', width: '400', height: '300' });
  });

  it('with a title should name the picture', () => {
    const svg = toSvg([], options({ title: 'Plan <A> & "B"' }));

    expect(svg).toContain('<title>Plan &lt;A&gt; &amp; &quot;B&quot;</title>');
    expect(attributesOf(svg, 'svg')[0]).toMatchObject({ role: 'img', lang: 'de' });
  });

  it('without a title should hide the picture from assistive technology', () => {
    expect(attributesOf(toSvg([], options()), 'svg')[0]).toMatchObject({ 'aria-hidden': 'true' });
  });

  it('with a background should cover the view with the colour of the canvas', () => {
    const [cover] = attributesOf(toSvg([], options({ background: true })), 'rect');

    expect(cover).toEqual({
      x: '0',
      y: '0',
      width: '400',
      height: '300',
      fill: 'var(--zk-color-canvas)',
    });
  });

  it('with several objects should keep their order from bottom to top', () => {
    const list = [group([text('unten')]), group([text('oben')])];

    const svg = toSvg(list, options());

    expect(svg.indexOf('unten')).toBeLessThan(svg.indexOf('oben'));
  });

  it('with a turned and translucent object should put both on its group', () => {
    const turned = group([path(null)], { matrix: [0, 1, -1, 0, 30, 40.12345], opacity: 0.5 });

    expect(attributesOf(toSvg([turned], options()), 'g')).toEqual([
      { transform: 'matrix(0 1 -1 0 30 40.123)', opacity: '0.5' },
    ]);
  });
});

describe('colours', () => {
  it.each(['light', 'dark'] as const)(
    'SVE-05 AK3: with the theme "%s" should not depend on a page',
    (colors) => {
      const svg = toSvg([group([path(null)])], options({ colors }));

      const [shape] = attributesOf(svg, 'path');
      expect(shape?.['fill']).toBe(tokens.colors.note[colors].straw.toLowerCase());
      expect(svg).not.toContain('var(');
    },
  );

  it('with a translucent colour should write its opacity on its own', () => {
    const paper = { type: 'paper', width: 200, height: 200, scale: 1, color: 'note-mint' } as const;

    const svg = toSvg([group([paper])], options({ colors: 'light' }));

    expect(attributesOf(svg, 'path')[0]).toMatchObject({ 'fill-opacity': '0.14' });
  });
});

describe('lines', () => {
  const open: PathCommand[] = [
    ['M', 0, 0],
    ['L', 120, 0],
  ];

  it('OBJ-03 AK1: with a dashed outline should fit whole dashes and begin in a gap', () => {
    const stroke = { color: 'ink', width: 4, style: 'dashed' } as const;

    const [shape] = attributesOf(toSvg([group([path(stroke)])], options()), 'path');

    // 17 periods on 400 units.
    expect(shape).toMatchObject({
      'stroke-dasharray': '14.118 9.412',
      'stroke-dashoffset': '18.824',
    });
  });

  it('OBJ-04 AK5: with an open dashed line should begin in the middle of a dash', () => {
    const stroke = { color: 'ink', width: 2, style: 'dashed' } as const;

    const [shape] = attributesOf(toSvg([group([path(stroke, open)])], options()), 'path');

    expect(shape).toMatchObject({ 'stroke-dasharray': '7.2 4.8', 'stroke-dashoffset': '3.6' });
  });

  it('OBJ-04 AK5: with a dotted line should draw round dots', () => {
    const stroke = { color: 'line-brick', width: 4, style: 'dotted' } as const;

    const [shape] = attributesOf(toSvg([group([path(stroke, open)])], options()), 'path');

    expect(shape).toMatchObject({
      stroke: 'var(--zk-color-line-brick)',
      'stroke-dasharray': '0 10',
      'stroke-linecap': 'round',
    });
  });

  it('WRK-09 AK3: with a pale part should write how pale it is', () => {
    const pale: DrawItem = { ...path(null), opacity: 0.45 };

    const [first, second] = attributesOf(toSvg([group([pale, path(null)])], options()), 'path');

    expect([first?.['opacity'], second?.['opacity']]).toEqual(['0.45', undefined]);
  });

  it('without a line should not name one', () => {
    const [shape] = attributesOf(toSvg([group([path(null)])], options()), 'path');

    expect(shape).toEqual({ d: 'M0 0L100 0L100 100L0 100Z', fill: 'var(--zk-color-note-straw)' });
  });
});

describe('pictures', () => {
  const crop = { x: 0.25, y: 0.5, width: 0.5, height: 0.5 };
  const image = { type: 'image', media: 'photo', crop, width: 200, height: 100 } as const;

  it('OBJ-07 AK2: with a cropped image should show only this part, as large as its place', () => {
    const pictureOf = vi.fn<SvgOptions['pictureOf']>(() => '/part');

    const svg = toSvg([group([image])], options({ pictureOf }));

    expect(pictureOf).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ media: 'photo', crop }),
    );
    expect(attributesOf(svg, 'image')).toEqual([
      { href: '/part', width: '200', height: '100', preserveAspectRatio: 'none' },
    ]);
  });

  it('OBJ-07: with an image that cannot be shown should keep its place as an area', () => {
    const svg = toSvg([group([image])], options({ pictureOf: () => null }));

    expect(attributesOf(svg, 'image')).toEqual([]);
    expect(attributesOf(svg, 'rect')).toEqual([
      { width: '200', height: '100', fill: 'var(--zk-color-line)' },
    ]);
  });

  it('OBJ-12 AK1: with an emoji should write it in the middle of its square', () => {
    const svg = toSvg([group([{ type: 'emoji', emoji: '👍', size: 96 }])], options());

    expect(attributesOf(svg, 'text')[0]).toMatchObject({ x: '48', y: '48' });
    expect(svg).toContain('>👍</text>');
  });
});

describe('ribbons', () => {
  const points = Float32Array.from([0, 0, 2, 100, 0, 2]);
  const ribbon = { type: 'ribbon', points, color: 'marker-blue', isMarker: true } as const;

  it('OBJ-06 AK3: with a marker in a page should leave its look to the style sheet', () => {
    const shapes = attributesOf(toSvg([group([ribbon])], options()), 'path');

    expect(shapes.map((shape) => shape['class'])).toEqual(['zk-marker', 'zk-marker-shine']);
  });

  it.each([
    { colors: 'light' as const, looks: ['mix-blend-mode:darken'] },
    { colors: 'dark' as const, looks: ['mix-blend-mode:lighten'] },
  ])(
    'OBJ-06 AK3: with a marker in the $colors scheme should not cover text',
    ({ colors, looks }) => {
      const shapes = attributesOf(toSvg([group([ribbon])], options({ colors })), 'g');

      expect(shapes.map(({ style }) => style)).toEqual(looks);
    },
  );

  it('OBJ-06 AK3: with a marker over paper on a dark board should darken the paper and shine beside it', () => {
    const paper = { type: 'paper', width: 50, height: 50, scale: 1, color: 'note-mint' } as const;

    const svg = toSvg([group([paper]), group([ribbon])], options({ colors: 'dark' }));

    expect(attributesOf(svg, 'mask').map(({ id }) => id)).toEqual(['bright-a', 'dark-a']);
    const groups = attributesOf(svg, 'g').map(({ mask, style }) => mask ?? style);
    expect(groups).toEqual([
      undefined,
      'mix-blend-mode:darken',
      'url(#bright-a)',
      'mix-blend-mode:lighten',
      'url(#dark-a)',
    ]);
  });

  it('OBJ-06: with a pen should fill the outline in its colour and nothing else', () => {
    const pen = { ...ribbon, color: 'ink', isMarker: false } as const;

    const [shape] = attributesOf(toSvg([group([pen])], options()), 'path');

    expect(Object.keys(shape ?? {})).toEqual(['d', 'fill']);
  });
});

describe('text', () => {
  it('SVE-05 AK3: with two lines should place each on its own baseline', () => {
    const svg = toSvg([group([text('eins zwei drei')])], options());

    // Lines of 26 units, the baseline of the first lies 20 below its top.
    expect(attributesOf(svg, 'text')).toMatchObject([
      { x: '5', y: '47', 'font-size': '40', textLength: '180' },
      { x: '5', y: '99', 'font-size': '40', textLength: '80' },
    ]);
  });

  it('OBJ-04 AK22: with a text at an angle should turn it around its corner', () => {
    const turned: DrawItem = { ...text('eins'), turn: -Math.PI / 2 };

    const svg = toSvg([group([turned])], options());

    expect(attributesOf(svg, 'g')[1]).toEqual({ transform: 'rotate(-90 5 7)' });
  });

  it('with markup in a text should show it instead of running it', () => {
    const svg = toSvg([group([text('<script>"&"</script>', 900)])], options());

    expect(svg).toContain('>&lt;script&gt;&quot;&amp;&quot;&lt;/script&gt;</text>');
  });

  it('with characters that XML forbids should leave them out', () => {
    const svg = toSvg([group([text('a\u0000b\u000Bc\uD800d\uFFFFe', 900)])], options());

    expect(svg).toContain('>abcde</text>');
  });

  it('with a divided word should show the hyphen', () => {
    const svg = toSvg([group([text('Haftpflichtig', 70)])], options());

    expect(svg).toContain('>Haftp-</text>');
  });

  it('with text from right to left should begin at the right side', () => {
    const svg = toSvg([group([text('مرحبا')])], options());

    const [line] = attributesOf(svg, 'text');
    expect(line).toMatchObject({ x: '205', direction: 'rtl' });
    expect(line).not.toHaveProperty('textLength');
  });

  it('with an empty line should leave it out', () => {
    const svg = toSvg([group([text('eins\n\nzwei')])], options());

    expect(attributesOf(svg, 'text').map(({ y }) => y)).toEqual(['47', '151']);
  });
});

function styled(attrs: ParagraphAttrs | null, ...parts: [string, ...Mark[]][]): string {
  const content = parts.map(([part, ...marks]) => ({ type: 'text' as const, text: part, marks }));
  const paragraphs = styledParagraphs({
    type: 'doc',
    content: [{ type: 'paragraph', content, ...(attrs !== null && { attrs }) }],
  });
  const box = { width: 400, height: null, align: 'start', attempts: fixedSize(20) } as const;
  const laidOut: LaidOutText = {
    paragraphs: paragraphs.map((paragraph) => paragraph.text),
    layout: layoutText(paragraphs, box, testMeasure, splitWord),
    boxWidth: 400,
  };
  const item = { type: 'text', text: laidOut, color: 'note-ink', x: 5, y: 7, scale: 2 } as const;
  return toSvg([group([item])], options());
}

it('OBJ-01 AK3: with several looks in a line should keep it in one element', () => {
  const svg = styled(
    null,
    ['Holz ', { type: 'bold' }],
    ['da', { type: 'italic' }, { type: 'color', attrs: { color: 'brick' } }],
  );

  expect(attributesOf(svg, 'text')).toHaveLength(1);
  expect(attributesOf(svg, 'tspan')).toEqual([
    { x: '5', textLength: '100', lengthAdjust: 'spacing', 'font-weight': '700' },
    {
      ...{ x: '105', textLength: '40', lengthAdjust: 'spacing', 'font-style': 'italic' },
      fill: 'var(--zk-color-note-text-brick)',
    },
  ]);
});

it('with a program should name the font of its letters', () => {
  const written = ['let cake;'];
  const attempts = fixedSize(20);
  const box = { width: 400, height: null, align: 'start', attempts, isCode: true } as const;
  const layout = layoutText(written.map(plainParagraph), box, testMeasure, splitWord);
  const place = { color: 'note-ink', x: 5, y: 7, scale: 2 } as const;

  const svg = toSvg(
    [group([{ type: 'text', text: { paragraphs: written, layout, boxWidth: 400 }, ...place }])],
    options(),
  );

  const { fontFamily, fontWeight } = tokens.typography.code;
  expect(attributesOf(svg, 'text')).toMatchObject([
    { 'font-family': `${fontFamily}, ui-monospace, monospace`, 'font-weight': String(fontWeight) },
  ]);
});

it('OBJ-01 AK3: with a link and struck text should draw their lines', () => {
  const svg = styled(null, [
    'Holz',
    { type: 'strike' },
    { type: 'link', attrs: { href: 'https://example.org/' } },
  ]);

  expect(attributesOf(svg, 'text')[0]).toMatchObject({
    'text-decoration': 'underline line-through',
  });
});

it('OBJ-01 AK3: with an item of a list should draw its marker before the text', () => {
  const [marker, content] = attributesOf(styled({ list: 'number', level: 0 }, ['Holz']), 'text');

  // With this font a number and its gap need 27 units, a little more than one step.
  expect(marker).toMatchObject({ x: '5' });
  expect(content).toMatchObject({ x: '59' });
});

it('OBJ-01 AK3: with a ticked item without text should still draw the box', () => {
  const svg = styled({ list: 'check', level: 0, checked: true });

  expect(attributesOf(svg, 'path')).toMatchObject([
    { fill: 'none', stroke: 'var(--zk-color-note-ink)' },
  ]);
});

const kindsWithText = objectKinds.filter((kind) => {
  const fields: readonly string[] = kinds[kind].textFields;
  return fields.includes('text');
});

function drawn(kind: ObjectKind): string {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord });
  scene.load(new TestDocument(testObject('a', kind, {}, 'Idee')));
  const list = scene.layers.map((entry) => {
    scene.layOut(entry);
    return scene.groupOf(entry);
  });
  return toSvg(list, options());
}

it.each(kindsWithText)(
  'SVE-05 AK3: with an object of the kind "%s" should contain its text',
  (kind) => {
    expect(drawn(kind)).toContain('>Idee</text>');
  },
);

it('WRK-04 AK2: with the sheet of a hidden note should contain no text', () => {
  expect(drawn('hidden_sheet')).not.toContain('<text');
});

const file = { colors: 'light', title: 'Plan' } as const;

it('SVE-05 AK3: with the board font at hand should put it into the file', () => {
  const fonts =
    "@font-face{font-family:Figtree;src:url(data:font/woff2;base64,AA==) format('woff2')}";

  const svg = toSvg([], options({ ...file, fonts }));

  expect(svg).toContain(`<style>${fonts}</style>`);
});

it('OBJ-01 AK3: with a link should lead there from a file, but not from a page', () => {
  const [paragraph] = styledParagraphs({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Mehr',
            marks: [{ type: 'link', attrs: { href: 'https://example.org/?a=1&b=2' } }],
          },
        ],
      },
    ],
  });
  if (paragraph === undefined) throw new Error('There is one paragraph.');
  const box = { width: 400, height: null, align: 'start', attempts: fixedSize(20) } as const;
  const layout = layoutText([paragraph], box, testMeasure, splitWord);
  const laidOut: LaidOutText = { paragraphs: [paragraph.text], layout, boxWidth: 400 };
  const item = { type: 'text', text: laidOut, color: 'ink', x: 0, y: 0, scale: 1 } as const;

  const [inFile, inPage] = [
    toSvg([group([item])], options(file)),
    toSvg([group([item])], options()),
  ];

  expect(attributesOf(inFile, 'a')).toEqual([{ href: 'https://example.org/?a=1&amp;b=2' }]);
  expect(attributesOf(inPage, 'a')).toEqual([]);
});

it('NOT-14 AK5: with raised notes should bend and shade the sheet, without them neither', () => {
  const paper = {
    type: 'paper',
    width: 200,
    height: 200,
    scale: 1,
    color: 'note-straw',
  } as const;

  const [flat, raised] = (['flat', 'raised'] as const).map((notePaper) =>
    toSvg([group([paper])], options({ ...file, notePaper })),
  );

  expect(flat).not.toContain('<linearGradient');
  expect(raised).toContain('<linearGradient');
  expect(raised).toContain('<feGaussianBlur');
});

it.each(['css_variables', 'light', 'dark'] as const)(
  'EXP-02: with a mixed colour should write it into the picture with %s',
  (colors) => {
    const item = { ...path(null), fill: `note-${mixed('1a2b3c')}` } as const;

    expect(toSvg([group([item])], options({ colors }))).toContain(`fill="${mixed('1a2b3c')}"`);
  },
);
