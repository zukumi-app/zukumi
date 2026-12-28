import type { PaperColor } from '@zukumi/model';
import type { Template, TemplateKey } from '@zukumi/model/service';
import type { Layout, Place } from './layout.ts';

interface TemplateDefinition extends Pick<Template, 'minutes' | 'people'> {
  build: (layout: Layout) => void;
}
/** New notes are of the colour that is missing here, and have to stand out on every area. */
type AreaColor = Exclude<PaperColor, 'straw'>;
type Panel = readonly [title: string, fill: AreaColor];

const margin = 40;
const gap = 20;
/** Where the contents of a frame begin below its instruction. */
const contentTop = 140;
const betweenFrames = 100;

function inside({ x, y, width }: Place): Omit<Place, 'height'> {
  return { x: x + margin, y: y + margin, width: width - 2 * margin };
}

function rightOf({ x, y, width }: Place, size: Pick<Place, 'width' | 'height'>): Place {
  return { x: x + width + betweenFrames, y, ...size };
}

/** A frame with its instruction, filled with coloured areas next to each other. */
function panels(layout: Layout, title: string, place: Place, areas: readonly Panel[]): string {
  const frame = layout.frame(title, place);
  layout.instruction(`${title}_hint`, inside(place), frame);
  const width = (place.width - 2 * margin - (areas.length - 1) * gap) / areas.length;
  const height = place.height - contentTop - margin;
  areas.forEach(([area, fill], index) => {
    const x = place.x + margin + index * (width + gap);
    layout.panel(area, { x, y: place.y + contentTop, width, height }, fill, frame);
  });
  return frame;
}

const wide = { width: 1_560, height: 920 };
const start: Place = { x: 0, y: 0, ...wide };

