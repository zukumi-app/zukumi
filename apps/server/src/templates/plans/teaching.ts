import { areas, space } from '../blocks/areas.ts';
import { beside } from '../blocks/block.ts';
import { circles } from '../blocks/circles.ts';
import { diagram } from '../blocks/diagrams.ts';
import type { TemplatePlan } from '../plan.ts';

export const teaching = {
  prior_knowledge: {
    group: 'teaching',
    minutes: { from: 20, to: 30 },
    people: { from: 1, to: 30 },
    frames: [
      {
        name: 'learn',
        blocks: [
          areas({
            grid: ['known wondered learned'],
            fills: { known: 'sand', wondered: 'sky', learned: 'mint' },
            notes: [4, 5],
          }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'learn', minutes: 6 },
      { do: 'talk', in: 'learn', minutes: 6 },
      { do: 'write', in: 'learn', minutes: 6 },
      { do: 'talk', in: 'learn', minutes: 6 },
    ],
  },
  concept_map: {
    group: 'teaching',
    minutes: { from: 10, to: 15 },
    people: { from: 1, to: 6 },
    frames: [
      {
        name: 'net',
        blocks: [
          diagram({
            boxes: [
              ['topic', 1.5, 0, 'main'],
              ['term#1', 0, 1.4],
              ['term#2', 1.5, 1.4],
              ['term#3', 3, 1.4],
              ['term#4', 0, 2.8],
              ['term#5', 1.5, 2.8],
              ['term#6', 3, 2.8],
            ],
            links: [
              [0, 1, 'consists_of'],
              [0, 2, 'needs'],
              [0, 3, 'leads_to'],
              [1, 4, 'for_example'],
              [2, 5, 'for_example'],
              [3, 6, 'causes'],
            ],
          }),
        ],
      },
    ],
    steps: [],
  },
  compare: {
    group: 'teaching',
    minutes: { from: 10, to: 20 },
    people: { from: 1, to: 30 },
    frames: [
      {
        name: 'circles',
        blocks: [
          beside(
            space(2, 4, 'straw'),
            circles({ left: 'thing#1', both: 'both', right: 'thing#2', fills: ['sky', 'mint'] }),
          ),
        ],
      },
      {
        name: 'result',
        blocks: [
          areas({
            grid: ['alike', 'different'],
            fills: { alike: 'mint', different: 'sand' },
            notes: [3, 1],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'circles', minutes: 2 },
      { do: 'write', in: 'circles', minutes: 6 },
      { do: 'talk', in: 'circles', minutes: 6 },
      { do: 'talk', in: 'result', minutes: 4 },
    ],
  },
  exit_question: {
    group: 'teaching',
    minutes: { from: 5, to: 10 },
    people: { from: 5, to: 30 },
    frames: [
      {
        name: 'leave',
        blocks: [
          areas({
            grid: ['taken unclear'],
            fills: { taken: 'mint', unclear: 'salmon' },
            notes: [5, 5],
          }),
        ],
      },
      {
        name: 'confidence',
        blocks: [
          areas({
            grid: ['level#1 level#2 level#3 level#4 level#5'],
            fills: {
              ...{ 'level#1': 'mist', 'level#2': 'white', 'level#3': 'sand' },
              ...{ 'level#4': 'sky', 'level#5': 'mint' },
            },
            notes: [2, 5],
          }),
        ],
      },
    ],
    steps: [
      { do: 'write_anonymously', in: 'leave', minutes: 3 },
      { do: 'write_anonymously', in: 'confidence', minutes: 1 },
      { do: 'talk', in: 'leave', minutes: 3 },
    ],
  },
  define_term: {
    group: 'teaching',
    minutes: { from: 10, to: 15 },
    people: { from: 1, to: 6 },
    frames: [
      {
        name: 'term',
        blocks: [
          areas({
            grid: ['own_words word features', 'examples word counterexamples'],
            fills: {
              ...{ own_words: 'sky', word: 'lilac', features: 'sand' },
              ...{ examples: 'mint', counterexamples: 'salmon' },
            },
            notes: [2, 2],
          }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'term', minutes: 5 },
      { do: 'talk', in: 'term', minutes: 6 },
      { do: 'talk', in: 'term', minutes: 3 },
    ],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
