// Radii and sizes follow the design tokens. A finger needs larger targets than a pointer.
const control = 'rounded-sm pointer-coarse:min-h-11';
const item = 'rounded-sm before:rounded-sm pointer-coarse:min-h-11 pointer-coarse:items-center';

// As large as in all other dialogs.
const closing = '[&_svg]:size-4 pointer-coarse:top-2.5';

// The header already keeps the distance. What is left makes room for the ring of the focus.
const body = 'pt-1 sm:pt-1';

export default defineAppConfig({
  ui: {
    // Names of the own family. A control draws no other icons than these.
    icons: {
      check: 'check',
      chevronDown: 'chevron',
      chevronRight: 'chevronRight',
      close: 'close',
      loading: 'retry',
      minus: 'minus',
      plus: 'add',
      search: 'search',
    },
    button: {
      slots: { base: `${control} pointer-coarse:min-w-11 justify-center` },
      defaultVariants: { size: 'xl' },
    },
    checkbox: {
      slots: { root: 'pointer-coarse:min-h-11 pointer-coarse:items-center', base: 'rounded-note' },
      // The least a pointer needs.
      variants: { size: { xl: { base: 'size-6' } } },
      defaultVariants: { size: 'xl' },
    },
    dropdownMenu: {
      slots: {
        // Longer words of another language take a second line instead of leaving the page.
        content: 'ring-0 max-w-(--reka-dropdown-menu-content-available-width)',
        item,
        itemLabel: 'whitespace-normal!',
        itemDescription: 'whitespace-normal!',
      },
    },
    formField: { slots: { label: 'text-label' } },
    // As in the list of shortcuts.
    kbd: { base: 'rounded-note font-normal normal-case bg-sunken! ring-line!' },
    input: { slots: { base: control }, defaultVariants: { size: 'xl' } },
    modal: {
      slots: {
        overlay: 'bg-scrim!',
        content:
          'rounded-lg shadow-xl ring-0 divide-y-0 w-[calc(100vw-2rem)] max-w-(--zk-component-dialog-width)',
        // The button to close lies above the end of the first line.
        title: 'text-title pe-10',
        close: closing,
        // Keeps its height when the content is longer than the page.
        header: 'shrink-0',
        body,
      },
    },
    popover: { slots: { content: 'rounded-lg ring-0' } },
    radioGroup: {
      slots: { item: 'pointer-coarse:min-h-11 pointer-coarse:items-center' },
      variants: { size: { xl: { base: 'size-6' } } },
      defaultVariants: { size: 'xl' },
    },
    select: {
      slots: { base: control, content: 'rounded-md ring-0', item },
      defaultVariants: { size: 'xl' },
    },
    selectMenu: {
      slots: { base: control, content: 'rounded-md ring-0', item },
      defaultVariants: { size: 'xl' },
    },
    textarea: { slots: { base: control }, defaultVariants: { size: 'xl' } },
    slideover: {
      slots: {
        overlay: 'bg-scrim!',
        content: 'divide-y-0 shadow-xl sm:inset-y-3 sm:right-3 sm:rounded-lg sm:ring-0',
        title: 'text-title pe-10',
        close: closing,
        body,
      },
    },
    switch: {
      slots: {
        root: 'flex-row-reverse items-center justify-between',
        // Without these nobody sees a switch that is off, least of all on a dark surface.
        base: 'data-[state=unchecked]:ring data-[state=unchecked]:ring-inset data-[state=unchecked]:ring-edge',
        thumb: 'data-[state=unchecked]:bg-edge',
        wrapper: 'ms-0 flex-1',
        label: 'flex min-h-6 items-center pointer-coarse:min-h-11',
        description: 'text-small [color:var(--ui-text-muted)]',
      },
      defaultVariants: { size: 'xl' },
    },
  },
});
