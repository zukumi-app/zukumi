import { tokens } from '@zukumi/design';
import type { Id, Language, Point } from '@zukumi/model';
import type { Theme } from '../contract.ts';
import { clamp, type Size } from '../geometry.ts';
import { fontStack } from '../text/index.ts';
import type { Sign } from './sign.ts';

const DISTANCE = 6;
/** The names of many people take several lines instead of covering the objects beside theirs. */
const WIDEST = 240;
/** Also those of Arabic, Chinese and Japanese. */
const COMMAS = [',', '،', '，', '、'];

export interface NamedPerson {
  /** Each part stays in one line as long as it fits into one. */
  readonly parts: readonly string[];
  /** In the middle of their circle, on the screen. */
  readonly at: Point;
  readonly radius: number;
  /** Whether the name stands below and stays, so that the text of the object can be read. */
  readonly isBelow: boolean;
}

/** Whose circle the pointer is on. Without people, everybody in charge of the object. */
export interface NamedPeople {
  readonly object: Id;
  readonly people: readonly Id[] | null;
}

/** The names as a list in a language, in parts that end with a comma. */
export function listedNames(names: readonly string[], language: Language): string[] {
  const parts = [''];
  for (const { type, value } of new Intl.ListFormat(language).formatToParts(names)) {
    const lastComma =
      type === 'literal' ? Math.max(...COMMAS.map((comma) => value.lastIndexOf(comma))) : -1;
    const rest = lastComma === -1 ? value : value.slice(lastComma + 1).trimStart();
    const comma = value.slice(0, value.length - rest.length);
    parts.push(`${parts.pop() ?? ''}${comma === '' ? value : comma}`);
    if (comma !== '') parts.push(rest);
  }
  return parts;
}

/** The whole name of a person who is only shown as a circle. */
export class NameTag {
  readonly #layer: Sign;
  /** Null until somebody is named. */
  #sign: Sign | null = null;
  #look = '';
  #width = 0;
  #height = 0;

  constructor(layer: Sign) {
    this.#layer = layer;
  }

  /** Stays within the board, so that a name at its edge can be read. */
  show(named: NamedPerson | null, theme: Theme, room: Size): void {
    if (named === null) {
      if (this.#sign !== null) this.#sign.element.style.display = 'none';
      return;
    }
    this.#sign ??= this.#layer.add('');
    const { element } = this.#sign;
    const look = JSON.stringify([theme, named.parts]);
    if (this.#look !== look) {
      element.style.cssText = styleOf(theme);
      this.#sign.clear();
      for (const part of named.parts) {
        const isSpaced = part.endsWith(' ');
        const { element: line } = this.#sign.add(isSpaced ? `${PART}${SPACE}` : PART);
        line.textContent = part.trimEnd();
      }
    }
    element.style.display = 'block';
    // The browser lays out the page for it, so only once for each name.
    if (this.#look !== look) {
      this.#width = element.offsetWidth;
      this.#height = element.offsetHeight;
    }
    this.#look = look;
    const left = clamp(named.at.x - this.#width / 2, 0, Math.max(0, room.width - this.#width));
    const away = named.radius + DISTANCE;
    const below = named.at.y + away;
    const hasRoom = below + this.#height <= room.height;
    const top = named.isBelow && hasRoom ? below : named.at.y - away - this.#height;
    element.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
  }
}

/** Moves to the next line as a whole. Only a part that is wider than the tag breaks within. */
const PART = 'display:inline-block;max-width:100%;';
const SPACE = 'margin-inline-end:0.3em;';

function styleOf(theme: Theme): string {
  const { typography, spacing, rounded, colors } = tokens;
  const { tiny } = typography;
  const { fill, onFill } = colors[theme];
  return (
    `position:absolute;top:0;left:0;width:max-content;max-width:${String(WIDEST)}px;` +
    'box-sizing:border-box;overflow-wrap:anywhere;' +
    `padding:${String(spacing[1])}px ${String(spacing[2])}px;border-radius:${String(rounded.sm)}px;` +
    `background:${fill};color:${onFill};` +
    `font:${String(tiny.fontWeight)} ${String(tiny.fontSize)}px/${String(tiny.lineHeight)} ${fontStack(tiny.fontFamily)};`
  );
}
