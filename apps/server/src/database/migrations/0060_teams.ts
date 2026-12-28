import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

const applicationGrants = {
  team: 'select, insert, update, delete',
  team_member: 'select, insert, update, delete',
  project: 'select, insert, update, delete',
  project_access: 'select, insert, update, delete',
} as const;

export const teams: Migration = {
  up: async (database) => {
    await createTeams(database);
    await createProjects(database);
    await openBoards(database);
    for (const [table, rights] of Object.entries(applicationGrants)) {
      await sql`grant ${sql.raw(rights)} on ${sql.table(table)} to zukumi_app`.execute(database);
    }
  },
};

async function createTeams(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table team (
      id uuid primary key,
      organization_id uuid not null references organization,
      name text not null check (char_length(name) between 1 and 60),
      color text not null,
      sign text not null,
      created_at timestamptz not null
    )
  `.execute(database);
  await sql`create index team_by_organization on team (organization_id)`.execute(database);

  await sql`
    create table team_member (
      team_id uuid not null references team on delete cascade,
      account_id uuid not null references account on delete cascade,
      role text not null check (role in ('owner', 'admin', 'member', 'guest')),
      primary key (team_id, account_id)
    )
  `.execute(database);
  await sql`create index team_member_by_account on team_member (account_id)`.execute(database);
}

async function createProjects(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table project (
      id uuid primary key,
      team_id uuid not null references team on delete cascade,
      name text not null check (char_length(name) between 1 and 60),
      unique (id, team_id)
    )
  `.execute(database);
  await sql`create index project_by_team on project (team_id)`.execute(database);

  await sql`
    create table project_access (
      project_id uuid not null references project on delete cascade,
      account_id uuid not null references account on delete cascade,
      access_right text not null
        check (access_right in ('none', 'view', 'comment', 'edit', 'full')),
      primary key (project_id, account_id)
    )
  `.execute(database);
  await sql`
    create index project_access_by_account on project_access (account_id)
  `.execute(database);
}

async function openBoards(database: Kysely<unknown>): Promise<void> {
  // A board belongs to either a person or a team. Only personal boards disappear with an account, so
  // whoever has created the board of a team is no more than an id.
  await sql`
    alter table board
      alter column owner_id drop not null,
      add column team_id uuid references team,
      add column project_id uuid,
      add column member_default text
        check (member_default in ('none', 'view', 'comment', 'edit', 'full')),
      add column created_by uuid,
      add foreign key (project_id, team_id) references project (id, team_id)
        on delete set null (project_id),
      add check (num_nonnulls(owner_id, team_id) = 1),
      add check (num_nulls(team_id, member_default) in (0, 2)),
      add check (project_id is null or team_id is not null)
  `.execute(database);
  await sql`update board set created_by = owner_id`.execute(database);
  await sql`
    alter table board
      alter column created_by set not null,
      drop constraint board_owner_id_creation_key_key,
      add unique (created_by, creation_key)
  `.execute(database);
  await sql`create index board_by_owner on board (owner_id)`.execute(database);
  await sql`create index board_by_team on board (team_id, project_id)`.execute(database);

  await sql`
    alter table board_access
      drop constraint board_access_access_right_check,
      add check (access_right in ('none', 'view', 'comment', 'edit', 'full'))
  `.execute(database);
}
