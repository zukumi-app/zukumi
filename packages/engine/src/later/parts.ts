export { gridParts } from '../board/arranging.ts';
export {
  createdInHolder,
  landingsOf,
  withPlacesInHolders,
  withPlacesOutside,
} from '../board/dropping.ts';
export { gridPlan } from '../board/grid-plan.ts';
export { GridChoice } from '../board/grid-choice.ts';
export { gridSession } from '../board/grid-session.ts';
export { GuideLabels } from '../board/guide-labels.ts';
export { Hits, viewOfHit } from '../board/hits.ts';
export * as lineGrips from '../board/line-grips.ts';
export * as lineMarks from '../board/line-marks.ts';
export { bowedPart } from '../connectors/crossings.ts';
export { bent, elbowPoints, middleOf, nearObstacles } from '../connectors/route-elbow.ts';
export { elbowThrough, middlesBetween } from '../connectors/route-through.ts';
export { rearrange } from '../tools/rearrange.ts';
export { compareSlots, kanbanLayoutOf, placesOfCards } from '../kinds/kanban.ts';
export { doubleSides } from '../kinds/double-sides.ts';
export { doubleLines } from '../kinds/ornate-lines.ts';
export { toothedLine } from '../kinds/toothed-line.ts';
export { slotItems } from '../kinds/person-circle.ts';
export { areaOfCircles, circlesOnShape } from '../kinds/shape-assignee.ts';
export { wayToBranch } from '../kinds/mindmap-node.ts';
export { placesInStack, stackSize } from '../kinds/stack.ts';
export { gridOf } from '../kinds/table.ts';
export { LineCrossings } from '../scene/line-crossings.ts';
export { pageOf } from '../scene/text-page.ts';
export { placesOnPage, writtenAt } from '../scene/page-places.ts';
export { tellParts } from '../board/told-parts.ts';
export { rangeRects } from '../text/range-rects.ts';
export { topicBeside } from '../mindmap/neighbour.ts';
export { arrangeTree } from '../mindmap/tree.ts';

export { laterViews } from './views.ts';
