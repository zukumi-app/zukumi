import { foldText } from '@zukumi/model';
import {
  sections,
  settingKeys,
  settings,
  type Level,
  type Preferences,
  type PreferencesPatch,
  type Section,
  type SettingKey,
} from '@zukumi/model/service';
import type { DeepReadonly } from 'vue';
import { isWithin } from './level';
import type { SettingsPlace } from './my-space';

export type SettingValues = DeepReadonly<Pick<Preferences, SettingKey>>;

export const isShownOn = (key: SettingKey, level: Level): boolean =>
  isWithin(settings[key].level, level);

/** Leaves out what the organization decides, so that the choice of the person stays as it is. */
export function offeredSettings(me: { readonly mayHidePointer: boolean } | null): SettingKey[] {
  const isPointerOffered = me?.mayHidePointer ?? true;
  return settingKeys.filter((key) => key !== 'showOwnPointer' || isPointerOffered);
}

/** What the organization decides comes first. */
export function showsOwnPointer(
  me: {
    readonly mayHidePointer: boolean;
    readonly preferences: Pick<SettingValues, 'showOwnPointer'>;
  } | null,
): boolean {
  if (me === null) return true;
  return !me.mayHidePointer || me.preferences.showOwnPointer;
}

export function settingsIn(section: Section): SettingKey[] {
  return settingKeys.filter((key) => settings[key].section === section);
}

export const isSection = (place: SettingsPlace): place is Section =>
  sections.some((section) => section === place);

/** On every level, like the settings a search finds. */
export function settingsAt(place: SettingsPlace): SettingKey[] {
  return isSection(place) ? settingsIn(place) : [place];
}

export function isInitial(key: SettingKey, preferences: SettingValues): boolean {
  return JSON.stringify(preferences[key]) === JSON.stringify(settings[key].initial);
}

/** Settings of a higher level that still make a difference. */
export function hiddenButActive(preferences: SettingValues): SettingKey[] {
  return settingKeys.filter(
    (key) => !isShownOn(key, preferences.level) && !isInitial(key, preferences),
  );
}

export function valuesOf(
  keys: readonly SettingKey[],
  preferences: SettingValues,
): PreferencesPatch {
  return Object.fromEntries(keys.map((key) => [key, preferences[key]]));
}

export function initialValues(keys: readonly SettingKey[]): PreferencesPatch {
  return Object.fromEntries(keys.map((key) => [key, settings[key].initial]));
}

/** Settings on every level whose words contain each word of the search. */
export function findSettings(
  search: string,
  wordsOf: (key: SettingKey) => readonly string[],
): SettingKey[] {
  const wanted = foldText(search).folded.split(/\s+/).filter(Boolean);
  if (wanted.length === 0) return [];
  return settingKeys.filter((key) => {
    const words = foldText(wordsOf(key).join(' ')).folded;
    return wanted.every((word) => words.includes(word));
  });
}
