import type { Id } from '@zukumi/model';
import type { Templates } from '../toolbar/templates';
import { kanbanTemplate } from './kanban/kanban-operations';
import { lanesTemplate } from './lanes/lane-operations';
import type { NewContent } from './plain-content';
import { tableTemplate } from './table/table-operations';

export type ContentKind = 'card' | 'kanban' | 'lanes' | 'mindmap_node' | 'pad' | 'table';

const startSize = { rows: 3, columns: 3 };
const startLanes = 3;
/** For the first topic and one more beside it. */
const mindmapRoom = { width: 360, height: 120 };

export function newContent(
  kind: ContentKind,
  templates: Templates,
  columnTitles: readonly string[],
  newId: () => Id,
): NewContent {
  switch (kind) {
    case 'card':
      return { template: templates.card, texts: {}, writeIn: 'text' };
    case 'mindmap_node':
      return { template: templates.mindmap_node, texts: {}, writeIn: 'text', room: mindmapRoom };
    case 'pad':
      return { template: templates.pad, texts: {}, writeIn: null };
    case 'table': {
      const template = tableTemplate(startSize, templates.table.props, newId);
      const [row, column] = ['rows/', 'columns/'].map((start) =>
        Object.keys(template.props)
          .find((name) => name.startsWith(start))
          ?.slice(start.length),
      );
      return { template, texts: {}, writeIn: `cell/${row ?? ''}/${column ?? ''}` };
    }
    case 'lanes': {
      const ids = Array.from({ length: startLanes }, newId);
      return { template: lanesTemplate(ids), texts: {}, writeIn: `title/${ids[0] ?? ''}` };
    }
    case 'kanban': {
      const columns = columnTitles.map((title) => [newId(), title] as const);
      return {
        template: kanbanTemplate(columns.map(([id]) => id)),
        texts: Object.fromEntries(columns.map(([id, title]) => [`title/${id}`, title])),
        writeIn: 'text',
      };
    }
  }
}
