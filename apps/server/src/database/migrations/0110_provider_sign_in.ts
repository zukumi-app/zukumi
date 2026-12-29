import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Signing in through a provider: what waits for its answer, and accounts that begin with it. */
export const providerSignIn: Migration = {
  up: async (database) => {
    await createAttempts(database);
    await sql`alter table organization add column first_owner_email text`.execute(database);
    await createRoleRule(database);
    await createAdmission(database);
    await grantAdmission(database);
  },
};

async function createAttempts(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table sign_in_attempt (
      state text primary key,
      browser_hash bytea not null,
      nonce text not null,
      code_verifier text not null,
      return_to text not null,
      expires_at timestamptz not null
    )
  `.execute(database);
  await sql`
    create index sign_in_attempt_by_expiry on sign_in_attempt (expires_at)
  `.execute(database);
  await sql`grant select, insert, delete on sign_in_attempt to zukumi_app`.execute(database);
  await sql`
    grant select (expires_at), delete on sign_in_attempt to zukumi_keeper
  `.execute(database);
}

/** What signing in makes of a role. No group at the provider ever touches an owner. */
async function createRoleRule(database: Kysely<unknown>): Promise<void> {
  await sql`
    create function role_after(former text, is_first_owner boolean, given text) returns text
    language sql immutable
    as $$
      select case
        when is_first_owner or former = 'owner' then 'owner'
        when given = 'admin' then 'admin'
        when given = 'member' and former = 'admin' then 'member'
        else coalesce(former, 'member')
      end
    $$
  `.execute(database);
}

/**
 * The role of the server may neither create accounts nor rename them. This function is the only way. It
 * makes somebody an owner as long as there is none, and otherwise only gives and takes the role of an
 * administrator. Returns nothing if the person may not sign in, and no former role for a new account. An
 * owner always may and stays one, so that nobody can shut everybody out at the provider.
 */
async function createAdmission(database: Kysely<unknown>): Promise<void> {
  await sql`
    create function admit_account(
      given_id uuid, given_issuer text, given_subject text, given_name text, given_email text,
      given_color text, given_admission text, given_role text, given_time timestamptz
    ) returns table (admitted uuid, former_role text, present_role text)
    language plpgsql security definer set search_path = public, pg_temp
    as $$
    declare
      home organization%rowtype;
      known account%rowtype;
      is_first_owner boolean;
      next_role text;
    begin
      -- One after the other, so that two people cannot both become the first owner.
      select * into home from organization order by id limit 1 for no key update;
      select * into known from account where issuer = given_issuer and subject = given_subject;
      is_first_owner := coalesce(lower(given_email) = lower(home.first_owner_email), false)
        and not exists (
          select from account where organization_id = home.id and role = 'owner'
        );
      if not (
        is_first_owner or given_admission = 'granted'
        or coalesce(lower(split_part(given_email, '@', -1)) = any(home.allowed_domains), false)
        or (known.id is not null and (given_admission = 'open' or known.role = 'owner'))
      ) then
        return;
      end if;
      next_role := case when known.blocked_at is null
        then role_after(known.role, is_first_owner, given_role) else known.role end;

      if known.id is null then
        insert into account (
          id, organization_id, issuer, subject, display_name, email, color, role, created_at
        ) values (
          given_id, home.id, given_issuer, given_subject, given_name, given_email, given_color,
          next_role, given_time
        );
      else
        update account set display_name = given_name, email = given_email, role = next_role
        where id = known.id and blocked_at is null;
      end if;
      update organization set first_owner_email = null
      where id = home.id and first_owner_email is not null and exists (
        select from account where organization_id = home.id and role = 'owner'
      );
      return query select coalesce(known.id, given_id), known.role, next_role;
    end
    $$
  `.execute(database);
}

async function grantAdmission(database: Kysely<unknown>): Promise<void> {
  const signature = sql.raw(
    'admit_account(uuid, text, text, text, text, text, text, text, timestamptz)',
  );
  await sql`revoke all on function ${signature} from public`.execute(database);
  await sql`grant execute on function ${signature} to zukumi_app`.execute(database);
}
