import { areas, space } from '../blocks/areas.ts';
import { beside } from '../blocks/block.ts';
import { mindmap } from '../blocks/diagrams.ts';
import { sheets } from '../blocks/sheets.ts';
import { table } from '../blocks/tables.ts';
import type { TemplatePlan } from '../plan.ts';

export const ideas = {
  brainstorming: {
    group: 'ideas',
    minutes: { from: 20, to: 45 },
    people: { from: 3, to: 15 },
    frames: [
      { name: 'collect', blocks: [space(6, 4, 'straw')] },
      {
        name: 'sort',
        blocks: [
          areas({
            grid: ['group#1 group#2', 'group#3 group#4'],
            fills: { 'group#1': 'mint', 'group#2': 'sky', 'group#3': 'lilac', 'group#4': 'sand' },
          }),
        ],
      },
      {
        name: 'choose',
        blocks: [
          areas({
            grid: ['favourite#1', 'favourite#2', 'favourite#3'],
            fills: { 'favourite#1': 'mint', 'favourite#2': 'mint', 'favourite#3': 'mint' },
            notes: [4, 1],
          }),
        ],
      },
    ],
    cover: 'sort',
    steps: [
      { do: 'write_anonymously', in: 'collect', minutes: 8 },
      { do: 'talk', in: 'sort', minutes: 10 },
      { do: 'vote', in: 'sort', minutes: 4 },
      { do: 'talk', in: 'choose', minutes: 10 },
    ],
  },
  impact_effort: {
    group: 'ideas',
    minutes: { from: 20, to: 40 },
    people: { from: 2, to: 10 },
    frames: [
      {
        name: 'matrix',
        blocks: [
          beside(
            space(2, 4, 'straw'),
            areas({
              grid: ['now plan', 'aside drop'],
              fills: { now: 'mint', plan: 'sky', aside: 'white', drop: 'mist' },
              notes: [3, 2],
              axes: { x: 'effort', y: 'impact' },
            }),
          ),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'matrix', minutes: 6 },
      { do: 'talk', in: 'matrix', minutes: 12 },
      { do: 'vote', in: 'matrix', minutes: 3 },
    ],
  },
  mindmap: {
    group: 'ideas',
    minutes: { from: 10, to: 30 },
    people: { from: 1, to: 8 },
    frames: [
      {
        name: 'map',
        blocks: [
          mindmap(
            'topic',
            [
              ['branch#4', 'thought', 'thought'],
              ['branch#5', 'thought', 'thought'],
            ],
            [
              ['branch#1', 'thought', 'thought'],
              ['branch#2', 'thought', 'thought'],
              ['branch#3', 'thought', 'thought'],
            ],
          ),
        ],
      },
    ],
    steps: [],
  },
  brainwriting: {
    group: 'ideas',
    minutes: { from: 30, to: 40 },
    people: { from: 4, to: 6 },
    frames: [
      {
        name: 'sheet',
        blocks: [
          table({
            columns: ['person', 'idea#1', 'idea#2', 'idea#3'],
            rows: ['row#1', 'row#2', 'row#3', 'row#4', 'row#5', 'row#6'],
            widths: [220, 460, 460, 460],
            rowHeight: 200,
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'sheet', minutes: 5 },
      { do: 'talk', in: 'sheet', minutes: 5 },
      { do: 'talk', in: 'sheet', minutes: 5 },
      { do: 'talk', in: 'sheet', minutes: 5 },
      { do: 'talk', in: 'sheet', minutes: 5 },
      { do: 'talk', in: 'sheet', minutes: 5 },
      { do: 'talk', in: 'sheet', minutes: 8 },
    ],
  },
  decision_matrix: {
    group: 'ideas',
    minutes: { from: 30, to: 60 },
    people: { from: 1, to: 8 },
    frames: [
      {
        name: 'compare',
        blocks: [
          table({
            columns: ['criterion', 'weight', 'option#1', 'option#2', 'option#3', 'option#4'],
            rows: ['item#1', 'item#2', 'item#3', 'item#4', 'item#5', 'sum'],
            widths: [420, 180, 260, 260, 260, 260],
          }),
          areas({
            grid: ['choice reasons'],
            fills: { choice: 'mint', reasons: 'white' },
            notes: [3, 1],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'compare', minutes: 10 },
      { do: 'talk', in: 'compare', minutes: 5 },
      { do: 'talk', in: 'compare', minutes: 15 },
      { do: 'talk', in: 'compare', minutes: 10 },
    ],
  },
  eight_sketches: {
    group: 'ideas',
    minutes: { from: 20, to: 30 },
    people: { from: 2, to: 6 },
    frames: [
      {
        name: 'draw',
        blocks: [sheets(2, 'sheet#1', 'sheet#2', 'sheet#3', 'sheet#4', 'sheet#5', 'sheet#6')],
      },
      {
        name: 'choose',
        blocks: [
          areas({
            grid: ['favourites', 'next'],
            fills: { favourites: 'mint', next: 'sky' },
            notes: [4, 3],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'draw', minutes: 2 },
      { do: 'talk', in: 'draw', minutes: 8 },
      { do: 'show', in: 'draw', minutes: 8 },
      { do: 'write', in: 'choose', minutes: 3 },
      { do: 'vote', in: 'choose', minutes: 2 },
      { do: 'talk', in: 'choose', minutes: 5 },
    ],
  },
  decision_record: {
    group: 'ideas',
    minutes: { from: 10, to: 20 },
    people: { from: 1, to: 6 },
    frames: [
      {
        name: 'record',
        blocks: [
          areas({
            grid: ['question options', 'decision reasons'],
            fills: { question: 'sky', options: 'white', decision: 'mint', reasons: 'sand' },
            notes: [3, 1],
          }),
          table({
            columns: ['decided_by', 'decided_on', 'check_on'],
            emptyRows: 1,
            widths: [600, 300, 300],
          }),
        ],
      },
      {
        name: 'earlier',
        blocks: [
          table({
            columns: ['day', 'what', 'why', 'still_valid'],
            emptyRows: 8,
            widths: [180, 440, 440, 200],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'record', minutes: 5 },
      { do: 'talk', in: 'record', minutes: 8 },
      { do: 'talk', in: 'earlier', minutes: 2 },
    ],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
