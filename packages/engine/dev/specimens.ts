import {
  cellField,
  columnTitleField,
  columnsOf,
  connectorRoutes,
  emptyTextField,
  encodeStroke,
  frameEdges,
  keysOf,
  kinds,
  orderRun,
  paperColors,
  rowsOf,
  shapeVariants,
  strokeStyles,
  tableOf,
  type BoardObject,
  type Id,
  type ObjectKind,
  type Point,
} from '@zukumi/model';
import type { Figure } from '../src/index.ts';
import { richText } from './local-document.ts';
import { sampleObject, testId } from './sample.ts';
import { range } from '../src/range.ts';

type Props = Readonly<Record<string, unknown>>;
/** Creates an object below the ones before. The place counts from the corner of the specimen. */
type Add = (kind: ObjectKind, props: Props, text?: string, more?: Props) => Id;

interface Specimen {
  readonly height: number;
  draw: (add: Add, at: (x: number, y: number) => Point) => void;
}

const ACCOUNTS = [testId(0x9001), testId(0x9002)] as const;
const [HERE, AWAY] = ACCOUNTS;
/** The names that appear on the board. */
export const specimenNames: ReadonlyMap<Id, string> = new Map([
  [HERE, 'Person A'],
  [AWAY, 'Person B'],
]);
export const specimenFigures: ReadonlyMap<Id, Figure> = new Map([
  [HERE, { label: 'Person A', initials: 'PA', picture: null, color: 'plum', isHere: true }],
  [AWAY, { label: 'Person B', initials: 'PB', picture: null, color: 'ochre', isHere: false }],
]);

const long = 'Reparaturcafé mit dem Fahrradladen planen und alle Nachbarn einladen. '.repeat(8);
const pick = <T>(items: readonly T[], index: number): T => {
  const item = items[index % items.length];
  if (item === undefined) throw new Error('Nothing to pick from.');
  return item;
};

function wave(): string {
  const points = range(120).map((index) => {
    const way = index / 119;
    const pressure = 0.2 + 0.8 * way;
    return { x: way * 260, y: 40 + 36 * Math.sin(way * 14), pressure };
  });
  return encodeStroke(points, { x: 0, y: 4 });
}

/**
 * Every kind with what makes it look different. The type asks for all of them, so a new kind cannot
 * be left out of the comparison of pictures.
 */
