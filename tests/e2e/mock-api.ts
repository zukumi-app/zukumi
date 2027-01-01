import type { Page, Route } from '@playwright/test';
import { isRecord } from '../../scripts/json.ts';
import { without } from '../../packages/model/src/typed-object.ts';

type Json = Record<string, unknown>;
type Handler = (request: { body: Json; url: URL }) => { status?: number; body?: unknown };

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

export const persons = {
  mira: { id: id(1), name: 'Mira Sandhoff', color: 'ocean', label: null },
  jonas: { id: id(2), name: 'Jonas Perlich', color: 'copper', label: null },
  aylin: { id: id(3), name: 'Aylin Torun', color: 'violet', label: null },
} as const;

// Tests fill these lists, so they need the type of what comes in.
const noToolsets: { name: string; tools: string[] }[] = [];
const noShapes: string[] = [];
const noShortcuts: Json = {};

export const preferences = {
  level: 'simple',
  language: null as string | null,
  colorScheme: 'system',
  toolbarSide: 'bottom',
  toolbarSize: 'medium',
  toolbarLabels: 'by_level',
  tools: null as string[] | null,
  toolsets: noToolsets,
  handedness: 'right',
  toolbarHides: false,
  motion: 'system',
  snapping: 'soft',
  grid: 'off',
  nudgeStep: 1,
  shortcuts: noShortcuts,
  levelHintShown: false,
  overviewTeams: 'automatic',
  overviewLayout: 'automatic',
  settingsHintShown: true,
  pointerHintShown: false,
  largerText: false,
  strongerContrast: false,
  largerTargets: false,
  showOwnPointer: true,
  showOtherPointers: true,
  showComments: true,
  announceOthers: true,
  singleKeyShortcuts: true,
  timerSound: true,
  wheel: 'pan',
  notePaper: 'flat',
  recentShapes: noShapes,
  notifications: {
    mention: true,
    reply: true,
    assigned: true,
    invited: true,
    access_requested: true,
    access_answered: true,
    board_unused: true,
    reported: true,
  },
  toolDefaults: {
    note: { format: 'normal', scale: 1, color: 'straw' },
    text: { fontSize: 26, color: 'ink' },
    shape: {
      variant: 'rectangle',
      fill: 'white',
      stroke: 'ink',
      strokeWidth: 2,
      strokeStyle: 'solid',
      opacity: 1,
      align: 'center',
      verticalAlign: 'middle',
      fontSize: 18,
      textColor: 'ink',
    },
    connector: {
      route: 'elbow',
      startTip: 'none',
      endTip: 'arrow',
      color: 'ink',
      strokeWidth: 2,
      strokeStyle: 'solid',
    },
    frame: { fill: 'none' },
    stroke: {
      tool: 'pen',
      pen: { color: 'ink', width: 2 },
      marker: { color: 'yellow', width: 16 },
    },
    card: { color: 'white' },
    table: { header: true },
  },
};

export const organization = { name: 'Tool library', defaultLanguage: 'en' };

export const demoPersons = [
  { id: id(1), key: 'mira', name: 'Mira Sandhoff', color: 'ocean', persona: 'owner' },
  { id: id(2), key: 'jonas', name: 'Jonas Perlich', color: 'copper', persona: 'admin' },
  { id: id(3), key: 'aylin', name: 'Aylin Torun', color: 'violet', persona: 'member' },
  { id: id(4), key: 'lotte', name: 'Lotte Winkelried', color: 'berry', persona: 'guest' },
  { id: id(5), key: 'emil', name: 'Emil Brandstetter', color: 'olive', persona: 'viewer' },
];

type Person = (typeof persons)[keyof typeof persons];

export function personalPlace(owner: Person): Json {
  return { type: 'personal', owner };
}

export const team = {
  id: id(300),
  name: 'Repair corner',
  color: 'berry',
  sign: 'leaf',
  role: 'owner',
} as const;
export const project = { id: id(310), name: 'Spring sale' } as const;

