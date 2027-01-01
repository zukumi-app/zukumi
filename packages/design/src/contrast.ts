/** Contrast ratio of two colours as defined by WCAG 2.2, from 1 to 21. */
export function contrast(color: string, other: string): number {
  const [light, otherLight] = [lightOf(color), lightOf(other)];
  return (Math.max(light, otherLight) + 0.05) / (Math.min(light, otherLight) + 0.05);
}

/** How much light a colour gives, from 0 to 1. */
function lightOf(color: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const part = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
