import { areas } from '../blocks/areas.ts';
import { beside } from '../blocks/block.ts';
import { table } from '../blocks/tables.ts';
import type { TemplatePlan } from '../plan.ts';

export const meetings = {
  meeting: {
    group: 'meetings',
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 15 },
    frames: [
      {
        name: 'agenda',
        blocks: [
          table({ columns: ['topic', 'who', 'minutes'], emptyRows: 6, widths: [560, 260, 180] }),
        ],
      },
      {
        name: 'notes',
        blocks: [
          areas({
            grid: ['discussed decided later'],
            fills: { discussed: 'white', decided: 'mint', later: 'mist' },
            notes: [2, 3],
          }),
        ],
      },
      {
        name: 'tasks',
        blocks: [
          table({ columns: ['what', 'who', 'until'], emptyRows: 6, widths: [520, 260, 220] }),
        ],
      },
    ],
    cover: 'notes',
    steps: [
      { do: 'talk', in: 'agenda', minutes: 5 },
      { do: 'talk', in: 'notes', minutes: 30 },
      { do: 'talk', in: 'tasks', minutes: 5 },
    ],
  },
  open_agenda: {
    group: 'meetings',
    minutes: { from: 30, to: 60 },
    people: { from: 3, to: 12 },
    frames: [
      {
        name: 'topics',
        blocks: [
          areas({
            grid: ['proposed current finished'],
            fills: { proposed: 'sky', current: 'salmon', finished: 'mist' },
            notes: [3, 3],
          }),
        ],
      },
      {
        name: 'take_away',
        blocks: [
          areas({ grid: ['insights'], fills: { insights: 'mint' }, notes: [4, 1] }),
          table({ columns: ['what', 'who', 'until'], emptyRows: 4, widths: [520, 260, 220] }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'topics', minutes: 4 },
      { do: 'talk', in: 'topics', minutes: 4 },
      { do: 'vote', in: 'topics', minutes: 2 },
      { do: 'talk', in: 'topics', minutes: 7 },
      { do: 'talk', in: 'topics', minutes: 7 },
      { do: 'talk', in: 'topics', minutes: 7 },
      { do: 'talk', in: 'take_away', minutes: 5 },
    ],
  },
  one_on_one: {
    group: 'meetings',
    minutes: { from: 15, to: 30 },
    people: { from: 2, to: 2 },
    frames: [
      {
        name: 'today',
        blocks: [
          areas({
            grid: ['mood topics#1', 'agreed topics#2'],
            fills: { mood: 'sand', 'topics#1': 'sky', 'topics#2': 'lilac', agreed: 'mint' },
            notes: [3, 2],
          }),
        ],
      },
      {
        name: 'earlier',
        blocks: [
          table({
            columns: ['day', 'was_agreed', 'became'],
            emptyRows: 8,
            widths: [200, 480, 480],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'earlier', minutes: 3 },
      { do: 'talk', in: 'today', minutes: 4 },
      { do: 'talk', in: 'today', minutes: 15 },
      { do: 'talk', in: 'today', minutes: 3 },
    ],
  },
  daily: {
    group: 'meetings',
    minutes: { from: 10, to: 15 },
    people: { from: 3, to: 10 },
    frames: [
      {
        name: 'round',
        blocks: [
          beside(
            table({
              columns: ['person', 'finished', 'today', 'obstacle'],
              emptyRows: 10,
              widths: [260, 420, 420, 420],
            }),
            areas({ grid: ['afterwards'], fills: { afterwards: 'sky' }, notes: [2, 3] }),
          ),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'round', minutes: 10 },
      { do: 'talk', in: 'round', minutes: 3 },
    ],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