export function teamPlace(inProject: typeof project | null = null): Json {
  const look = without(team, 'role');
  return { type: 'team', team: look, project: inProject };
}

/** What the dialog for sharing gets. An entry at the board unless the right comes from elsewhere. */
export function accessList(...entries: { person: Person; right: string; source?: string }[]): Json {
  return {
    memberDefault: null,
    memberCount: 0,
    entries: entries.map(({ source = 'board_entry', ...listed }) => ({
      ...listed,
      source,
      entry: source === 'board_entry' ? listed.right : null,
    })),
  };
}

export function board(number: number, more: Json = {}): Json {
  return {
    id: id(100 + number),
    name: `Board ${String(number)}`,
    place: personalPlace(persons.mira),
    right: 'full',
    isVisit: false,
    exportRight: 'view',
    isFavorite: false,
    isUntouched: false,
    visitedAt: new Date(Date.now() - number * 3_600_000).toISOString(),
    present: [],
    ...more,
  };
}

const boardsPerPage = 100;
const byName = new Intl.Collator('und', { numeric: true });

/** The id of the team, project or owner a board belongs to. */
function idAt(place: unknown, part: 'owner' | 'team' | 'project'): unknown {
  const found = isRecord(place) ? place[part] : undefined;
  return isRecord(found) ? found['id'] : undefined;
}

function isShown({ isFavorite, place }: Json, show: string | null): boolean {
  const owner = idAt(place, 'owner');
  const isMine = owner === persons.mira.id;
  if (show === 'favorites') return isFavorite === true;
  if (show === 'own') return isMine;
  return show !== 'shared' || (owner !== undefined && !isMine);
}

function isIn({ place }: Json, part: 'team' | 'project', wanted: string | null): boolean {
  return wanted === null || idAt(place, part) === wanted;
}

/** What the server answers to a request for boards. */
function pageOf(boards: readonly Json[], wanted: URLSearchParams): Json {
  const text = (wanted.get('text') ?? '').toLowerCase();
  const matches = boards.filter(
    (entry) =>
      String(entry['name']).toLowerCase().includes(text) &&
      isShown(entry, wanted.get('show')) &&
      isIn(entry, 'team', wanted.get('team')) &&
      isIn(entry, 'project', wanted.get('project')),
  );
  const sorted =
    wanted.get('sort') === 'name'
      ? matches.toSorted((a, b) => byName.compare(String(a['name']), String(b['name'])))
      : matches;
  const start = Number(wanted.get('cursor') ?? 0);
  const end = start + boardsPerPage;
  return {
    items: sorted.slice(start, end),
    next: end < sorted.length ? String(end) : null,
  };
}

/** The same board as its own page asks for it. */
export function detailsOf({ id: boardId, name, place }: Json): Json {
  return {
    id: boardId,
    name,
    place,
    needsReason: false,
    isVisit: false,
    isFavorite: false,
    language: 'en',
    right: 'full',
    version: 1,
    view: null,
    authorDisplay: 'on_hover',
    exportRight: 'view',
    startView: null,
  };
}

function note(number: number, color: string, text: string): Json {
  const content = [{ type: 'paragraph', content: [{ type: 'text', text }] }];
  return {
    id: id(1000 + number),
    kind: 'note',
    props: {
      x: (number % 4) * 220,
      y: Math.floor(number / 4) * 220,
      order: 'V00000',
      format: 'normal',
      scale: 1,
      color,
      author: null,
    },
    texts: {
      text: { generation: id(1000 + number), content: { type: 'doc', content }, state: '' },
    },
    createdSeq: 1,
    changedSeqs: {},
  };
}

export const notes = [
  note(0, 'straw', 'Lend ladders at the weekend'),
  note(1, 'straw', 'Repair corner'),
  note(2, 'mint', 'Who has the key on Saturday?'),
  note(3, 'sky', 'Label shelves'),
  note(4, 'salmon', 'Opening hours are too short for people who work late'),
  note(6, 'lilac', 'Sewing machine'),
];

