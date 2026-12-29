import { tokens } from '@zukumi/design';
import type { PersonColor } from '@zukumi/model';
import type { Palette } from '../render/palette.ts';
import { fontStack } from '../text/index.ts';

const { tiny } = tokens.typography;

/** A small plate in the colour of a person. */
export function plateStyle(color: PersonColor, palette: Palette): string {
  const { colors, rounded, spacing } = tokens;
  // Some of the colours are too dark for a dark board on their own.
  const rim = palette.theme === 'dark' ? `box-shadow:0 0 0 1px ${palette.css('ink')};` : '';
  return (
    `display:flex;align-items:center;gap:${String(spacing[1])}px;${rim}` +
    `padding:2px ${String(spacing[2])}px;border-radius:${String(rounded.full)}px;` +
    `background:${palette.css(`person-${color}`)};color:${colors.person.onPerson};` +
    `font:${String(tiny.fontWeight)} ${String(tiny.fontSize)}px/${String(tiny.lineHeight)} ${fontStack(tiny.fontFamily)};` +
    'white-space:nowrap;'
  );
}
