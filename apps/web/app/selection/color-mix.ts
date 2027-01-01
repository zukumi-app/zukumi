import type { FreeColor } from '@zukumi/model';

/** A colour the way people look for one: the hue in degrees, the others in percent. */
export interface ColorMix {
  readonly hue: number;
  readonly saturation: number;
  readonly brightness: number;
}

export const white: ColorMix = { hue: 0, saturation: 0, brightness: 100 };

const channelAt = (color: FreeColor, start: number): number =>
  Number.parseInt(color.slice(start, start + 2), 16) / 255;

export function mixOf(color: FreeColor): ColorMix {
  const [red, green, blue] = [channelAt(color, 1), channelAt(color, 3), channelAt(color, 5)];
  const most = Math.max(red, green, blue);
  const range = most - Math.min(red, green, blue);
  return {
    hue: hueOf({ red, green, blue }, most, range),
    saturation: most === 0 ? 0 : (range / most) * 100,
    brightness: most * 100,
  };
}

function hueOf(
  { red, green, blue }: { red: number; green: number; blue: number },
  most: number,
  range: number,
): number {
  if (range === 0) return 0;
  if (most === red) return (((green - blue) / range + 6) % 6) * 60;
  return most === green ? ((blue - red) / range + 2) * 60 : ((red - green) / range + 4) * 60;
}

export function colorOf({ hue, saturation, brightness }: ColorMix): FreeColor {
  const channel = (offset: number): string => {
    const place = (offset + hue / 60) % 6;
    const share = Math.max(0, Math.min(place, 4 - place, 1));
    const value = (brightness / 100) * (1 - (saturation / 100) * share);
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

/** Grey has no hue and black no saturation, so these stay where the person has left them. */
export function mixFrom(color: FreeColor, before: ColorMix): ColorMix {
  const mix = mixOf(color);
  if (mix.brightness === 0) return { ...before, brightness: 0 };
  return mix.saturation === 0 ? { ...mix, hue: before.hue } : mix;
}
