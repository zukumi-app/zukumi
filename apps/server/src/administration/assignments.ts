import { withoutHidden, type BoardObject, type Id, type ObjectKind } from '@zukumi/model';
import { assigneeProperty } from '@zukumi/model/service';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { readBoard } from '../document/document-store.ts';
import { versionWithObjects } from '../history/version-store.ts';
import { hiddenFor } from '../withheld/withheld-store.ts';
import { objectsNaming } from './named-objects.ts';

/** Each holds all objects of its board, which can be thousands. */
const VERSIONS_AT_ONCE = 10;

/** With the own figure. */
const properties = ['assignee', 'person'];

type Assignment = {
  readonly board: Id;
  readonly id: Id;
  readonly kind: ObjectKind;
  /** The person was taken off, and only their id is left. */
  readonly isRemoved: boolean;
} & ({ readonly isDeleted: boolean } | { readonly isOnlyInVersion: true });

/**
 * What the person takes care of or has been taken off, on boards, among deleted objects and in
 * versions, each object once. Hidden contents are missing, because they would show that they exist.
 * Needs a transaction that sees one moment only.
 */
export async function assignmentsOf(database: Database, person: Id): Promise<Assignment[]> {
  const named = await objectsNaming(database, person, properties);
  const current = named.map(({ board, object, isDeleted }) => ({
    ...describe(board, object, person),
    isDeleted,
  }));
  const known = new Set(current.map(({ id }) => id));
  const earlier = await onlyInVersions(database, person, known);
  return [...current, ...earlier].toSorted((one, other) => one.kind.localeCompare(other.kind));
}

function describe(board: Id, { id, kind, props }: BoardObject, person: Id) {
  const values = new Map<string, unknown>(Object.entries(props));
  const isNamed = properties.some((name) => values.get(name) === person);
  const isRemoved = !isNamed && values.get(assigneeProperty(person)) === null;
  return { board, id, kind, isRemoved };
}

/** The newest version decides. Loads one version at a time, and only those with something new. */
async function onlyInVersions(
  database: Database,
  person: Id,
  known: ReadonlySet<Id>,
): Promise<Assignment[]> {
  const found = new Map<Id, Assignment>();
  const held = new Map<Id, (object: Id) => boolean>();
  for await (const { id, board, objects } of versionsNaming(database, person)) {
    const wanted = new Set(objects.filter((object) => !known.has(object) && !found.has(object)));
    if (wanted.size === 0) continue;
    const isHeld = held.get(board) ?? (await heldOn(database, board));
    held.set(board, isHeld);
    for (const object of await shownIn(database, { id, board }, isHeld)) {
      if (!wanted.has(object.id)) continue;
      found.set(object.id, { ...describe(board, object, person), isOnlyInVersion: true });
    }
  }
  return [...found.values()];
}

/** What people who may see the version find in it right now. */
async function shownIn(
  database: Database,
  { id, board }: { readonly id: Id; readonly board: Id },
  isHeld: (object: Id) => boolean,
): Promise<BoardObject[]> {
  const version = await versionWithObjects(database, board, id);
  if (version === null) return [];
  const { objects } = version;
  const held = objects.filter((object) => isHeld(object.id)).map((object) => object.id);
  return withoutHidden(objects, new Set([...(await hiddenFor(database, board, objects)), ...held]));
}

/** Nobody may see yet what is still held back after it was shown. */
async function heldOn(database: Database, board: Id): Promise<(object: Id) => boolean> {
  const loaded = await readBoard(database, board);
  const now = new Date();
  return (object) => loaded?.held.holds(object, now) ?? false;
}

interface VersionNaming {
  readonly id: Id;
  readonly board: Id;
  readonly objects: readonly Id[];
}

/** The newest of each board first. Asks for a few at a time, because no statement may take long. */
async function* versionsNaming(database: Database, person: Id): AsyncGenerator<VersionNaming> {
  const versions = await database
    .selectFrom('board_version')
    .select(['id', 'board_id as board'])
    .orderBy('board_id')
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .execute();
  for (const some of Map.groupBy(versions, ({ board }) => board).values()) {
    for (let start = 0; start < some.length; start += VERSIONS_AT_ONCE) {
      const group = some.slice(start, start + VERSIONS_AT_ONCE).map(({ id }) => id);
      yield* await namingAmong(database, person, group);
    }
  }
}

async function namingAmong(
  database: Database,
  person: Id,
  versions: readonly Id[],
): Promise<VersionNaming[]> {
  const { rows } = await sql<VersionNaming>`
    select version.id, version.board_id as board, array_agg(object ->> 'id') as objects
    from board_version as version, jsonb_array_elements(version.objects) as object
    where version.id = any(${versions}::uuid[]) and (
      exists (
        select from unnest(${properties}::text[]) as name
        where object -> 'props' ->> name = ${person}
      ) or jsonb_exists(object -> 'props', ${assigneeProperty(person)}::text)
    )
    group by version.id, version.board_id, version.created_at
    order by version.created_at desc, version.id
  `.execute(database);
  return rows;
}
