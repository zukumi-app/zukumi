import {
  completePreferences,
  type BoardDetails,
  type Me,
  type PersonRef,
  type Preferences,
  type Team,
  type TemplateOffer,
} from '@zukumi/model/service';
import { shallowRef } from 'vue';

/** Who is signed in, for tests that replace the session of the app. */
export const signedIn = shallowRef<Me | null>(null);

/** Complete answers of the server for tests, each with some other values. */
export function personOf(change: Partial<PersonRef> = {}): PersonRef {
  return { id: 'mira', name: 'Mira', color: 'ocean', label: null, ...change };
}

export function preferencesOf(change: Partial<Preferences> = {}): Preferences {
  return { ...completePreferences(), ...change };
}

export function meOf(change: Partial<Me> = {}): Me {
  return {
    person: personOf(),
    picture: null,
    role: 'member',
    board: null,
    sessionExpiresAt: '2027-01-01T00:00:00.000Z',
    organization: null,
    mayHidePointer: true,
    plugins: [],
    sendsMail: false,
    preferences: preferencesOf(),
    ...change,
  };
}

export function boardDetailsOf(change: Partial<BoardDetails> = {}): BoardDetails {
  return {
    id: 'board',
    name: 'Workshop',
    language: 'en',
    place: { type: 'personal', owner: personOf() },
    right: 'full',
    needsReason: false,
    isVisit: false,
    isFavorite: false,
    version: 1,
    view: null,
    startView: null,
    authorDisplay: 'on_hover',
    exportRight: 'view',
    allowsAssigning: true,
    recordsChanges: false,
    ...change,
  };
}

export function templateOf(change: Partial<TemplateOffer> = {}): TemplateOffer {
  return {
    key: 'swot',
    group: 'strategy',
    name: 'SWOT analysis',
    purpose: 'See where you stand',
    words: '',
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 8 },
    picture: { width: 100, height: 60, layers: [] },
    ...change,
  };
}

export function teamOf(change: Partial<Team> = {}): Team {
  return { id: 'club', name: 'Club', color: 'berry', sign: 'leaf', role: 'member', ...change };
}

/** Somebody of whom a test only needs the number and what it names. */
export function somebody(id: string, more: Partial<Me> = {}): Me {
  return meOf({ person: personOf({ id }), ...more });
}
