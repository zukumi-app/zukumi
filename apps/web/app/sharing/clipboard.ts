/**
 * Copies a text that is still on its way. Browsers allow copying only right after a click, so the
 * clipboard gets the promise and not the text. Answers whether it worked, because the person can
 * always copy by hand.
 */
export async function copyWhenReady(text: Promise<string>): Promise<boolean> {
  const content = text.then((value) => new Blob([value], { type: 'text/plain' }));
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': content })]);
    return true;
  } catch {
    // Whoever asked for the text learns why it did not arrive. Here only the copy is missing.
    await content.catch(() => undefined);
    return false;
  }
}
