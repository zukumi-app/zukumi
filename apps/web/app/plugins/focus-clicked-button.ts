/**
 * Safari does not focus a clicked button. Dialogs and menus return the focus to where it was, so the
 * button takes it before anything opens.
 */
export default defineNuxtPlugin(() => {
  let keepsFocus = false;
  document.addEventListener('pointerdown', ({ defaultPrevented }) => {
    // Some bars leave the focus where it is, so that a person can go on writing.
    keepsFocus = defaultPrevented;
  });
  document.addEventListener(
    'click',
    ({ target }) => {
      const button = target instanceof Element ? target.closest('button') : null;
      if (button !== null && button !== document.activeElement && !keepsFocus) button.focus();
      keepsFocus = false;
    },
    { capture: true },
  );
});
