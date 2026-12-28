import { cardView } from '../kinds/card.ts';
import { kanbanView } from '../kinds/kanban.ts';
import { hiddenSheetView } from '../kinds/hidden-sheet.ts';
import type { KindView } from '../kinds/kind-view.ts';
import { lanesView } from '../kinds/lanes.ts';
import { linkCardView } from '../kinds/link-card.ts';
import { mindmapNodeView } from '../kinds/mindmap-node.ts';
import { padView } from '../kinds/pad.ts';
import { personFigureView } from '../kinds/person-figure.ts';
import { stackView } from '../kinds/stack.ts';
import { tableView } from '../kinds/table.ts';
import type { LaterKind } from './index.ts';

export const laterViews: { readonly [K in LaterKind]: KindView<K> } = {
  card: cardView,
  hidden_sheet: hiddenSheetView,
  kanban: kanbanView,
  lanes: lanesView,
  link_card: linkCardView,
  mindmap_node: mindmapNodeView,
  pad: padView,
  person_figure: personFigureView,
  stack: stackView,
  table: tableView,
};
