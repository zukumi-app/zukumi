import { ConfigurationError } from '../config.ts';
import type { Database } from '../database/database.ts';
import { demoIssuer } from './demo-persons.ts';

/**
 * Everybody knows the demo people and their links, and one of them is an owner. So a database from trying
 * things out must never become one for real work.
 */
export async function refuseDemoPeople(database: Database): Promise<void> {
  const found = await database
    .selectFrom('account')
    .select('id')
    .where('issuer', '=', demoIssuer)
    .limit(1)
    .executeTakeFirst();
  if (found === undefined) return;
  throw new ConfigurationError(
    ['ZUKUMI_ENV', 'DATABASE_URL'],
    'The database contains demo people. The environment production needs one of its own',
  );
}
