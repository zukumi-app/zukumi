import { z } from 'zod';
import { shapeVariants } from './geometry/shape-paths.ts';
import { card, cardToolSchema } from './kinds/card.ts';
import { connector, connectorToolSchema } from './kinds/connector.ts';
import { frame, frameToolSchema } from './kinds/frame.ts';
import { note, noteToolSchema } from './kinds/note.ts';
import { shape, shapeToolSchema } from './kinds/shape.ts';
import { markerWidths, penWidths, strokeToolSchema } from './kinds/stroke.ts';
import { table, tableToolSchema } from './kinds/table.ts';
import { text, textToolSchema } from './kinds/text.ts';
import { limits } from './limits.ts';
import { notificationKinds, type NotificationKind } from './notification-kinds.ts';
import { settings, settingSchemas } from './settings/index.ts';

export const preferencesSchema = z.strictObject({
  ...settingSchemas,
  /** Kinds of notifications the person wants to get. */
  notifications: z.record(z.enum(notificationKinds), z.boolean()),
  /** The shapes used last, the latest first. */
  recentShapes: z.array(z.enum(shapeVariants)).max(limits.recentShapes),
  /** A higher level is suggested only once. */
  levelHintShown: z.boolean(),
  toolDefaults: z.strictObject({
    note: noteToolSchema,
    text: textToolSchema,
    shape: shapeToolSchema,
    connector: connectorToolSchema,
    frame: frameToolSchema,
    stroke: strokeToolSchema,
    card: cardToolSchema,
    table: tableToolSchema,
  }),
});
export type Preferences = z.infer<typeof preferencesSchema>;
type ToolDefaults = Preferences['toolDefaults'];

/** Kinds that are not named stay as they are, because an older tab does not know all of them. */
export const preferencesPatchSchema = preferencesSchema
  .extend({ notifications: z.partialRecord(z.enum(notificationKinds), z.boolean()) })
  .exactPartial();
export type PreferencesPatch = z.infer<typeof preferencesPatchSchema>;

/** As saved some time ago. Keys that did not exist then are missing, also in the tool choices. */
export type StoredPreferences = Omit<PreferencesPatch, 'toolDefaults'> & {
  toolDefaults?: { [Tool in keyof ToolDefaults]?: Partial<ToolDefaults[Tool]> };
};

const { toolDefaults: toolSchemas, ...ownSchemas } = preferencesSchema.shape;

const initialSettings = Object.fromEntries(
  Object.entries(settings).map(([key, { initial }]) => [key, initial]),
) as Omit<Preferences, 'toolDefaults' | 'recentShapes' | 'levelHintShown' | 'notifications'>;

const allNotifications = Object.fromEntries(
  notificationKinds.map((kind) => [kind, true]),
) as Record<NotificationKind, boolean>;

const strokeTool: ToolDefaults['stroke'] = {
  tool: 'pen',
  pen: { color: 'ink', width: penWidths[0] },
  marker: { color: 'yellow', width: markerWidths[0] },
};

/** Fills in what is missing. A stored value that is not valid any more counts as missing. */
export function completePreferences(stored: StoredPreferences = {}): Preferences {
  const { note: noteTool, text: textTool, shape: shapeTool, ...tools } = toolSchemas.shape;
  const chosen = stored.toolDefaults ?? {};
  return {
    ...completed(ownSchemas, stored, {
      ...initialSettings,
      recentShapes: [],
      levelHintShown: false,
      notifications: allNotifications,
    }),
    // A kind that did not exist then is switched on.
    notifications: { ...allNotifications, ...stored.notifications },
    toolDefaults: {
      note: completed(noteTool.shape, chosen.note, note.defaults()),
      text: completed(textTool.shape, chosen.text, text.defaults()),
      shape: completed(shapeTool.shape, chosen.shape, shape.defaults()),
      connector: completed(tools.connector.shape, chosen.connector, connector.defaults()),
      frame: completed(tools.frame.shape, chosen.frame, frame.defaults()),
      stroke: completed(tools.stroke.shape, chosen.stroke, strokeTool),
      card: completed(tools.card.shape, chosen.card, card.defaults()),
      table: completed(tools.table.shape, chosen.table, table.defaults()),
    },
  };
}

/** As the server answers. A newer one may know settings and values this version does not. */
export const preferencesReplySchema = z
  .looseObject({})
  .transform((reply): Preferences => completePreferences(reply));

/** One value per schema: the stored one if it is valid, otherwise the default. */
function completed<Values extends object>(
  schemas: Readonly<Record<string, z.ZodType>>,
  stored: object = {},
  defaults: Values,
): Values {
  const [saved, others]: Readonly<Record<string, unknown>>[] = [{ ...stored }, { ...defaults }];
  const values = Object.entries(schemas).map(([name, schema]) => {
    const value = schema.safeParse(saved?.[name]);
    return [name, value.success ? value.data : others?.[name]];
  });
  // Every value fits its schema, and there is one for each of them.
  return Object.fromEntries(values) as Values;
}
