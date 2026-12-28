import {
  boardObjectSchema,
  emptyTextField,
  inkColors,
  kinds,
  orderBetween,
  paperColors,
  shapeStartSize,
  type BoardObject,
  type ObjectKind,
} from '@zukumi/model';
import { richText } from './local-document.ts';
import { range } from '../src/range.ts';

const sentences = [
  'Kasse schließen',
  'Bitte die Haftpflichtversicherungsbescheinigung bis Freitag abgeben',
  'Akkuschrauber prüfen',
  'Neue Regale für den Keller',
  'Wer öffnet am Samstag?',
  'Leihscheine nachdrucken 🖨️',
  'Nachbarschaftsfest: Tische, Bänke, Lichterketten',
  'Säge ist zurück ✅',
  'Öffnungszeiten am Eingang aushängen',
  'Reparaturcafé mit dem Fahrradladen planen',
  'Zażółć gęślą jaźń',
  'Übergabe um 14:30 Uhr',
];

export function testId(number: number): string {
  return `00000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;
}

export function sampleObject(
  number: number,
  kind: ObjectKind,
  props: object,
  text: string,
): BoardObject {
  const id = testId(number);
  // The caller names the properties, so the schema has to say whether they suit the kind.
  return boardObjectSchema.parse({
    id,
    kind,
    props: { x: 0, y: 0, order: 'V00000', ...kinds[kind].defaults(), ...props },
    texts: Object.fromEntries(
      kinds[kind].textFields.map((field) => [
        field,
        { ...emptyTextField(id), content: richText(field === 'text' ? text : '') },
      ]),
    ),
    createdSeq: 1,
    changedSeqs: {},
  });
}

function pick<T>(items: readonly T[], index: number): T {
  const item = items[index % items.length];
  if (item === undefined) throw new Error('Nothing to pick from.');
  return item;
}

/** Of 50 objects 30 are notes, 17 shapes and 3 free texts. Nothing about it is random. */
export function sampleBoard(count: number): BoardObject[] {
  const columns = Math.ceil(Math.sqrt(count * 1.6));
  let order: string | null = null;
  return range(count).map((index) => {
    order = orderBetween(order, null);
    const place = {
      x: (index % columns) * 224 + ((index * 37) % 13) - 6,
      y: Math.floor(index / columns) * 224 + ((index * 53) % 11) - 5,
      order,
    };
    const text = pick(sentences, index * 7);
    const share = (index * 13) % 50;
    if (share < 30) {
      const color = pick(paperColors, Math.floor(index / 3));
      return sampleObject(index + 1, 'note', { ...place, color }, text);
    }
    if (share < 47) {
      const variant = pick(['rectangle', 'ellipse', 'diamond'] as const, index);
      const props = {
        ...place,
        ...shapeStartSize(variant),
        variant,
        fill: pick(['none', ...paperColors] as const, index),
        stroke: pick(inkColors, index),
        strokeStyle: pick(['solid', 'dashed', 'dotted'] as const, Math.floor(index / 5)),
      };
      return sampleObject(index + 1, 'shape', props, index % 2 === 0 ? 'Lager' : '');
    }
    const props = { ...place, width: 200, sizing: 'fixed', fontSize: 24 };
    return sampleObject(index + 1, 'text', props, text);
  });
}
