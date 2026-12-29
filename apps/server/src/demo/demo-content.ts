import { randomUUID } from 'node:crypto';
import { limits, type Id, type Language, type Right } from '@zukumi/model';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { applySubmissions } from '../document/apply-submissions.ts';
import { writableObjects } from '../copies/writable-objects.ts';
import { saveChanges, saveSnapshot } from '../document/document-store.ts';
import { demoId, demoIssuer, demoPersons, roleOf } from '../identity/demo-persons.ts';
import { demoPortraits } from '../identity/demo-portraits.ts';
import { replaceSteps } from '../workshop/workshop-store.ts';
import { demoAreaBoards } from './demo-areas.ts';
import { demoBoard, demoLanguages, demoSteps } from './demo-board.ts';

const organization = demoId('organization');
/** Enough for one organization per test that runs at the same time, besides the first one. */
const testOrganizations = 15;
const owner = 'mira';

/** Entries at the demo boards. The owner needs none. */
const demoAccess: Readonly<Record<string, Exclude<Right, 'none'>>> = {
  jonas: 'edit',
  aylin: 'edit',
  lotte: 'comment',
  emil: 'view',
};

/** Creates what is missing and never changes what is there. Returns the languages of new boards. */
export async function createDemoContent(database: Database, clock: Clock): Promise<Language[]> {
  return database.transaction().execute(async (transaction) => {
    await createPeople(transaction, clock);
    const created: Language[] = [];
    for (const language of demoLanguages) {
      if (await createBoard(transaction, clock, language)) created.push(language);
    }
    return created;
  });
}

/** Gives each demo person the picture drawn for them. A former drawing makes room. */
export async function createDemoPortraits(database: Database): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    for (const { id, account, type, bytes, checksum } of demoPortraits) {
      await transaction
        .deleteFrom('account_picture')
        .where('account_id', '=', account)
        .where('id', '!=', id)
        .execute();
      await transaction
        .insertInto('account_picture')
        .values({ id, account_id: account, type, bytes: bytes.length, sha256: checksum })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }
  });
}

/** Adds a filled board for each part of the application, and never changes one that is there. */
export async function createDemoAreas(database: Database, clock: Clock): Promise<number> {
  return database.transaction().execute(async (transaction) => {
    let created = 0;
    for (const language of demoLanguages) {
      for (const { area, name, objects, steps } of demoAreaBoards(language, accountOf)) {
        const board = demoId(`board/${language}/${area}`);
        const epoch = await insertDemoBoard(transaction, board, { name, language });
        if (epoch === null) continue;
        const written = await writableObjects(objects);
        const state = { epoch, seq: 1, objects: new Map(written.map((each) => [each.id, each])) };
        await transaction.updateTable('board').set({ seq: 1 }).where('id', '=', board).execute();
        await saveSnapshot(transaction, board, state, clock.now());
        await replaceSteps(transaction, board, steps);
        created += 1;
      }
    }
    return created;
  });
}

/** The same people in organizations of their own. Their number is part of their key, as in "mira-1". */
export async function createTestPeople(database: Database, clock: Clock): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    for (let number = 1; number <= testOrganizations; number += 1) {
      await createPeople(transaction, clock, `-${String(number)}`);
    }
  });
}

async function createPeople(
  transaction: DatabaseTransaction,
  clock: Clock,
  suffix = '',
): Promise<void> {
  const home = demoId(`organization${suffix}`);
  await transaction
    .insertInto('organization')
    .values({ id: home, name: 'Leihwerk Lindenau', default_language: 'en' })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await transaction
    .insertInto('account')
    .values(
      demoPersons.map((person) => ({
        id: demoId(`account/${person.key}${suffix}`),
        organization_id: home,
        issuer: demoIssuer,
        subject: person.key + suffix,
        display_name: person.name,
        color: person.color,
        role: roleOf(person),
        email: `${person.key}${suffix}@example.org`,
        created_at: clock.now(),
      })),
    )
    .onConflict((conflict) =>
      // Accounts from before there were addresses get theirs.
      conflict
        .column('id')
        .doUpdateSet((builder) => ({ email: builder.ref('excluded.email') }))
        .where('account.email', 'is', null),
    )
    .execute();
}

async function createBoard(
  transaction: DatabaseTransaction,
  clock: Clock,
  language: Language,
): Promise<boolean> {
  const content = demoBoard(language);
  const board = demoId(`board/${language}`);
  const epoch = await insertDemoBoard(transaction, board, { name: content.name, language });
  if (epoch === null) return false;

  const steps = demoSteps(content, owner);
  const { changes, results } = applySubmissions(
    { epoch, seq: 0, objects: new Map() },
    steps.map(({ by, operations }) => ({
      actor: accountOf(by),
      transactions: [{ id: randomUUID(), operations: [...operations] }],
    })),
    {
      rights: new Map(steps.map(({ by }) => [accountOf(by), 'edit'])),
      saved: new Map(),
      deleted: new Map(),
      rulesFor: () => [],
      media: new Set(),
      accounts: new Set(),
      removedTexts: new Map(),
      objectLimit: limits.objectsPerBoard,
    },
  );
  if (results.flat().some(({ status }) => status === 'rejected')) {
    throw new Error('The demo content does not match the schemas');
  }
  await saveChanges(transaction, board, changes, clock.now());
  return true;
}

/**
 * With its entries for the demo persons. Returns its epoch, or `null` if it is there already or was
 * deleted for good.
 */
async function insertDemoBoard(
  transaction: DatabaseTransaction,
  board: Id,
  { name, language }: { readonly name: string; readonly language: Language },
): Promise<Id | null> {
  const erased = await transaction
    .selectFrom('deletion_order')
    .select('id')
    .where('kind', '=', 'board')
    .where('target', '=', board)
    .limit(1)
    .executeTakeFirst();
  if (erased !== undefined) return null;
  const epoch = randomUUID();
  const created = await transaction
    .insertInto('board')
    .values({
      id: board,
      organization_id: organization,
      owner_id: accountOf(owner),
      created_by: accountOf(owner),
      name,
      language,
      epoch,
      creation_key: board,
      // The contents show people in charge.
      allows_assigning: true,
    })
    .onConflict((conflict) => conflict.doNothing())
    .returning('id')
    .executeTakeFirst();
  if (created === undefined) return null;
  await transaction
    .insertInto('board_access')
    .values(
      Object.entries(demoAccess).map(([key, right]) => ({
        board_id: board,
        account_id: accountOf(key),
        access_right: right,
      })),
    )
    .execute();
  return epoch;
}

function accountOf(key: string): Id {
  const person = demoPersons.find((candidate) => candidate.key === key);
  if (person === undefined) throw new Error('The demo content names an unknown person');
  return person.id;
}
