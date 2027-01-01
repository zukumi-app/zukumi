<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { Right } from '@zukumi/model';
import type { BoardDetails, PersonRef } from '@zukumi/model/service';
import type { CommandName } from '~/commands';
import type { TextKey } from '~/composables/useText';
import { useFirstItem } from '~/look/first-item';
import { useSteadySubmenus } from '~/look/steady-submenus';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import { openMySpace } from '~/settings/my-space';
import { useSwitch } from '~/settings/use-switch';
import { boardMenu, type BoardMenuEntry, type MenuAction, type Submenu } from './board-menu';
import type { MoreAction, OwnAction } from './more-action';
import { useGridSwitch } from './use-grid-switch';
import { useNewBoardBeside } from './use-new-board-beside';
import { useOtherPointers } from './use-other-pointers';

/** What the menu shows. Loads with the first click, because it brings a lot along. */
const { at, board, right, people, unread, mayShare, mayFollow } = defineProps<{
  at: HTMLElement;
  board: BoardDetails;
  right: Right;
  people: readonly PersonRef[];
  /** Comment threads with something new, `null` where there are no comments. */
  unread: number | null;
  mayShare: boolean;
  /** Not while nobody may learn who works where. */
  mayFollow: boolean;
}>();
const emit = defineEmits<{ close: []; act: [action: MoreAction]; follow: [person: PersonRef] }>();

const text = useText();
const personName = usePersonName();
const { keysOf } = useKeyNames();
const createBeside = useNewBoardBeside();
useFirstItem();
useSteadySubmenus();

const pointers = useOtherPointers();
const comments = useSwitch({
  isOn: () => currentMe.value?.preferences.showComments ?? true,
  change: (showComments) => ({ showComments }),
  said: { on: 'board.menu.commentsShown', off: 'board.menu.commentsHidden' },
});
const grid = useGridSwitch();
const isFull = document.fullscreenElement !== null;
const isAtLeast = (width: number) => matchMedia(`(width >= ${String(width)}px)`).matches;
/** Where the header hides its buttons. */
const narrower = isAtLeast(640) ? 'medium' : 'narrow';
const header = isAtLeast(768) ? 'wide' : narrower;

const titles = {
  board: 'board.menu.board',
  files: 'board.menu.files',
  past: 'board.menu.past',
  view: 'board.menu.view',
} as const satisfies Record<Submenu, TextKey>;

const labels = {
  commands: 'commands.palette',
  comments: 'comments.title',
  search: 'boardSearch.title',
  outline: 'commands.outline',
  people: 'people.here',
  share: 'share.button',
  new: 'board.menu.new',
  duplicate: 'board.menu.duplicate',
  move: 'board.menu.move',
  details: 'board.menu.details',
  settings: 'board.menu.settings',
  start: 'zoom.setStart',
  no_start: 'zoom.removeStart',
  versions: 'board.menu.versions',
  deleted: 'board.menu.deleted',
  events: 'board.menu.events',
  export: 'commands.export',
  print: 'commands.print',
  file: 'board.menu.file',
  template: 'board.menu.template',
  my_space: 'board.menu.mySpace',
  help: 'tools.help',
  show_comments: 'board.menu.showComments',
  pointers: 'board.menu.pointers',
  grid: 'board.menu.grid',
  full_screen: 'board.menu.fullScreen',
} as const satisfies Partial<Record<MenuAction, TextKey>>;

function labelOf(action: MenuAction): string {
  if (action === 'favorite') {
    return text(board.isFavorite ? 'board.menu.unfavorite' : 'board.menu.favorite');
  }
  return text(labels[action]);
}

/** Those that are either on or off. */
const states: Partial<Record<MenuAction, () => boolean>> = {
  show_comments: () => comments.isOn.value,
  pointers: () => pointers.areShown.value,
  grid: () => grid.isOn.value,
  full_screen: () => isFull,
};

const own: Readonly<Record<OwnAction, () => void>> = {
  new: () => void createBeside(board.place),
  show_comments: comments.toggle,
  pointers: pointers.toggle,
  grid: grid.toggle,
  full_screen: switchFullScreen,
  my_space: openMySpace,
};
const isOwn = (action: MenuAction): action is OwnAction => action in own;

const commands: Partial<Record<MenuAction, CommandName>> = { export: 'export', print: 'print' };

/** The whole page with all its tools. A presentation hides them as well. */
function switchFullScreen(): void {
  if (isFull) void document.exitFullscreen();
  else {
    document.documentElement.requestFullscreen().catch(() => {
      showNotice({ text: text('board.menu.fullScreenRefused') });
    });
  }
}

/** A dialog that opens next returns the focus to where it is now. */
function act(action: MenuAction): void {
  at.focus();
  if (isOwn(action)) own[action]();
  else emit('act', action);
}

/** How many there are of what an entry opens. */
function countOf(action: MenuAction): string | undefined {
  if (action === 'comments' && unread !== null && unread > 0)
    return text('comments.unread', { count: unread });
  if (action === 'people' && people.length > 0)
    return text('people.more', { count: people.length });
  return undefined;
}

function itemFor(entry: BoardMenuEntry): DropdownMenuItem {
  if (typeof entry !== 'string') {
    return {
      label: text(titles[entry.submenu]),
      children: entry.parts.map((part) => part.map(itemFor)),
    };
  }
  const label = labelOf(entry);
  const isOn = states[entry];
  const run = () => {
    act(entry);
  };
  if (isOn !== undefined) {
    return { type: 'checkbox', label, checked: isOn(), onUpdateChecked: run };
  }
  const command = commands[entry];
  const description = countOf(entry);
  return {
    label,
    ...(command !== undefined && { kbds: keysOf(command) }),
    ...(description !== undefined && { description }),
    onSelect: run,
  };
}

const items = computed<DropdownMenuItem[][]>(() => {
  const me = currentMe.value;
  if (me === null) return [];
  const sections = boardMenu({
    ...{ board, right, mayShare, unread, header },
    role: me.role,
    person: me.person.id,
    canFillScreen: document.fullscreenEnabled,
    isTouch: matchMedia('(pointer: coarse)').matches,
  }).map((section) => section.map(itemFor));
  if (header !== 'narrow' || !mayFollow || people.length === 0) return sections;
  return [
    ...sections,
    people.map((person) => ({
      label: text('people.follow', { name: personName(person) }),
      onSelect: () => {
        at.focus();
        emit('follow', person);
      },
    })),
  ];
});

const content = computed(() => ({
  reference: at,
  align: 'end' as const,
  // Usually the button of a menu gives it its name.
  'aria-label': text('board.more'),
  onCloseAutoFocus: (event: Event) => {
    event.preventDefault();
    at.focus();
  },
  /** A click on the button closes the menu already. Closing it here as well would open it again. */
  onInteractOutside: (event: Event) => {
    if (event.target instanceof Node && at.contains(event.target)) event.preventDefault();
  },
}));
</script>

<template>
  <UDropdownMenu
    open
    :modal="false"
    :items="items"
    :ui="{ item: 'hover:before:bg-elevated/50' }"
    :content="content"
    @update:open="emit('close')"
  >
    <span class="hidden" aria-hidden="true" />
  </UDropdownMenu>
</template>
