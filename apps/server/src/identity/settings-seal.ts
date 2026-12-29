import { Injectable, Logger } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  sealedSettings,
  type PreferencesPatch,
  type StoredPreferences,
} from '@zukumi/model/service';
import { parseJson } from '../json.ts';
import { SETTINGS_KEY } from '../tokens.ts';
import { Inject } from '../inject.ts';
import { openSealed, sealText } from './seal.ts';

const sealedKeys: ReadonlySet<string> = new Set(sealedSettings);

export interface StoredRow {
  readonly data: StoredPreferences;
  readonly sealed: Buffer | null;
}

interface ChangedRow {
  /** Everything the person has chosen, as far as this key opens it. */
  readonly preferences: StoredPreferences;
  readonly data: string;
  readonly sealed: Buffer;
}

/** Keeps the settings that can hint at somebody's health unreadable in the database and its copies. */
@Injectable()
export class SettingsSeal {
  private readonly logger = new Logger(SettingsSeal.name);

  private readonly key: Buffer;

  constructor(@Inject(SETTINGS_KEY) key: Buffer) {
    this.key = key;
  }

  /** Both parts as they are stored. Even without any choice there is something sealed. */
  split(person: Id, preferences: StoredPreferences): { data: string; sealed: Buffer } {
    const entries = Object.entries(preferences);
    const partOf = (isSealed: boolean): string =>
      JSON.stringify(
        Object.fromEntries(entries.filter(([key]) => sealedKeys.has(key) === isSealed)),
      );
    return { data: partOf(false), sealed: sealText(this.key, person, partOf(true)) };
  }

  /** An older server still writes such a setting openly. Then that one is the newer choice. */
  join(person: Id, { data, sealed }: StoredRow): StoredPreferences {
    return { ...(sealed !== null && this.open(person, sealed)), ...data };
  }

  /**
   * The row after a change. What this key does not open stays as it is until the person chooses anew,
   * because the right key may come back.
   */
  change(person: Id, { data, sealed }: StoredRow, patch: PreferencesPatch): ChangedRow {
    const opened = sealed === null ? {} : this.open(person, sealed);
    const preferences = changed({ ...opened, ...data }, patch);
    const isChosenAnew = Object.keys(patch).some((key) => sealedKeys.has(key));
    if (sealed !== null && opened === null && !isChosenAnew) {
      return { preferences, data: JSON.stringify(preferences), sealed };
    }
    return { preferences, ...this.split(person, preferences) };
  }

  /** `null` with another key. Then the defaults apply, and nobody is kept from signing in. */
  private open(person: Id, sealed: Buffer): StoredPreferences | null {
    const text = openSealed(this.key, person, sealed);
    if (text === null) {
      this.logger.warn('sealed settings cannot be read, is it the right key?');
      return null;
    }
    // Written by this class. Whoever reads preferences checks every value anyway.
    return parseJson(text) ?? {};
  }
}

/** The kinds of notifications are merged one by one, everything else is replaced as a whole. */
function changed(stored: StoredPreferences, patch: PreferencesPatch): StoredPreferences {
  const notifications = { ...stored.notifications, ...patch.notifications };
  return { ...stored, ...patch, ...(patch.notifications !== undefined && { notifications }) };
}
