import type { BrowserFile } from './browser-files.ts';

/**
 * What joins the parts of the board and of the page around it. It only runs together with both, so
 * the tests of the whole application show that it works. Every file is named with a test that runs it.
 * A new one counts like any other until somebody adds it here.
 */
const view = {
  acting: 'board.spec.ts',
  'action-surroundings': 'board-tools.spec.ts',
  actions: 'board-tools.spec.ts',
  areas: 'speaking.spec.ts',
  arranging: 'shapes-arranged.spec.ts',
  'at-selection': 'comments.spec.ts',
  authorship: 'authors.spec.ts',
  'bar-room': 'bar-room.spec.ts',
  base: 'board.spec.ts',
  changing: 'board.spec.ts',
  clicking: 'board.spec.ts',
  commenting: 'comments.spec.ts',
  confirming: 'phase-tools.spec.ts',
  connecting: 'shapes-connected.spec.ts',
  contents: 'inserting.spec.ts',
  core: 'board.spec.ts',
  events: 'board.spec.ts',
  'export-ending': 'export.spec.ts',
  exporting: 'export.spec.ts',
  figures: 'phase-tools.spec.ts',
  'follow-settings': 'board-settings.spec.ts',
  'frame-goals': 'frames.spec.ts',
  frames: 'frames.spec.ts',
  handle: 'board.spec.ts',
  keys: 'held-keys.spec.ts',
  lifecycle: 'board.spec.ts',
  listing: 'outline.spec.ts',
  measures: 'board-tools.spec.ts',
  'menu-endings': 'board-menu.spec.ts',
  movable: 'board.spec.ts',
  moving: 'frames.spec.ts',
  notices: 'phase-tools.spec.ts',
  objects: 'links.spec.ts',
  opening: 'opening.spec.ts',
  outline: 'outline.spec.ts',
  pads: 'pad.spec.ts',
  parts: 'board.spec.ts',
  people: 'people.spec.ts',
  person: 'shapes.spec.ts',
  places: 'comments.spec.ts',
  removing: 'deleting.spec.ts',
  returning: 'unsaved.spec.ts',
  searching: 'board-search.spec.ts',
  'selection-bar': 'board-tools.spec.ts',
  slide: 'presentation.spec.ts',
  sorting: 'rounds-reveal.spec.ts',
  surroundings: 'board.spec.ts',
  'toolbar-habits': 'layout-docking.spec.ts',
  tools: 'tools.spec.ts',
  unsaved: 'unsaved.spec.ts',
  writing: 'writing.spec.ts',
} as const;

const page = {
  agenda: 'agenda.spec.ts',
  base: 'board.spec.ts',
  core: 'board.spec.ts',
  loading: 'board-settings.spec.ts',
  menu: 'board-menu.spec.ts',
  panels: 'narrow.spec.ts',
  parts: 'board.spec.ts',
  receiving: 'people.spec.ts',
  reported: 'reports.spec.ts',
  start: 'board.spec.ts',
  surroundings: 'board-access.spec.ts',
  talk: 'comments.spec.ts',
  workshop: 'workshop.spec.ts',
} as const;

const wiringIn = (folder: string, files: Readonly<Record<string, string>>): BrowserFile[] =>
  Object.entries(files).map(([name, spec]) => ({
    suite: 'app',
    path: `apps/web/app/board/${folder}/${name}.ts`,
    needs: 'the whole page with its board',
    specs: [spec],
  }));

export const pageWiring: readonly BrowserFile[] = [
  ...wiringIn('view', view),
  ...wiringIn('page', page),
];
