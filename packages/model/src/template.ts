import { z } from 'zod';
import { idSchema, type Point, type Rect } from './base.ts';
import { movedBy, outerRect } from './geometry/object-geometry.ts';
import { toCoordinate } from './kinds/definition.ts';
import { withProps } from './object-changes.ts';
import { boardObjectSchema, type BoardObject, type BoardState } from './objects.ts';
import { orderRun } from './order-run.ts';

/** Built-in templates, in the order in which they are offered. */
export const templateKeys = [
  'retrospective',
  'ideas',
  'decision',
  'introductions',
  'journey',
  'process',
  'quarter',
] as const;
export const templateKeySchema = z.enum(templateKeys);
export type TemplateKey = z.infer<typeof templateKeySchema>;

const spanSchema = z.object({ from: z.int().min(1), to: z.int().min(1) });

export const templateSchema = z.object({
  key: templateKeySchema,
  name: z.string().min(1),
  purpose: z.string().min(1),
  minutes: spanSchema,
  people: spanSchema,
  /** What the steps of the agenda do, in their order. */
  activities: z.array(z.enum(['open', 'show', 'hidden', 'vote'])),
  /** For a picture of the content, from bottom to top. */
  objects: z.array(boardObjectSchema),
});
export type Template = z.infer<typeof templateSchema>;

export const templateListSchema = z.object({ templates: z.array(templateSchema) });
export type TemplateList = z.infer<typeof templateListSchema>;

/** What the browser needs to show the new part of the board and to take it back. */
export const insertedTemplateSchema = z.object({
  objects: z.array(idSchema),
  area: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  /** Only people who may moderate bring the agenda along. */
  hasAgenda: z.boolean(),
});
export type InsertedTemplate = z.infer<typeof insertedTemplateSchema>;

const distance = 200;

/** Moves new objects to the right of everything there is, above all other layers. */
export function placeBeside(state: BoardState, objects: readonly BoardObject[]): BoardObject[] {
  const ownArea = outerArea(objects);
  const taken = [...state.objects.values()];
  const target = besideContent(taken) ?? { x: 0, y: 0 };
  const by = { x: toCoordinate(target.x - ownArea.x), y: toCoordinate(target.y - ownArea.y) };
  const orders = orderRun(greatest(taken.map(({ props }) => props.order)), null, objects.length);
  const frames = objects.filter(({ kind }) => kind === 'frame');
  const positions = orderRun(greatest(taken.flatMap(positionOf)), null, frames.length);
  return objects.map((object, index) => {
    const position = positions[frames.indexOf(object)];
    return withProps(object, {
      ...movedBy(object, by),
      order: orders[index],
      ...(position !== undefined && { position }),
    });
  });
}

/** Only people with full access may leave something protected. For everybody else it is locked. */
export function withoutProtection(objects: readonly BoardObject[]): BoardObject[] {
  return objects.map((object) =>
    object.props.protected ? withProps(object, { protected: false, locked: true }) : object,
  );
}

/** The smallest area around at least one object. Whatever they are attached to has to be among them. */
export function outerArea(objects: readonly BoardObject[]): Rect {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const rects = objects.map((object) => outerRect(object, (id) => byId.get(id)));
  const [left, top] = [Math.min(...rects.map(({ x }) => x)), Math.min(...rects.map(({ y }) => y))];
  const right = Math.max(...rects.map(({ x, width }) => x + width));
  const bottom = Math.max(...rects.map(({ y, height }) => y + height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function positionOf(object: BoardObject): string[] {
  return object.kind === 'frame' ? [object.props.position] : [];
}

function greatest(keys: readonly string[]): string | null {
  return keys.reduce<string | null>(
    (last, key) => (last === null || key > last ? key : last),
    null,
  );
}

/** Free space to the right of everything, at the height where it begins. `null` on an empty board. */
export function besideContent(objects: readonly BoardObject[]): Point | null {
  if (objects.length === 0) return null;
  const { x, y, width } = outerArea(objects);
  return { x: toCoordinate(x + width + distance), y: toCoordinate(y) };
}
