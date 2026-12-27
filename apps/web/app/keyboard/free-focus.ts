/** A menu or a dialog may be open before anything in it has the focus. */
const openedByPerson = '[role=dialog], [role=alertdialog], [role=menu], [role=listbox]';

/** Whether nothing on the page is being used, so that a key means the board. */
export function isFree(focused: Element | null): boolean {
  if (document.querySelector(openedByPerson) !== null) return false;
  return (
    focused === null || focused === document.body || focused.closest('[data-area=canvas]') !== null
  );
}