/** Answers like the server with invented content. Later handlers replace earlier ones. */
export class MockApi {
  readonly page: Page;
  readonly requests: { method: string; path: string; body: Json }[] = [];
  readonly #handlers = new Map<string, Handler>();
  #isSignedIn = true;
  #role = 'owner';
  #preferences = { ...preferences };

  constructor(page: Page) {
    this.page = page;
    this.on('GET /auth/demo', () => ({ body: { persons: demoPersons } }))
      .on('POST /auth/demo', ({ body }) => {
        this.#isSignedIn = true;
        return { body: { redirectTo: body['returnTo'] ?? '/' } };
      })
      .on('POST /auth/logout', () => {
        this.#isSignedIn = false;
        return { status: 204 };
      })
      .on('POST /auth/logout-all', () => {
        this.#isSignedIn = false;
        return { status: 204 };
      })
      .on('GET /api/me', () =>
        this.#isSignedIn
          ? {
              body: {
                person: persons.mira,
                role: this.#role,
                board: null,
                sessionExpiresAt: new Date(Date.now() + 43_200_000).toISOString(),
                organization,
                preferences: this.#preferences,
              },
            }
          : problem(401, 'signed_out'),
      )
      .on('PATCH /api/me/preferences', ({ body }) => {
        this.#preferences = { ...this.#preferences, ...body };
        return { body: this.#preferences };
      })
      .on('GET /api/accounts', () => ({ body: { items: Object.values(persons), next: null } }))
      .on('GET /api/boards', () => ({ body: { items: [], next: null } }))
      .on('GET /api/teams', () => ({ body: { teams: [] } }))
      .on('GET /api/boards/*/access-requests', () => ({ body: { requests: [] } }))
      .on('GET /api/boards/*/preview', () => ({ body: { objects: notes } }))
      .on('GET /api/boards/*/access', () => ({
        body: accessList(),
      }))
      .on('PUT /api/boards/*/access/*', () => ({ status: 204 }))
      .on('DELETE /api/boards/*/access/*', () => ({ status: 204 }));
  }

  on(route: string, handler: Handler): this {
    this.#handlers.set(route, handler);
    return this;
  }

  /** The board visited last comes first. The answers are as the server would choose them. */
  boards(...items: Json[]): this {
    return this.on('GET /api/boards', ({ url }) => ({ body: pageOf(items, url.searchParams) }));
  }

  /** The person who is signed in has this role instead of owning everything. */
  signedInAs(role: 'admin' | 'member' | 'guest' | 'link_guest'): this {
    this.#role = role;
    return this;
  }

  /** What the person who is signed in has chosen earlier. */
  prefers(chosen: Partial<Record<keyof typeof preferences, unknown>>): this {
    Object.assign(this.#preferences, chosen);
    return this;
  }

  signedOut(): this {
    this.#isSignedIn = false;
    return this;
  }

  async start(): Promise<this> {
    await this.page.route(/\/(api|auth)\//, (route) => this.#answer(route));
    return this;
  }

  async #answer(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const isPicture = request.headers()['content-type']?.startsWith('image/') === true;
    const sent: unknown = isPicture ? undefined : request.postDataJSON();
    const body: Json = isRecord(sent) ? { ...sent } : {};
    this.requests.push({ method, path: url.pathname, body });
    const pattern = `${method} ${url.pathname.replaceAll(/[\da-f]{8}-[\da-f-]{27}/g, '*')}`;
    const answer = this.#handlers.get(pattern)?.({ body, url }) ?? problem(404, 'not_found');
    await route.fulfill({
      status: answer.status ?? 200,
      ...(answer.body !== undefined && { json: answer.body }),
    });
  }
}

export function problem(status: number, code: string): { status: number; body: Json } {
  return { status, body: { type: 'about:blank', status, code, requestId: id(9) } };
}
