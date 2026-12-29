import type { Id } from '@zukumi/model';
import { gap, stacked, type Block } from './blocks/block.ts';
import { textSize, type Layout, type Place } from './layout.ts';
import type { FramePlan, StepPlan, TemplatePlan } from './plan.ts';

const margin = 48;
const betweenFrames = 120;
/** For the question and the hint of a frame, one line each. */
const ask = { fontSize: 56, height: 73 };
const hint = { fontSize: textSize, height: 34 };

/** Puts all frames next to each other, equally high and with room for everything in them. */
export function arrange(layout: Layout, { frames, steps }: TemplatePlan): Map<string, Id> {
  const contents = frames.map(({ blocks }) => stacked(...blocks));
  const height = Math.max(
    ...frames.map((frame, index) => headOf(layout, frame) + (contents[index]?.size.height ?? 0)),
  );
  const ids = new Map<string, Id>();
  let x = 0;
  frames.forEach((frame, index) => {
    const content = contents[index];
    if (content === undefined) return;
    const width = content.size.width + 2 * margin;
    ids.set(
      frame.name,
      drawFrame(layout, frame, content, { x, y: 0, width, height: height + margin }),
    );
    x += width + betweenFrames;
  });
  steps.forEach((step, index) => {
    const frame = ids.get(step.in);
    if (frame === undefined) throw new Error(`There is no frame called "${step.in}"`);
    addStep(layout, step, `step_${String(index + 1)}`, frame);
  });
  return ids;
}

/** Where the content of a frame begins. */
function headOf(layout: Layout, { name }: FramePlan): number {
  const explained = layout.has(`${name}_hint`) ? gap / 3 + hint.height : 0;
  return margin + ask.height + explained + gap;
}

function drawFrame(layout: Layout, plan: FramePlan, content: Block, place: Place): Id {
  const { name } = plan;
  const frame = layout.frame(name, place);
  const inner = { x: place.x + margin, width: place.width - 2 * margin };
  layout.words(`${name}_ask`, { ...inner, y: margin }, { ...ask, isBold: true }, frame);
  if (layout.has(`${name}_hint`)) {
    layout.words(`${name}_hint`, { ...inner, y: margin + ask.height + gap / 3 }, hint, frame);
  }
  const y = headOf(layout, plan);
  content.draw({ layout, place: { ...inner, y, height: place.height - margin - y }, frame });
  return frame;
}

function addStep(
  layout: Layout,
  { do: activity, minutes }: StepPlan,
  text: string,
  frame: Id,
): void {
  if (activity === 'talk') layout.openStep(text, frame, minutes);
  else if (activity === 'show') layout.showStep(text, frame, minutes);
  else if (activity === 'vote') layout.voteStep(text, frame, minutes);
  else layout.hiddenStep(text, frame, minutes, activity === 'write' ? 'shown' : 'anonymous');
}
