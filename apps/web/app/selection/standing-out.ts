import { contrast, tokens } from '@zukumi/design';
import { computed, type ComputedRef } from 'vue';

export type Scheme = 'light' | 'dark';

/** What people need to recognize a sign. */
const leastForSigns = 3;

/** One pixel in the colour of the other icons, all around what is drawn. */
export const contour = {
  filter: ['1px 0', '-1px 0', '0 1px', '0 -1px']
    .map((way) => `drop-shadow(${way} currentcolor)`)
    .join(' '),
} as const;

/** Whether a colour stands out from a button in a bar in every state: at rest, pointed at and chosen. */
export function standsOut(token: string, scheme: Scheme): boolean {
  const { raised, hover, active } = tokens.colors[scheme];
  const code = codeOf(token, scheme);
  return [raised, hover, active].every((ground) => contrast(code, ground) >= leastForSigns);
}

/** How clearly a colour differs from a bar. */
export function contrastToBar(token: string, scheme: Scheme): number {
  return contrast(codeOf(token, scheme), tokens.colors[scheme].raised);
}

/** The colours of the page as they are right now. */
export function useScheme(): ComputedRef<Scheme> {
  const colorMode = useColorMode();
  return computed(() => (colorMode.value === 'dark' ? 'dark' : 'light'));
}

function codeOf(token: string, scheme: Scheme): string {
  const start = token.indexOf('#');
  if (start !== -1) return token.slice(start);
  const { note, line, marker, [scheme]: page } = tokens.colors;
  const named = new Map<string, string>([
    ['ink', page.ink],
    ['frame-line', page.frameLine],
    ...withStart('note', note[scheme]),
    ...withStart('note-text', note.text),
    ...withStart('line', line[scheme]),
    ...withStart('marker', marker),
  ]);
  const code = named.get(token);
  if (code === undefined) throw new Error(`The colour ${token} is unknown`);
  return code;
}

function withStart(start: string, colors: Readonly<Record<string, string>>): [string, string][] {
  return Object.entries(colors).map(([name, code]) => [`${start}-${name}`, code]);
}
