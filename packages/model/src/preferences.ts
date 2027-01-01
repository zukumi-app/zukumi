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
import { settingKeys, settings, settingSchemas, type SettingKey } from './settings/index.ts';
import { hasEvery, keysOf, recordOf } from './typed-object.ts';

const everyPreference = z.strictObject({
  ...settingSchemas,
  /** Kinds of notifications the person wants to get. */
  notifications: z.record(z.enum(notificationKinds), z.boolean()),
  /** Whether others see the picture from the sign-in service. Otherwise they see the figure. */
  showOwnPicture: z.boolean(),
  /** The shapes used last, the latest first. */
  recentShapes: z.array(z.enum(shapeVariants)).max(limits.recentShapes),
  /** How fine the grid is or last was, for switching it on again. */
  gridStep: settingSchemas.grid.exclude(['off']),
  /** A higher level is suggested only once. */
  levelHintShown: z.boolean(),
  /** New people are told once what they can adapt. Whether they look there is not stored. */
  settingsHintShown: z.boolean(),
  /** Whoever hides their pointer is told once that the organization shows it all the same. */
  pointerHintShown: z.boolean(),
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
export type Preferences = z.infer<typeof everyPreference>;
type ToolDefaults = Preferences['toolDefaults'];

/** What came after the first release may be missing, because older tabs do not know it. */
export const preferencesSchema = everyPreference.partial({
  largerText: true,
  strongerContrast: true,
  largerTargets: true,
  overviewTeams: true,
  overviewLayout: true,
  settingsHintShown: true,
  pointerHintShown: true,
  showOwnPicture: true,
  gridStep: true,
});

/** Kinds that are not named stay as they are, because an older tab does not know all of them. */
export const preferencesPatchSchema = everyPreference
  .extend({ notifications: z.partialRecord(z.enum(notificationKinds), z.boolean()) })
  .exactPartial();
export type PreferencesPatch = z.infer<typeof preferencesPatchSchema>;

/** As saved some time ago. Keys that did not exist then are missing, also in the tool choices. */
export type StoredPreferences = Omit<PreferencesPatch, 'toolDefaults'> & {
  toolDefaults?: { [Tool in keyof ToolDefaults]?: Partial<ToolDefaults[Tool]> };
};

const { toolDefaults: toolSchemas, ...ownSchemas } = everyPreference.shape;

/** The type of each value gets lost when they are listed, so the schemas have to confirm it. */
function areSettings(
  values: Readonly<Record<string, unknown>>,
): values is Pick<Preferences, SettingKey> {
  return settingKeys.every((key) => settingSchemas[key].safeParse(values[key]).success);
}

function initialValues(): Pick<Preferences, SettingKey> {
  const values = Object.fromEntries(settingKeys.map((key) => [key, settings[key].initial]));
  if (!areSettings(values)) throw new Error('A setting begins with a value it does not accept');
  return values;
}

const initialSettings = initialValues();

const allNotifications: Record<NotificationKind, boolean> = recordOf(notificationKinds, () => true);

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
      showOwnPicture: true,
      recentShapes: [],
      gridStep: 'medium',
      levelHintShown: false,
      settingsHintShown: false,
      pointerHintShown: false,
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
  schemas: { readonly [Name in keyof Values]: z.ZodType<Values[Name]> },
  stored: object | undefined,
  defaults: NoInfer<Values>,
): Values {
  const saved: Readonly<Record<string, unknown>> = { ...stored };
  const values: Partial<Values> = {};
  const names = keysOf(schemas);
  for (const name of names) {
    const value = schemas[name].safeParse(saved[name]);
    values[name] = value.success ? value.data : defaults[name];
  }
  if (!hasEvery(values, names)) throw new Error('A preference got no value');
  return values;
}