const specimens: Readonly<Record<ObjectKind, Specimen>> = {
  pad: {
    height: 250,
    draw(add, at) {
      add('pad', { ...at(0, 0), color: 'mint' });
      add('pad', { ...at(240, 0), color: 'sky', format: 'wide' });
    },
  },
  note: {
    height: 230,
    draw(add, at) {
      paperColors.slice(0, 2).forEach((color, index) => {
        add('note', { ...at(index * 215, 0), color, author: HERE }, 'Kasse schließen');
      });
      add(
        'note',
        { ...at(430, 0), format: 'wide', color: 'sky', assignee: AWAY, author: HERE },
        'Breit',
      );
      add('note', { ...at(785, 0), color: 'mint', assignee: HERE }, long);
      add(
        'note',
        {
          ...at(1010, 20),
          color: 'lilac',
          scale: 0.7,
          rotation: 12,
          [`labels/${testId(1)}`]: 'Garten',
        },
        'Gedreht',
      );
    },
  },
  shape: {
    height: 330,
    draw(add, at) {
      shapeVariants.forEach((variant, index) => {
        const place = at((index % 8) * 152, Math.floor(index / 8) * 160);
        const look = { fill: pick(paperColors, index), strokeStyle: pick(strokeStyles, index) };
        const props = {
          ...place,
          variant,
          width: 130,
          height: 110,
          ...look,
          strokeWidth: 1 + (index % 4),
        };
        add('shape', { ...props, rotation: index === 15 ? 30 : 0 }, index % 2 === 0 ? 'Lager' : '');
      });
    },
  },
  text: {
    height: 150,
    draw(add, at) {
      [16, 24, 40].forEach((fontSize, index) => {
        const props = { ...at(index * 330, 0), width: 300, sizing: 'fixed', fontSize };
        add('text', props, 'Zażółć gęślą jaźń 🖨️ → fertig');
      });
      add(
        'text',
        { ...at(1010, 0), width: 180, sizing: 'fixed', color: 'brick', rotation: 15 },
        'Gedreht',
      );
    },
  },
  connector: {
    height: 330,
    draw(add, at) {
      connectorRoutes.forEach((route, index) => {
        const free = (x: number, y: number) => ({ object: null, anchor: null, ...at(x, y) });
        const [start, end] = [free(index * 380, 10), free(index * 380 + 300, 100)];
        const look = {
          strokeStyle: pick(strokeStyles, index),
          startTip: 'dot',
          strokeWidth: 2 + index,
        };
        add('connector', { route, start, end, ...look }, 'Weg');
      });
      strokeStyles.forEach((strokeStyle, index) => {
        connectorRoutes.forEach((route, down) => {
          const free = (x: number, y: number) => ({ object: null, anchor: null, ...at(x, y) });
          const start = free(index * 200, 140 + down * 60);
          const end = free(index * 200 + 160, 180 + down * 60);
          add('connector', { route, start, end, strokeStyle, strokeWidth: 2 ** down });
        });
      });
    },
  },
  frame: {
    height: 370,
    draw(add, at) {
      add('frame', { ...at(0, 30), width: 380, height: 140, fill: 'none' }, 'Ideen');
      add('frame', { ...at(420, 30), width: 380, height: 140, fill: 'mint' }, long);
      frameEdges.forEach((edge, index) => {
        const edges = { edgeTop: edge, edgeRight: edge, edgeBottom: edge, edgeLeft: edge };
        const look = { fill: index % 2 === 0 ? 'mint' : 'none', corners: 'round' };
        const place = { ...at(index * 135, 210), width: 120, height: 60 };
        add('frame', { ...place, ...look, ...edges });
        const half = { edgeTop: edge, edgeRight: edge, corners: 'square' };
        add('frame', { ...place, ...at(index * 135, 290), ...half });
      });
    },
  },
  stroke: {
    height: 110,
    draw(add, at) {
      add(
        'text',
        { ...at(300, 24), width: 300, sizing: 'fixed', fontSize: 24 },
        'Unter dem Marker',
      );
      add('stroke', { ...at(0, 0), points: wave() });
      add('stroke', { ...at(290, 0), points: wave(), tool: 'marker', color: 'yellow', width: 24 });
    },
  },
  image: {
    height: 170,
    draw(add, at) {
      const natural = { width: 800, height: 600 };
      add('image', { ...at(0, 0), media: testId(0x9101), natural, width: 200, height: 150 });
      const crop = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
      add('image', {
        ...at(260, 0),
        media: testId(0x9102),
        natural,
        crop,
        width: 200,
        height: 150,
        rotation: 10,
      });
    },
  },
  table: {
    height: 130,
    draw(add, at) {
      let last = 0x9200;
      const newId = (): Id => {
        last += 1;
        return testId(last);
      };
      const props = { ...at(0, 0), ...tableOf(2, 3, newId) };
      const { schema, defaults } = kinds.table;
      const table = schema.parse({ ...defaults(), order: 'V00000', ...props });
      const cells = rowsOf(table).flatMap((row, down) =>
        columnsOf(table).map(
          (column, right) =>
            [cellField(row.id, column.id), `Zelle ${String(down)}${String(right)}`] as const,
        ),
      );
      add('table', props, '', Object.fromEntries(cells));
    },
  },
  card: {
    height: 150,
    draw(add, at) {
      const labels = { [`labels/${testId(1)}`]: 'Garten', [`labels/${testId(2)}`]: 'Fest' };
      add(
        'card',
        { ...at(0, 0), color: 'sky', due: '2026-12-24', assignee: HERE, ...labels },
        'Zelt leihen',
      );
      add('card', { ...at(300, 0), done: true }, 'Einkaufen', { description: 'Brot und Saft' });
    },
  },
  kanban: {
    height: 260,
    draw(add, at) {
      const ids = [testId(0x9301), testId(0x9302)];
      const ranks = orderRun(null, null, 2);
      const columns = ids.map(
        (id, index) => [`columns/${id}`, { rank: ranks[index], width: 264 }] as const,
      );
      const titles = ids.map(
        (id, index) => [columnTitleField(id), `Spalte ${String(index + 1)}`] as const,
      );
      const place = { ...at(0, 0), height: 240 };
      const parent = add(
        'kanban',
        { ...place, ...Object.fromEntries(columns) },
        'Fest',
        Object.fromEntries(titles),
      );
      add('card', { parent, slot: { column: ids[0], rank: ranks[0] } }, 'Zelt leihen');
    },
  },
  mindmap_node: {
    height: 140,
    draw(add, at) {
      const [first, second] = orderRun(null, null, 2);
      const root = add('mindmap_node', { ...at(300, 40) }, 'Fest');
      const food = add('mindmap_node', { branch: root, rank: first, color: 'green' }, 'Essen');
      add('mindmap_node', { branch: food, rank: first, color: 'green' }, 'Brot');
      const music = add(
        'mindmap_node',
        { branch: root, rank: second, side: 'left', collapsed: true },
        'Musik',
      );
      add('mindmap_node', { branch: music, rank: first }, 'Chor');
    },
  },
  sticker: {
    height: 110,
    draw(add, at) {
      add('sticker', { ...at(0, 0) });
      add('sticker', { ...at(130, 10), size: 64, rotation: 30 });
    },
  },
  link_card: {
    height: 110,
    draw(add, at) {
      add('link_card', {
        ...at(0, 0),
        url: 'https://www.example.com/a',
        title: long.slice(0, 150),
      });
    },
  },
  lanes: {
    height: 330,
    draw(add, at) {
      const ids = [testId(0x9401), testId(0x9402)];
      const ranks = orderRun(null, null, 2);
      const lanes = ids.map(
        (id, index) => [`lanes/${id}`, { rank: ranks[index], size: 130 }] as const,
      );
      const titles = ids.map((id, index) => [`title/${id}`, `Bahn ${String(index + 1)}`] as const);
      const place = { ...at(0, 40), length: 560 };
      add(
        'lanes',
        { ...place, ...Object.fromEntries(lanes) },
        'Ablauf',
        Object.fromEntries(titles),
      );
    },
  },
  stack: {
    height: 270,
    draw(add, at) {
      const ranks = orderRun(null, null, 3);
      (['closed', 'open'] as const).forEach((fan, place) => {
        const parent = add('stack', { ...at(12 + place * 260, 40), fan });
        ranks.forEach((rank, index) => {
          add(
            'note',
            { parent, rank, color: pick(paperColors, index) },
            `Notiz ${String(index + 1)}`,
          );
        });
      });
      add('stack', { ...at(760, 40), color: 'mint' });
    },
  },
  person_figure: {
    height: 140,
    draw(add, at) {
      [HERE, AWAY, testId(0x9003)].forEach((person, index) => {
        add('person_figure', { ...at(40 + index * 180, 0), person });
      });
    },
  },
  hidden_sheet: {
    height: 160,
    draw(add, at) {
      add('hidden_sheet', { ...at(0, 0), scale: 0.7, color: 'salmon' });
    },
  },
};

