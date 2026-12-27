import { sql } from 'kysely';
import type { Database } from './database.ts';

/**
 * Role of the running server. It reads and changes rows but owns nothing, so a flaw in the server
 * cannot change the structure or the rights. Migrations grant it what each table needs.
 */
export const applicationRole = 'zukumi_app';

/** Passwords change whenever the local stack creates new ones. */
export async function setRolePassword(
  database: Database,
  role: string,
  password: string,
): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    // Statements that change a role take no parameters.
    await sql`
      select set_config('zukumi.role', ${role}, true),
        set_config('zukumi.password', ${password}, true)
    `.execute(transaction);
    await sql`
      do $$ begin
        execute format(
          'alter role %I password %L',
          current_setting('zukumi.role'),
          current_setting('zukumi.password')
        );
      end $$
    `.execute(transaction);
  });
}
