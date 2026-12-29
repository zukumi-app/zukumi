import { z } from 'zod';
import { languageSchema, lineSchema } from '../base.ts';
import { limits } from '../limits.ts';
import { keysOf } from '../typed-object.ts';
import { amount, choice, levels, toggle } from './definition.ts';
import { keyChordSchema } from './key-chord.ts';

/** Names of commands live in the browser. What it does not know any more it leaves out. */
const commandSchema = z
  .string()
  .regex(/^[a-z]+(_[a-z]+)*$/)
  .max(40);
const shortcutsSchema = z
  .record(commandSchema, keyChordSchema.nullable())
  .refine((chosen) => Object.keys(chosen).length <= limits.ownShortcuts);
const toolsSchema = z.array(commandSchema).min(1).max(limits.toolsInToolbar);
const toolsetsSchema = z
  .array(
    z.strictObject({ name: lineSchema(limits.toolsetNameCharacters).min(1), tools: toolsSchema }),
  )
  .max(limits.ownToolsets);
const noToolsets: z.infer<typeof toolsetsSchema> = [];
const noShortcuts: z.infer<typeof shortcutsSchema> = {};

/**
 * The only list of settings. The page, its search, the checks and the initial values follow from it.
 * The order is the order on the page.
 */
export const settings = {
  level: choice({ level: 'simple', section: 'general' }, levels, 'simple'),
  language: {
    level: 'simple',
    section: 'general',
    control: 'language',
    /** `null` follows the browser. */
    schema: languageSchema.nullable(),
    initial: null,
  },
  colorScheme: choice(
    { level: 'simple', section: 'general' },
    ['system', 'light', 'dark'],
    'system',
  ),
  /** Whether the teams stand in a column beside the boards. By itself only with many teams. */
  overviewTeams: choice(
    { level: 'simple', section: 'overview' },
    ['automatic', 'always', 'never'],
    'automatic',
  ),
  /** How the boards of the overview and of a team look. By itself a list only with many boards. */
  overviewLayout: choice(
    { level: 'simple', section: 'overview' },
    ['automatic', 'tiles', 'list'],
    'automatic',
  ),
  /** Everything here is an extra. What everybody needs to use the pages is never a setting. */
  largerText: toggle({ level: 'simple', section: 'accessibility' }, false),
  strongerContrast: toggle({ level: 'simple', section: 'accessibility' }, false),
  /** Whether a pointer gets buttons and fields as large as a finger does. */
  largerTargets: toggle({ level: 'simple', section: 'accessibility' }, false),
  /** Whether pointers of others glide. The choice of the system counts until a person decides. */
  motion: choice(
    { level: 'simple', section: 'accessibility' },
    ['system', 'reduced', 'full'],
    'system',
  ),
  toolbarSide: choice(
    { level: 'simple', section: 'toolbar' },
    ['bottom', 'left', 'right', 'top'],
    'bottom',
  ),
  toolbarSize: choice(
    { level: 'advanced', section: 'toolbar' },
    ['small', 'medium', 'large'],
    'medium',
  ),
  /** Names below the tools. By level they are shown on the simple one. */
  toolbarLabels: choice(
    { level: 'expert', section: 'toolbar' },
    ['by_level', 'always', 'never'],
    'by_level',
  ),
  /** The tools a person has chosen, in their order. `null` follows the level. */
  tools: {
    level: 'advanced',
    section: 'toolbar',
    control: 'tools',
    schema: toolsSchema.nullable(),
    initial: null,
  },
  /** Choices of tools a person has saved under a name. */
  toolsets: {
    level: 'expert',
    section: 'toolbar',
    control: 'toolsets',
    schema: toolsetsSchema,
    initial: noToolsets,
  },
  /** The side for panels and for the view. */
  handedness: choice({ level: 'advanced', section: 'toolbar' }, ['right', 'left'], 'right'),
  /** Whether the toolbar disappears while nobody needs it. */
  toolbarHides: toggle({ level: 'expert', section: 'toolbar' }, false),
  /** Whether notes look like curved paper. */
  notePaper: choice({ level: 'advanced', section: 'board' }, ['flat', 'raised'], 'flat'),
  showOwnPointer: toggle({ level: 'simple', section: 'board' }, true),
  showOtherPointers: toggle({ level: 'simple', section: 'board' }, true),
  /** Whether the pins of comments stand on the board. The list and its number stay. */
  showComments: toggle({ level: 'expert', section: 'board' }, true),
  /** How strongly moving objects are drawn to the edges of others. */
  snapping: choice({ level: 'advanced', section: 'board' }, ['off', 'soft', 'strong'], 'soft'),
  /** Whether objects without a neighbour snap to a grid, and how wide it is. */
  grid: choice({ level: 'expert', section: 'board' }, ['off', 'fine', 'medium', 'coarse'], 'off'),
  /** What turning the wheel does without a further key. */
  wheel: choice({ level: 'expert', section: 'input' }, ['pan', 'zoom'], 'pan'),
  singleKeyShortcuts: toggle({ level: 'advanced', section: 'input' }, true),
  /** Board units an arrow key moves the selection by. */
  nudgeStep: amount({ level: 'expert', section: 'input' }, { min: 1, max: 20 }, 1),
  /** Keys a person has chosen for a command. `null` leaves the command without any. */
  shortcuts: {
    level: 'expert',
    section: 'input',
    control: 'shortcuts',
    schema: shortcutsSchema,
    initial: noShortcuts,
  },
  announceOthers: toggle({ level: 'simple', section: 'notifications' }, true),
  /** Whether the end of a timer can be heard. */
  timerSound: toggle({ level: 'advanced', section: 'notifications' }, true),
} as const;

export type SettingKey = keyof typeof settings;
export const settingKeys: readonly SettingKey[] = keysOf(settings);
/** They can hint at somebody's health, so they are stored encrypted and nobody else sees them. */
export const sealedSettings = settingKeys.filter(
  (key) => settings[key].section === 'accessibility',
);

/** Every key of the list has its schema. */
export const settingSchemas = {
  level: settings.level.schema,
  language: settings.language.schema,
  colorScheme: settings.colorScheme.schema,
  largerText: settings.largerText.schema,
  strongerContrast: settings.strongerContrast.schema,
  largerTargets: settings.largerTargets.schema,
  motion: settings.motion.schema,
  toolbarSide: settings.toolbarSide.schema,
  toolbarSize: settings.toolbarSize.schema,
  toolbarLabels: settings.toolbarLabels.schema,
  tools: settings.tools.schema,
  toolsets: settings.toolsets.schema,
  handedness: settings.handedness.schema,
  toolbarHides: settings.toolbarHides.schema,
  overviewTeams: settings.overviewTeams.schema,
  overviewLayout: settings.overviewLayout.schema,
  notePaper: settings.notePaper.schema,
  showOwnPointer: settings.showOwnPointer.schema,
  showOtherPointers: settings.showOtherPointers.schema,
  showComments: settings.showComments.schema,
  snapping: settings.snapping.schema,
  grid: settings.grid.schema,
  wheel: settings.wheel.schema,
  singleKeyShortcuts: settings.singleKeyShortcuts.schema,
  nudgeStep: settings.nudgeStep.schema,
  shortcuts: settings.shortcuts.schema,
  announceOthers: settings.announceOthers.schema,
  timerSound: settings.timerSound.schema,
} as const satisfies Readonly<Record<SettingKey, z.ZodType>>;
