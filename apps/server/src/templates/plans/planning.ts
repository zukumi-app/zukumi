import { areas, space } from '../blocks/areas.ts';
import { beside } from '../blocks/block.ts';
import { chain } from '../blocks/diagrams.ts';
import { schedule } from '../blocks/schedule.ts';
import { kanban, table } from '../blocks/tables.ts';
import type { TemplatePlan } from '../plan.ts';

const weeks = Array.from({ length: 12 }, (_, index) => `week#${String(index + 1)}`);

export const planning = {
  kanban: {
    group: 'planning',
    minutes: { from: 5, to: 15 },
    people: { from: 1, to: 15 },
    frames: [
      {
        name: 'tasks',
        blocks: [
          kanban(
            { title: 'open', cards: ['card_new', 'card_person', 'card_day'] },
            { title: 'doing', cards: ['card_move'] },
            { title: 'checking' },
            { title: 'done' },
          ),
        ],
      },
    ],
    steps: [],
  },
  project_start: {
    group: 'planning',
    minutes: { from: 60, to: 90 },
    people: { from: 3, to: 15 },
    frames: [
      {
        name: 'frame',
        blocks: [
          areas({
            grid: ['why goal people', 'inside outside questions'],
            fills: {
              ...{ why: 'lilac', goal: 'mint', people: 'sky' },
              ...{ inside: 'white', outside: 'mist', questions: 'salmon' },
            },
          }),
        ],
      },
      {
        name: 'way',
        blocks: [
          chain('sky', 'milestone#1', 'milestone#2', 'milestone#3', 'milestone#4'),
          table({ columns: ['what', 'who', 'until'], emptyRows: 6, widths: [560, 320, 240] }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'frame', minutes: 10 },
      { do: 'write', in: 'frame', minutes: 10 },
      { do: 'talk', in: 'frame', minutes: 20 },
      { do: 'talk', in: 'way', minutes: 20 },
    ],
  },
  timeline: {
    group: 'planning',
    minutes: { from: 30, to: 60 },
    people: { from: 1, to: 8 },
    frames: [
      {
        name: 'plan',
        blocks: [
          schedule({
            columns: weeks,
            lanes: ['prepare', 'build', 'check', 'hand_over'],
            bars: [
              { text: 'collect_needs', lane: 0, from: 0, to: 3, fill: 'sky' },
              { text: 'first_part', lane: 1, from: 2, to: 6, fill: 'mint' },
              { text: 'second_part', lane: 1, from: 6, to: 9, fill: 'mint' },
              { text: 'try_out', lane: 2, from: 5, to: 7, fill: 'lilac' },
              { text: 'correct', lane: 2, from: 8, to: 10, fill: 'lilac' },
              { text: 'introduce', lane: 3, from: 10, to: 12, fill: 'sand' },
            ],
            milestones: [
              { lane: 0, at: 4 },
              { lane: 2, at: 11 },
            ],
            columnWidth: 160,
          }),
        ],
      },
    ],
    steps: [],
  },
  roles: {
    group: 'planning',
    minutes: { from: 20, to: 45 },
    people: { from: 2, to: 10 },
    frames: [
      {
        name: 'who_does_what',
        blocks: [
          table({
            columns: ['task', 'person#1', 'person#2', 'person#3', 'person#4', 'person#5'],
            rows: ['item#1', 'item#2', 'item#3', 'item#4', 'item#5', 'item#6'],
            widths: [440, 240, 240, 240, 240, 240],
          }),
          areas({
            grid: ['does owns advises hears'],
            fills: { does: 'mint', owns: 'salmon', advises: 'sky', hears: 'mist' },
            notes: [1, 0],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'who_does_what', minutes: 8 },
      { do: 'talk', in: 'who_does_what', minutes: 15 },
      { do: 'talk', in: 'who_does_what', minutes: 7 },
    ],
  },
  risks: {
    group: 'planning',
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 10 },
    frames: [
      {
        name: 'rate',
        blocks: [
          beside(
            space(2, 4, 'straw'),
            areas({
              grid: [
                'prepare#1 act#1 act#2',
                'watch#1 prepare#2 act#3',
                'watch#2 watch#3 prepare#3',
              ],
              fills: {
                ...{ 'watch#1': 'mint', 'watch#2': 'mint', 'watch#3': 'mint' },
                ...{ 'prepare#1': 'sand', 'prepare#2': 'sand', 'prepare#3': 'sand' },
                ...{ 'act#1': 'salmon', 'act#2': 'salmon', 'act#3': 'salmon' },
              },
              notes: [2, 1],
              axes: { x: 'damage', y: 'likelihood' },
            }),
          ),
        ],
      },
      {
        name: 'measures',
        blocks: [
          table({
            columns: ['risk', 'measure', 'who', 'until'],
            emptyRows: 6,
            widths: [420, 480, 240, 200],
          }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'rate', minutes: 8 },
      { do: 'talk', in: 'rate', minutes: 15 },
      { do: 'talk', in: 'measures', minutes: 15 },
    ],
  },
  premortem: {
    group: 'planning',
    minutes: { from: 60, to: 70 },
    people: { from: 3, to: 11 },
    frames: [
      {
        name: 'failure',
        blocks: [
          areas({
            grid: ['reasons reasons heaviest'],
            fills: { reasons: 'mist', heaviest: 'salmon' },
            notes: [3, 4],
          }),
        ],
      },
      {
        name: 'prevention',
        blocks: [
          table({
            columns: ['reason', 'action', 'sign', 'who'],
            emptyRows: 6,
            widths: [360, 420, 420, 220],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'failure', minutes: 5 },
      { do: 'write_anonymously', in: 'failure', minutes: 10 },
      { do: 'talk', in: 'failure', minutes: 15 },
      { do: 'vote', in: 'failure', minutes: 5 },
      { do: 'talk', in: 'prevention', minutes: 25 },
    ],
  },
  sprint_planning: {
    group: 'planning',
    minutes: { from: 60, to: 120 },
    people: { from: 3, to: 10 },
    frames: [
      {
        name: 'frame',
        blocks: [
          areas({ grid: ['goal'], fills: { goal: 'mint' }, notes: [4, 1] }),
          table({ columns: ['person', 'days', 'absent'], emptyRows: 6, widths: [360, 200, 400] }),
        ],
      },
      {
        name: 'choice',
        blocks: [
          kanban(
            {
              title: 'stock',
              cards: ['large#1', 'medium#2', 'medium#3', 'small#4', 'small#5'],
            },
            { title: 'selected', cards: ['medium#6', 'small#7', 'small#8'] },
            { title: 'reserve' },
          ),
        ],
      },
    ],
    cover: 'choice',
    steps: [
      { do: 'talk', in: 'frame', minutes: 10 },
      { do: 'talk', in: 'frame', minutes: 5 },
      { do: 'talk', in: 'choice', minutes: 35 },
      { do: 'talk', in: 'choice', minutes: 10 },
    ],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
