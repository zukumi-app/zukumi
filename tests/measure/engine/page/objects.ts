import { sampleObject } from '../../../../packages/engine/dev/sample.ts';

export type BoardObject = ReturnType<typeof sampleObject>;

const sentence = 'Bitte die Haftpflichtversicherungsbescheinigung bis Freitag abgeben';

/** Places between the pixels, as they result from dragging. */
export const writtenObjects: readonly { readonly name: string; readonly object: BoardObject }[] = [
  {
    name: 'a note',
    object: sampleObject(1, 'note', { x: 10.37, y: 20.81, order: 'V00000' }, sentence),
  },
  {
    name: 'a large wide note',
    object: sampleObject(
      2,
      'note',
      { x: 3.3, y: 7.7, order: 'V00000', format: 'wide', scale: 1.4, color: 'sky' },
      `${sentence}\n\nDanke!`,
    ),
  },
  {
    name: 'an emoji in a note',
    object: sampleObject(5, 'note', { x: 10.37, y: 20.81, order: 'V00000' }, `${sentence} 👍🏽`),
  },
  {
    name: 'several emoji in a note',
    object: sampleObject(
      6,
      'note',
      { x: 10.37, y: 20.81, order: 'V00000' },
      'Säge 🪚 zurück ✅ um 14 Uhr 🎉',
    ),
  },
  {
    name: 'free text',
    object: sampleObject(
      3,
      'text',
      { x: 11.2, y: 5.9, order: 'V00000', width: 300, sizing: 'fixed', fontSize: 24 },
      sentence,
    ),
  },
  {
    name: 'a shape',
    object: sampleObject(
      4,
      'shape',
      { x: 1.1, y: 2.2, order: 'V00000', variant: 'ellipse', width: 260, height: 180 },
      'Lager und Werkstatt',
    ),
  },
  {
    name: 'a long word in a narrow diamond',
    object: sampleObject(
      7,
      'shape',
      {
        x: 1.1,
        y: 2.2,
        order: 'V00000',
        variant: 'diamond',
        width: 180,
        height: 140,
        fontSize: 18,
      },
      'Entscheidung',
    ),
  },
];
