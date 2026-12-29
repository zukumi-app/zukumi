import { areas } from '../blocks/areas.ts';
import { notes } from '../blocks/diagrams.ts';
import { table } from '../blocks/tables.ts';
import { weather } from '../blocks/weather.ts';
import type { TemplatePlan } from '../plan.ts';

const profile = 'profile';
const profileColors = ['mint', 'sky', 'lilac', 'salmon'] as const;

export const team = {
  icebreaker: {
    group: 'team',
    minutes: { from: 10, to: 20 },
    people: { from: 3, to: 16 },
    frames: [
      {
        name: 'profiles',
        blocks: [
          notes(
            { color: profileColors, perRow: 4, isWide: true, scale: 1.4 },
            ...Array.from({ length: 8 }, () => profile),
          ),
        ],
      },
      {
        name: 'questions',
        blocks: [
          notes(
            { color: 'white', perRow: 3, scale: 1.4 },
            ...Array.from({ length: 6 }, (_, index) => `ask_${String(index + 1)}`),
          ),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'profiles', minutes: 5 },
      { do: 'show', in: 'profiles', minutes: 8 },
      { do: 'talk', in: 'questions', minutes: 5 },
    ],
  },
  team_agreement: {
    group: 'team',
    minutes: { from: 60, to: 90 },
    people: { from: 3, to: 12 },
    frames: [
      {
        name: 'agreement',
        blocks: [
          areas({
            grid: ['mission goals roles', 'values rules conflicts'],
            fills: {
              ...{ mission: 'lilac', goals: 'mint', roles: 'sky' },
              ...{ values: 'sand', rules: 'white', conflicts: 'salmon' },
            },
            notes: [3, 2],
          }),
        ],
      },
      {
        name: 'consent',
        blocks: [
          table({ columns: ['name', 'agrees', 'missing'], emptyRows: 8, widths: [300, 200, 500] }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'agreement', minutes: 5 },
      { do: 'write', in: 'agreement', minutes: 10 },
      { do: 'talk', in: 'agreement', minutes: 40 },
      { do: 'talk', in: 'consent', minutes: 10 },
    ],
  },
  check_in: {
    group: 'team',
    minutes: { from: 5, to: 10 },
    people: { from: 2, to: 20 },
    frames: [
      {
        name: 'mood',
        blocks: [weather(['storm', 'rain', 'clouds', 'bright', 'sun'])],
      },
      {
        name: 'today',
        blocks: [
          areas({
            grid: ['need', 'give'],
            fills: { need: 'sky', give: 'mint' },
            notes: [4, 2],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'mood', minutes: 2 },
      { do: 'talk', in: 'mood', minutes: 4 },
      { do: 'talk', in: 'today', minutes: 3 },
    ],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
