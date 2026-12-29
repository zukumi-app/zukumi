/// <reference types="node" />
import { expect, it } from 'vitest';
import { buildTemplate } from '../../../apps/server/src/templates/build-template.ts';
import { templateKeys, type TemplateKey } from '../../../apps/server/src/templates/catalogue.ts';
import { languages, plainText, type BoardObject, type Language, type Rect } from '@zukumi/model';
import { Scene } from '../src/scene/scene.ts';
import type { SceneObject } from '../src/scene/scene-object.ts';
import { TestDocument, testMeasure } from '../src/test-support.ts';

const everyTemplate = templateKeys.flatMap((key) =>
  languages.map((language) => [key, language] as const),
);

/** Chinese and Japanese letters are as wide as they are high, Cyrillic ones a little wider. */
const wideLetter = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}、。！？（）「」～]/u;

function widthOf(text: string, fontSize: number): number {
  const shares = Array.from(text, (letter) => {
    if (wideLetter.test(letter)) return 1;
    return /\p{Script=Cyrillic}/u.test(letter) ? 0.56 : 0.5;
  });
  return shares.reduce((sum, share) => sum + share, 0) * fontSize;
}

const measure = { ...testMeasure, width: widthOf, advance: widthOf };

/** The template with every place and every text the way a board shows it. */
function shown(key: TemplateKey, language: Language) {
  const { objects } = buildTemplate(key, language);
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure, splitWord: () => [] });
  scene.load(new TestDocument(...objects));
  const entries = objects.flatMap(({ id }) => scene.get(id) ?? []);
  return { scene, entries };
}

const textOf = ({ texts }: BoardObject): string => {
  const [first] = Object.values(texts);
  return first === undefined ? '' : plainText(first.content);
};
const nameOf = ({ object }: SceneObject): string => `${object.kind} ${textOf(object)}`;

function isWithin(inner: Rect, outer: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function isOverlapping(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Connectors lead to objects, and only the parts of a drawing without a text lie on each other. */
function takesRoom({ object }: SceneObject): boolean {
  const isScenery = object.kind === 'shape' && object.props.locked && textOf(object) === '';
  return object.kind !== 'connector' && !isScenery;
}

it.each(everyTemplate)(
  'BRD-06 AK2: with "%s" in "%s" should keep all in its frame',
  (key, language) => {
    const { scene, entries } = shown(key, language);

    const outside = entries.filter(({ object, rect }) => {
      const { parent } = object.props;
      const holder = parent === null ? undefined : scene.get(parent);
      return holder !== undefined && !isWithin(rect, holder.rect);
    });

    expect(outside.map(nameOf)).toEqual([]);
  },
);

it.each(everyTemplate)(
  'BRD-06 AK2: with "%s" in "%s" should put nothing on something else',
  (key, language) => {
    const entries = shown(key, language).entries.filter(takesRoom);

    const pairs = entries.flatMap((one, index) =>
      entries
        .slice(index + 1)
        .filter(
          (other) =>
            other.object.props.parent === one.object.props.parent &&
            isOverlapping(one.rect, other.rect),
        )
        .map((other) => [nameOf(one), nameOf(other)]),
    );

    expect(pairs).toEqual([]);
  },
);

it.each(everyTemplate)(
  'BRD-06 AK2: with "%s" in "%s" should show every text whole',
  (key, language) => {
    const { scene, entries } = shown(key, language);

    expect(entries.filter((entry) => scene.hidesText(entry)).map(nameOf)).toEqual([]);
  },
);
