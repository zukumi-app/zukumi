import type { LaterParts } from '~/loading/use-later-parts';
import { withInsertionTools } from '~/insert/use-inserting';
import { loadEngineParts } from '../engine-parts';
import type SelectionAreaType from './SelectionArea.vue';
import type ObjectMenusType from './ObjectMenus.vue';
import type ObjectPanelsType from './ObjectPanels.vue';
import type WritingBarsType from './WritingBars.vue';
import type BoardWindowsType from './BoardWindows.vue';
import type GridGripType from '~/arrange/GridGrip.vue';
import type LineButtonsType from '~/kinds/LineButtons.vue';
import type TopicButtonsType from '~/kinds/mindmap_node/TopicButtons.vue';
import type RoundAreaType from '~/rounds/RoundArea.vue';
import type HiddenPartsType from '~/withheld/HiddenParts.vue';
import type SlideShadeType from '~/presentation/SlideShade.vue';
import type SlideSurfaceType from '~/presentation/SlideSurface.vue';
import type PictureStatusType from '~/media/PictureStatus.vue';
import type SeveralHintType from '~/selection/SeveralHint.vue';
import type HeldHintType from '~/people/HeldHint.vue';
import type GridBarType from '~/arrange/GridBar.vue';
import type RoomBarType from '~/arrange/RoomBar.vue';
import type MiniMapType from '~/zoom/MiniMap.vue';
import type ZoomMenuType from '~/zoom/ZoomMenu.vue';
import type ListPanelType from '~/insert/ListPanel.vue';
import type CommandPaletteType from '~/palette/CommandPalette.vue';
import type BoardSearchType from '~/board-search/BoardSearch.vue';
import type TemplateDialogType from '~/templates/TemplateDialog.vue';

interface AreaParts {
  readonly SelectionArea: typeof SelectionAreaType;
  readonly ObjectMenus: typeof ObjectMenusType;
  readonly ObjectPanels: typeof ObjectPanelsType;
  readonly WritingBars: typeof WritingBarsType;
  readonly BoardWindows: typeof BoardWindowsType;
  readonly GridGrip: typeof GridGripType;
  readonly LineButtons: typeof LineButtonsType;
  readonly TopicButtons: typeof TopicButtonsType;
  readonly RoundArea: typeof RoundAreaType;
  readonly HiddenParts: typeof HiddenPartsType;
  readonly SlideShade: typeof SlideShadeType;
  readonly SlideSurface: typeof SlideSurfaceType;
}

interface SmallParts {
  readonly ZoomMenu: typeof ZoomMenuType;
  readonly PictureStatus: typeof PictureStatusType;
  readonly SeveralHint: typeof SeveralHintType;
  readonly HeldHint: typeof HeldHintType;
  readonly GridBar: typeof GridBarType;
  readonly RoomBar: typeof RoomBarType;
  readonly MiniMap: typeof MiniMapType;
  readonly ListPanel: typeof ListPanelType;
  readonly CommandPalette: typeof CommandPaletteType;
  readonly BoardSearch: typeof BoardSearchType;
  readonly TemplateDialog: typeof TemplateDialogType;
}

/** The parts of the board that nobody needs for the first click, in the order in which people come to need them. */
export interface BoardParts extends AreaParts, SmallParts {}

export function boardParts(later: LaterParts, actionsLoaded: () => Promise<void>): BoardParts {
  return { ...areaParts(later, actionsLoaded), ...smallParts(later) };
}

/** Whole areas, and what lies on the canvas. */
function areaParts(
  { part, soonPart, rarePart }: LaterParts,
  actionsLoaded: () => Promise<void>,
): AreaParts {
  const withTexts = useAreaLoader();
  return {
    SelectionArea: soonPart(async () => {
      const [area] = await Promise.all([import('./SelectionArea.vue'), actionsLoaded()]);
      return area;
    }),
    GridGrip: part(async () => {
      const [grip] = await Promise.all([import('~/arrange/GridGrip.vue'), loadEngineParts()]);
      return grip;
    }),
    ObjectMenus: soonPart(() => import('./ObjectMenus.vue')),
    LineButtons: rarePart(() => import('~/kinds/LineButtons.vue')),
    TopicButtons: rarePart(() => import('~/kinds/mindmap_node/TopicButtons.vue')),
    RoundArea: rarePart(() => import('~/rounds/RoundArea.vue')),
    HiddenParts: part(withTexts(['hiding'], () => import('~/withheld/HiddenParts.vue'))),
    SlideShade: part(() => import('~/presentation/SlideShade.vue')),
    SlideSurface: part(() => import('~/presentation/SlideSurface.vue')),
    ObjectPanels: part(() => import('./ObjectPanels.vue')),
    WritingBars: soonPart(withTexts(['formatting'], () => import('./WritingBars.vue'))),
    BoardWindows: part(withTexts(['formatting'], () => import('./BoardWindows.vue'))),
  };
}

/** Bars, and what begins with a field. */
function smallParts({ part, partWithField }: LaterParts): SmallParts {
  const withTexts = useAreaLoader();
  return {
    ZoomMenu: part(() => import('~/zoom/ZoomMenu.vue')),
    PictureStatus: part(() => import('~/media/PictureStatus.vue')),
    SeveralHint: part(() => import('~/selection/SeveralHint.vue')),
    HeldHint: part(() => import('~/people/HeldHint.vue')),
    GridBar: part(() => import('~/arrange/GridBar.vue')),
    RoomBar: part(() => import('~/arrange/RoomBar.vue')),
    MiniMap: part(async () => {
      const [map, { loadMinimap }] = await Promise.all([
        import('~/zoom/MiniMap.vue'),
        import('@zukumi/engine'),
      ]);
      await loadMinimap();
      return map;
    }),
    ListPanel: partWithField(() => withInsertionTools(() => import('~/insert/ListPanel.vue'))),
    CommandPalette: partWithField(
      withTexts(['settings'], () => import('~/palette/CommandPalette.vue')),
    ),
    BoardSearch: partWithField(() => import('~/board-search/BoardSearch.vue')),
    TemplateDialog: partWithField(
      withTexts(['templates'], () => import('~/templates/TemplateDialog.vue')),
    ),
  };
}
