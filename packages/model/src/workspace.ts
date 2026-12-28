import { z } from 'zod';
import { idSchema } from './base.ts';
import { personColors } from './colors.ts';
import { personRefSchema } from './person-ref.ts';
import { teamRoleSchema } from './rights.ts';

// Teams

/** Own signs, drawn like the icons. A team is never recognised by its colour alone. */
export const teamSigns = [
  'anchor',
  'bell',
  'bridge',
  'kite',
  'key',
  'lamp',
  'leaf',
  'moon',
  'mountain',
  'sun',
  'tree',
  'wave',
] as const;

export const teamSignSchema = z.enum(teamSigns);

export type TeamSign = z.infer<typeof teamSignSchema>;

/**
 * Further signs. Tabs of the first version know only those above, so the choice among these has a
 * property of its own and each team keeps one of the others.
 */
export const moreTeamSigns = [
  'briefcase',
  'calendar',
  'clipboard_list',
  'megaphone',
  'target',
  'chart_line',
  'folder',
  'presentation',
  'handshake',
  'scale',
  'landmark',
  'lightbulb',
  'wrench',
  'hammer',
  'paintbrush',
  'scissors',
  'ruler',
  'cog',
  'drill',
  'plug',
  'package',
  'warehouse',
  'truck',
  'shovel',
  'flower',
  'sprout',
  'clover',
  'trees',
  'tent_tree',
  'cat',
  'bird',
  'fish',
  'snail',
  'cloud_sun',
  'snowflake',
  'flame',
  'bike',
  'car',
  'bus',
  'train_front',
  'sailboat',
  'plane',
  'compass',
  'map',
  'backpack',
  'tent',
  'footprints',
  'globe',
  'house',
  'door_open',
  'sofa',
  'bed',
  'cooking_pot',
  'coffee',
  'cake_slice',
  'apple',
  'shopping_basket',
  'washing_machine',
  'armchair',
  'umbrella',
  'book',
  'guitar',
  'camera',
  'palette',
  'ticket',
  'trophy',
  'gamepad',
  'puzzle',
  'drama',
  'gift',
  'graduation_cap',
  'heart',
] as const;

export type MoreTeamSign = (typeof moreTeamSigns)[number];

export const teamSchema = z.object({
  id: idSchema,
  name: z.string(),
  color: z.enum(personColors),
  sign: teamSignSchema,
  /** Replaces the sign. Any text, so that a tab can cope with an icon it does not know yet. */
  icon: z.string().exactOptional(),
  /** A picture instead of both. A new one gets a new id. */
  logo: idSchema.exactOptional(),
  /** Of the reader. `null` for the administration of the organization, from outside the team. */
  role: teamRoleSchema.nullable(),
});

export type Team = z.infer<typeof teamSchema>;

/** What a team looks like to everybody who meets one of its boards. */
export type TeamLook = Pick<Team, 'id' | 'name' | 'color' | 'sign' | 'icon' | 'logo'>;

export const projectSchema = z.object({ id: idSchema, name: z.string() });

export type Project = z.infer<typeof projectSchema>;

// Places of boards

export const placeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('personal'), owner: personRefSchema }),
  z.object({
    type: z.literal('team'),
    team: teamSchema.omit({ role: true }),
    project: projectSchema.nullable(),
  }),
]);

export type Place = z.infer<typeof placeSchema>;
