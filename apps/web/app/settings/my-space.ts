import type { Section, SettingKey } from '@zukumi/model/service';
import { readonly, shallowRef } from 'vue';

/** A setting or a group of them. As a code it leads to the same place in every language. */
export type SettingsPlace = Section | SettingKey;

const isOpen = shallowRef(false);
const place = shallowRef<SettingsPlace | null>(null);

/** Lies above every page, so that a board stays open below it. */
export const isMySpaceOpen = readonly(isOpen);
export const firstPlace = readonly(place);

/** With a place it shows only the settings there. */
export function openMySpace(at: SettingsPlace | null = null): void {
  place.value = at;
  isOpen.value = true;
}

export function closeMySpace(): void {
  isOpen.value = false;
}
