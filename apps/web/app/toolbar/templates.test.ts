import { kinds } from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { templatesFrom, type ToolDefaults } from './templates';

const { toolDefaults } = completePreferences();
const defaults: ToolDefaults = {
  ...toolDefaults,
  note: { format: 'wide', scale: 1.4, color: 'sky' },
  text: { fontSize: 40, color: 'petrol' },
  shape: { ...toolDefaults.shape, variant: 'diamond', fill: 'mint' },
};

it('NOT-01 AK1, ZFL-10 AK6: with the last choices of the person should create objects with them', () => {
  const { note, text } = templatesFrom(defaults);

  expect(note.kind).toBe('note');
  expect(note.props).toMatchObject({ format: 'wide', scale: 1.4, color: 'sky' });
  expect(note.props).not.toHaveProperty('author');
  expect(text.props).toMatchObject({ fontSize: 40, color: 'petrol', sizing: 'auto' });
});

it('with a diamond should be as large as every shape', () => {
  const template = templatesFrom(defaults).shape;

  expect(template.props).toMatchObject({ variant: 'diamond', width: 240, height: 160 });
  expect(
    kinds.shape.createSchema.safeParse({ ...template.props, x: 0, y: 0, order: 'V00000' }).success,
  ).toBe(true);
});
