import { usePageBase, usePageOpened, usePageAccess } from './surroundings';
import { usePageView, usePageWorkshop, usePagePresenting } from './workshop';
import { usePageTalk } from './talk';
import { usePagePanels, usePageDialogs } from './panels';
import { usePageMenu, usePageMenuActions } from './menu';
import { usePageReceiving, usePagePeople } from './receiving';
import { usePageAgenda, usePageExits } from './agenda';
import { usePageLoading, usePageSaving, usePageFavorite } from './loading';
import { usePageStart } from './start';
import type { LaterParts } from '~/loading/use-later-parts';
import { PageBase } from './base';
import { pageParts } from './parts';

/**
 * The page around a board. Each part uses the ones before it at once, and those after it only once
 * somebody does something. Their order is the order in which they watch and clean up.
 */
export class PageCore extends PageBase {
  readonly parts = pageParts(this.later, () => {
    const { isMenuWanted } = this.view;
    isMenuWanted.value = !isMenuWanted.value;
  });
  readonly base = usePageBase();
  readonly opened = usePageOpened();
  readonly access = usePageAccess(this);
  readonly view = usePageView();
  readonly workshop = usePageWorkshop(this);
  readonly presenting = usePagePresenting(this);
  readonly talk = usePageTalk(this);
  readonly panels = usePagePanels(this);
  readonly dialogs = usePageDialogs(this);
  readonly menu = usePageMenu(this);
  readonly menuActions = usePageMenuActions(this);
  readonly receiving = usePageReceiving(this);
  readonly people = usePagePeople(this);
  readonly agenda = usePageAgenda(this);
  readonly exits = usePageExits(this);
  readonly loading = usePageLoading(this);
  readonly saving = usePageSaving(this);
  readonly favorite = usePageFavorite(this);

  constructor(later: LaterParts) {
    super(later);
    usePageStart(this);
  }
}