/** How each template is laid out. What it says is in the content, one file per language. */
export const catalogue: Readonly<Record<TemplateKey, TemplateDefinition>> = {
  retrospective: {
    minutes: { from: 45, to: 60 },
    people: { from: 3, to: 12 },
    build: (layout) => {
      const lookBack = panels(layout, 'look_back', start, [
        ['went_well', 'mint'],
        ['was_hard', 'salmon'],
        ['try_next', 'sky'],
      ]);
      const place = rightOf(start, { width: 1_000, height: 920 });
      const agree = layout.frame('agree', place);
      layout.instruction('agree_hint', inside(place), agree);
      const empty = [null, null, null];
      layout.table(
        { x: place.x + margin, y: contentTop },
        { width: 306, height: 88 },
        [['what', 'who', 'until_when'], empty, empty, empty, empty, empty],
        agree,
      );
      layout.openStep('brief_arrive', lookBack, 5);
      layout.hiddenStep('brief_write', lookBack, 8);
      layout.openStep('brief_sort', lookBack, 10);
      layout.voteStep('question', lookBack, 4);
      layout.openStep('brief_agree', agree, 15);
    },
  },
  ideas: {
    minutes: { from: 30, to: 45 },
    people: { from: 3, to: 20 },
    build: (layout) => {
      const first = { x: 0, y: 0, width: 900, height: 920 };
      const ask = layout.frame('ask', first);
      layout.instruction('ask_hint', inside(first), ask);
      const box = { x: 140, y: 260, width: 620, height: 340 };
      layout.shape('question_example', box, { variant: 'rounded_rectangle', fill: 'sky' }, ask);
      const second = rightOf(first, wide);
      const collect = layout.frame('collect', second);
      layout.instruction('collect_hint', inside(second), collect);
      const choose = panels(layout, 'choose', rightOf(second, wide), [
        ['do_now', 'mint'],
        ['try_out', 'sky'],
        ['keep_for_later', 'mist'],
      ]);
      layout.openStep('brief_ask', ask, 5);
      layout.hiddenStep('brief_write', collect, 8, 'anonymous');
      layout.openStep('brief_group', collect, 10);
      layout.voteStep('question', collect, 4);
      layout.openStep('brief_choose', choose, 10);
    },
  },
  decision: {
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 10 },
    build: (layout) => {
      const height = 1_000;
      const first = { x: 0, y: 0, width: 1_060, height };
      const situation = panels(layout, 'situation', first, [
        ['why_now', 'salmon'],
        ['what_matters', 'sky'],
      ]);
      const second = rightOf(first, { width: 1_280, height });
      const options = layout.frame('options', second);
      layout.instruction('options_hint', inside(second), options);
      const rows = ['option_a', 'option_b', 'option_c'];
      layout.table(
        { x: second.x + margin, y: contentTop },
        { width: 300, height: 130 },
        [
          ['option', 'advantages', 'risks', 'effort'],
          ...rows.map((option) => [option, null, null, null]),
        ],
        options,
      );
      rows.forEach((option, index) => {
        const x = second.x + margin + index * (200 + gap);
        layout.note(option, { x, y: 740 }, 'mint', options);
      });
      const result = panels(layout, 'result', rightOf(second, { width: 1_560, height }), [
        ['decided', 'mint'],
        ['because', 'white'],
        ['check_again', 'sand'],
      ]);
      layout.openStep('brief_situation', situation, 10);
      layout.openStep('brief_options', options, 20);
      layout.voteStep('question', options, 3);
      layout.openStep('brief_result', result, 10);
    },
  },
  introductions: {
    minutes: { from: 15, to: 30 },
    people: { from: 3, to: 20 },
    build: (layout) => {
      const people = panels(layout, 'about_us', start, [
        ['my_work', 'lilac'],
        ['i_help_with', 'mint'],
        ['ask_me_about', 'sky'],
      ]);
      const together = panels(layout, 'together', rightOf(start, { width: 1_060, height: 920 }), [
        ['we_want', 'mint'],
        ['we_avoid', 'salmon'],
      ]);
      layout.openStep('brief_write', people, 5);
      layout.showStep('brief_tell', people, 15);
      layout.openStep('brief_together', together, 5);
    },
  },
  journey: {
    minutes: { from: 60, to: 90 },
    people: { from: 2, to: 8 },
    build: (layout) => {
      const first = { x: 0, y: 0, width: 1_060, height: 920 };
      const customer = panels(layout, 'customer', first, [
        ['who', 'sky'],
        ['goal', 'mint'],
      ]);
      const second = rightOf(first, { width: 1_880, height: 920 });
      const journey = layout.frame('journey', second);
      layout.instruction('journey_hint', inside(second), journey);
      const rows = ['does', 'thinks', 'feels', 'we_improve'];
      layout.table(
        { x: second.x + margin, y: contentTop },
        { width: 300, height: 140 },
        [
          ['phase', 'becomes_aware', 'decides', 'uses', 'needs_help', 'comes_back'],
          ...rows.map((row) => [row, null, null, null, null, null]),
        ],
        journey,
      );
      layout.openStep('brief_customer', customer, 15);
      layout.openStep('brief_journey', journey, 35);
      layout.openStep('brief_improve', journey, 20);
    },
  },
  process: {
    minutes: { from: 45, to: 60 },
    people: { from: 2, to: 8 },
    build: (layout) => {
      const first = { x: 0, y: 0, width: 1_700, height: 920 };
      const flow = layout.frame('flow', first);
      layout.instruction('flow_hint', inside(first), flow);
      const size = 240;
      const titles = ['requesting', 'working', 'approving'];
      const lanes = layout.lanes({ ...inside(first), y: contentTop }, size, titles, flow);
      const middle = (lane: number, height: number): number =>
        contentTop + lane * size + (size - height) / 2;
      const box = (x: number, lane: number, height = 120): Place => ({
        x,
        y: middle(lane, height),
        width: 200,
        height,
      });
      const steps = [
        layout.shape('request', box(220, 0), { variant: 'ellipse', fill: 'mint' }, lanes),
        layout.shape('check', box(500, 1), { fill: 'white' }, lanes),
        layout.shape('approved', box(780, 2, 160), { variant: 'diamond', fill: 'straw' }, lanes),
        layout.shape('carry_out', box(1_060, 1), { fill: 'white' }, lanes),
        layout.shape('done', box(1_340, 0), { variant: 'ellipse', fill: 'mint' }, lanes),
      ];
      steps.slice(1).forEach((step, index) => {
        layout.connector(steps[index] ?? step, step, flow);
      });
      const points = panels(layout, 'open_points', rightOf(first, { width: 1_060, height: 920 }), [
        ['unclear', 'salmon'],
        ['faster', 'sky'],
      ]);
      layout.openStep('brief_flow', flow, 25);
      layout.openStep('brief_roles', flow, 15);
      layout.openStep('brief_points', points, 10);
    },
  },
  quarter: {
    minutes: { from: 60, to: 90 },
    people: { from: 3, to: 12 },
    build: (layout) => {
      const first = { x: 0, y: 0, width: 1_060, height: 920 };
      const goals = panels(layout, 'goals', first, [
        ['we_achieve', 'mint'],
        ['we_leave_out', 'mist'],
      ]);
      const second = rightOf(first, { width: 1_300, height: 920 });
      const months = layout.frame('months', second);
      layout.instruction('months_hint', inside(second), months);
      layout.kanban(
        { x: second.x + margin, y: contentTop, height: 740 },
        289,
        [
          { title: 'first_month', cards: ['card_goal', 'card_open'] },
          { title: 'second_month', cards: [] },
          { title: 'third_month', cards: [] },
          { title: 'later', cards: [] },
        ],
        months,
      );
      const risks = panels(layout, 'risks', rightOf(second, { width: 1_060, height: 920 }), [
        ['could_fail', 'salmon'],
        ['we_need', 'sky'],
      ]);
      layout.openStep('brief_goals', goals, 20);
      layout.openStep('brief_months', months, 30);
      layout.openStep('brief_risks', risks, 15);
    },
  },
};
