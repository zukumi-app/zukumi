import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * An address stays although the provider no longer names it, and may belong to somebody else by then.
 * So the account says when the provider has last confirmed it.
 */
export const confirmedAddress: Migration = {
  up: async (database) => {
    await sql`alter table account add column email_confirmed_at timestamptz`.execute(database);
    await admission.execute(database);
  },
};

const admission = sql`
  create or replace function admit_account(
    given_id uuid, given_issuer text, given_subject text, given_name text, is_named boolean,
    given_email text, is_email_refuted boolean, given_color text, given_admission text,
    given_role text, given_time timestamptz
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
      is_first_owner or given_admission = 'granted' or coalesce(known.role = 'owner', false)
      or (given_admission = 'open' and (
        known.id is not null
        or coalesce(lower(split_part(given_email, '@', -1)) = any(home.allowed_domains), false)
      ))
    ) then
      return;
    end if;
    next_role := case when known.blocked_at is null
      then role_after(known.role, is_first_owner, given_role) else known.role end;

    if known.id is null then
      insert into account (
        id, organization_id, issuer, subject, display_name, email, email_confirmed_at, color, role,
        created_at
      ) values (
        given_id, home.id, given_issuer, given_subject, given_name, given_email,
        case when given_email is not null then given_time end, given_color, next_role, given_time
      );
    else
      update account set
        display_name = case when is_named then given_name else display_name end,
        email = case when is_email_refuted then null else coalesce(given_email, email) end,
        email_confirmed_at = case
          when is_email_refuted then null
          when given_email is not null then given_time
          else email_confirmed_at
        end,
        role = next_role
      where id = known.id and blocked_at is null;
    end if;
    update organization set first_owner_email = null
    where id = home.id and first_owner_email is not null and exists (
      select from account where organization_id = home.id and role = 'owner'
    );
    return query select coalesce(known.id, given_id), known.role, next_role;
  end
  $$
`;
