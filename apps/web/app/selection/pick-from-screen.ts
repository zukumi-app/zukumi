import { toFreeColor, type FreeColor } from '@zukumi/model';

interface ScreenPicker {
  open: () => Promise<{ readonly sRGBHex: string }>;
}

declare global {
  // Not every browser has it.
  var EyeDropper: (new () => ScreenPicker) | undefined;
}

export const canPickFromScreen = (): boolean => globalThis.EyeDropper !== undefined;

/** A colour from anywhere on the screen, `null` if the person gives up. */
export async function pickFromScreen(): Promise<FreeColor | null> {
  if (globalThis.EyeDropper === undefined) return null;
  try {
    const { sRGBHex } = await new globalThis.EyeDropper().open();
    return toFreeColor(sRGBHex);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}
