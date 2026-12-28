import type { Id, Rect } from '@zukumi/model';
import type { RoundPreview, RoundSettings } from '@zukumi/model/service';

/** Everywhere, or only in what the moderator sees right now. */
export const [wholeBoard, wholeView] = ['board', 'view'] as const;

/** What the moderator chooses before a round starts. */
export interface StartChoice {
  /** One of the two above, or a frame. */
  readonly place: Id;
  /** `null` without a limit. */
  readonly minutes: number | null;
  readonly names: RoundSettings['names'];
  readonly others: RoundSettings['others'];
}

/** Notes of an anonymous round look the same, or their colour would tell who has written them. */
const sameLook = { format: 'normal', scale: 1, color: 'straw' } as const;
const smallGroup = 4;

/** Anonymous notes show their number at most. Everything else is as usual if nobody decides. */
export function hidingFor(
  names: RoundSettings['names'],
  others: RoundSettings['others'] = 'sheets',
): Pick<RoundSettings, 'names' | 'others' | 'look'> {
  const isAnonymous = names === 'anonymous';
  return {
    names,
    others: isAnonymous ? 'count' : others,
    look: isAnonymous ? sameLook : null,
  };
}

export function settingsFrom(
  { place, minutes, names, others }: StartChoice,
  view: Rect,
): RoundSettings {
  return {
    center: { x: view.x + view.width / 2, y: view.y + view.height / 2 },
    area: areaFrom(place, view),
    durationMs: minutes === null ? null : minutes * 60_000,
    ...hidingFor(names, others),
  };
}

function areaFrom(place: StartChoice['place'], view: Rect): RoundSettings['area'] {
  if (place === wholeBoard) return { type: 'board' };
  return place === wholeView ? { type: 'view', rect: view } : { type: 'frame', frame: place };
}

export type StartWarning = 'smallGroup' | 'severalFrames';

/** What makes it easy to guess the writer although no names are stored. */
export function startWarnings(
  { names }: Pick<StartChoice, 'names'>,
  { present, frames }: RoundPreview,
): StartWarning[] {
  if (names !== 'anonymous') return [];
  return [
    ...(present < smallGroup ? (['smallGroup'] as const) : []),
    ...(frames > 1 ? (['severalFrames'] as const) : []),
  ];
}
