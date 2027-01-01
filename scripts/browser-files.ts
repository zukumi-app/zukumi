export const suites = {
  app: {
    tests: 'tests/e2e/specs',
    counts: '.',
    build: 'node_modules/.coverage/app',
    origin: 'apps/web/.output/public',
  },
  module: {
    tests: 'tests/e2e/specs',
    counts: 'modules',
    build: 'node_modules/.coverage/modules',
    origin: 'apps/web/dist',
  },
  measure: {
    tests: 'tests/measure',
    counts: 'measure',
    build: 'tests/measure/dist/pages',
    origin: 'tests/measure/dist/pages',
  },
} as const;
export type Suite = keyof typeof suites;

export interface BrowserFile {
  readonly path: string;
  /**
   * `app`: the tests of the whole application. `module`: those that load the file without the app.
   * `measure`: those of the engine on its own pages.
   */
  readonly suite: Suite;
  /** What only a browser has. */
  readonly needs: string;
  /** The browser tests that run this file. */
  readonly specs: readonly string[];
}

// These files work on the page itself or on the storage of the browser. Everything else needs unit
// tests. The files still count in full, only their evidence comes from the tests in Chromium. Nobody
// counts what a worker runs, so for its files a test has the page do the same work.
export const browserFiles: readonly BrowserFile[] = [
  {
    suite: 'app',
    path: 'apps/web/app/writing/text-field.ts',
    needs: 'an editable field with its events and input methods',
    specs: ['writing.spec.ts', 'writing-together.spec.ts', 'composition.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/writing/shared-text-plugin.ts',
    needs: 'the view of the editor',
    specs: ['writing-together.spec.ts'],
  },
  {
    suite: 'module',
    path: 'apps/web/app/connection/browser-queue.ts',
    needs: 'IndexedDB',
    specs: ['browser-queue.spec.ts', 'expiry.spec.ts'],
  },
  {
    suite: 'module',
    path: 'apps/web/app/rounds/browser-hidden-notes.ts',
    needs: 'IndexedDB',
    specs: ['browser-hidden-notes.spec.ts', 'expiry.spec.ts'],
  },
  {
    suite: 'module',
    path: 'apps/web/app/media/browser-pictures.ts',
    needs: 'IndexedDB',
    specs: ['browser-pictures.spec.ts', 'expiry.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/still.ts',
    needs: 'the focus',
    specs: ['lines.spec.ts', 'votes.spec.ts', 'workshop-timer.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/roving-focus.ts',
    needs: 'the focus and which buttons are shown',
    specs: ['speaking.spec.ts', 'narrow.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/keyboard/areas.ts',
    needs: 'the focus and the elements around it',
    specs: ['board.spec.ts', 'speaking.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/board/use-obstacles.ts',
    needs: 'the layout of the page',
    specs: ['orientation.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/plugins/focus-clicked-button.ts',
    needs: 'the focus',
    specs: ['focus.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/writing/start-field.ts',
    needs: 'an editable field with the focus and input methods',
    specs: ['first-characters.spec.ts', 'composition.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/steady-submenus.ts',
    needs: 'the focus and the menus of the page',
    specs: ['board-menu.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/first-item.ts',
    needs: 'the focus in an open menu',
    specs: ['board-menu.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/return-focus.ts',
    needs: 'the focus',
    specs: ['outline.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/focus-first.ts',
    needs: 'the focus',
    specs: ['inserting.spec.ts', 'loading.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/comments/use-height.ts',
    needs: 'the layout of the page',
    specs: ['comments.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/people/figure-room.ts',
    needs: 'the layout of the page',
    specs: ['people-many.spec.ts', 'narrow.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/api/save-file.ts',
    needs: 'a download',
    specs: ['export.spec.ts', 'board-file.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/media/choose-files.ts',
    needs: 'the file dialog',
    specs: ['pictures.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/media/use-file-drop.ts',
    needs: 'files dragged onto the page',
    specs: ['pictures.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/presentation/use-full-screen.ts',
    needs: 'the full screen',
    specs: ['presentation.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/presentation/board-presentation.ts',
    needs: 'the full screen and the focus',
    specs: ['presentation.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/exporting/print-sheets.ts',
    needs: 'the page to print and its pictures',
    specs: ['export.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/exporting/font-files.ts',
    needs: 'the fonts of the page',
    specs: ['export.spec.ts', 'work-aside.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/exporting/picture-address.ts',
    needs: 'a canvas',
    specs: ['pictures.spec.ts', 'work-aside.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/export/canvas-painter.ts',
    needs: 'a canvas',
    specs: ['export-contents.spec.ts', 'work-aside.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/export/pdf/browser-tools.ts',
    needs: 'a canvas and the fonts of the page',
    specs: ['export-contents.spec.ts', 'work-aside.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/export/index.ts',
    needs: 'a canvas',
    specs: ['export.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/export/to-png.ts',
    needs: 'a canvas that becomes a file',
    specs: ['export.spec.ts', 'work-aside.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/board/board.ts',
    needs: 'the canvas with its events and its size',
    specs: ['board.spec.ts', 'people.spec.ts', 'outline.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/board/board-parts.ts',
    needs: 'the elements of the board and its canvas',
    specs: ['board.spec.ts', 'people.spec.ts', 'outline.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/board/board-signs.ts',
    needs: 'elements over the canvas',
    specs: ['people.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/board/board-texts.ts',
    needs: 'the fonts of the page',
    specs: ['board.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/render/stage.ts',
    needs: 'canvases in the page',
    specs: ['engine/graphics.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/render/gpu/canvas-target.ts',
    needs: 'WebGPU',
    specs: ['engine/graphics.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/render/shaders.ts',
    needs: 'a graphics card that translates them',
    specs: ['engine/graphics.spec.ts', 'engine/shapes.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/render/webgl.ts',
    needs: 'WebGL 2',
    specs: ['engine/graphics.spec.ts', 'engine/shapes.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/text/measure.ts',
    needs: 'the widths of real letters',
    specs: ['text/agreement.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/render/picture-canvas.ts',
    needs: 'a canvas',
    specs: ['drawn-colours.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/board/sign.ts',
    needs: 'elements over the canvas',
    specs: ['engine/people.spec.ts', 'engine/badges.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/board/elements.ts',
    needs: 'elements over the canvas',
    specs: ['engine/people.spec.ts', 'engine/badges.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/board/decorations.ts',
    needs: 'elements over the canvas',
    specs: ['engine/people.spec.ts', 'engine/badges.spec.ts'],
  },
];
