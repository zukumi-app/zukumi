import { expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { prepareOrganization } from '../src/identity/prepare-organization.ts';
import { createMigratedDatabase } from './database.ts';
import { createDemoDatabase } from './support/server.ts';

function organizations(of: Database): Promise<{ name: string; firstOwner: string | null }[]> {
  return of
    .selectFrom('organization')
    .select(['name', 'first_owner_email as firstOwner'])
    .execute();
}

it('VWC-08 AK3: with a new installation started twice should have one organization and the later address', async () => {
  const database = connect(await createMigratedDatabase());
  await prepareOrganization(database, 'mira@example.org');

  const hasOwner = await prepareOrganization(database, 'jonas@example.org');

  const found = await organizations(database);
  await database.destroy();
  expect(hasOwner).toBe(false);
  expect(found).toEqual([{ name: 'Zukumi', firstOwner: 'jonas@example.org' }]);
});

it('VWC-08 AK3: with an owner already there should name nobody', async () => {
  const demo = connect(await createDemoDatabase());

  const hasOwner = await prepareOrganization(demo, 'jonas@example.org');

  const found = await organizations(demo);
  await demo.destroy();
  expect(hasOwner).toBe(true);
  expect(found).toEqual([{ name: 'Leihwerk Lindenau', firstOwner: null }]);
});