export const specimenKinds = keysOf(specimens);
const MARGIN = 20;

export interface SpecimenBoard {
  readonly objects: readonly BoardObject[];
  /** From the top of the board to the last specimen. */
  readonly height: number;
}

/** All kinds below each other, always at the same place. */
export function specimenBoard(): SpecimenBoard {
  const objects: BoardObject[] = [];
  const orders = orderRun(null, null, 200);
  let top = MARGIN;
  for (const kind of specimenKinds) {
    const specimen = specimens[kind];
    const y = top;
    specimen.draw(
      (name, props, text = '', more = {}) => {
        const order = orders[objects.length] ?? '';
        // Wrong values would only show as an empty picture.
        kinds[name].schema.parse({ ...kinds[name].defaults(), x: 0, y: 0, order, ...props });
        const object = sampleObject(
          objects.length + 1,
          name,
          { x: 0, y: 0, order, ...props },
          text,
        );
        const fields = Object.entries(more).map(
          ([field, content]) =>
            [field, { ...emptyTextField(object.id), content: richText(String(content)) }] as const,
        );
        const texts = { ...object.texts, ...Object.fromEntries(fields) };
        objects.push({ ...object, texts });
        return object.id;
      },
      (right, down) => ({ x: MARGIN + right, y: y + down }),
    );
    top += specimen.height + MARGIN;
  }
  return { objects, height: top };
}
