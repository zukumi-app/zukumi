import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  completeObject,
  copyObjects,
  idSchema,
  isGuest,
  layerOrder,
  limits,
  standaloneCopies,
  withContent,
  withoutHidden,
  withoutPeople,
  type BoardObject,
  type Id,
  type Role,
} from '@zukumi/model';
import type {
  AgendaStep,
  InsertedTemplate,
  OwnTemplate,
  Page,
  TemplateAudience,
  TemplateSave,
} from '@zukumi/model/service';
import type { Expression, ExpressionBuilder, SqlBool } from 'kysely';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import { copiedAgenda } from '../copies/copied-agenda.ts';
import { InTurn } from '../copies/in-turn.ts';
import type { Database, Tables } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { isAdministrator } from '../identity/roles.ts';
import type { Session } from '../identity/sessions.ts';
import { type AddPictures, Media } from '../media/media.ts';
import { hasAnonymous } from '../object-info/record-marks.ts';
import { refuseDuringRound } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { hiddenFor } from '../withheld/withheld-store.ts';
import { openStepsOf } from '../workshop/withheld-steps.ts';
import { TemplateInsertion } from './template-insertion.ts';
import { needsOf } from '../needs.ts';

const positionSchema = z.object({ name: z.string(), id: idSchema });

interface Content {
  readonly objects: readonly BoardObject[];
  readonly steps: readonly AgendaStep[];
}

interface OwnTemplatesNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly documents: Documents;
  readonly media: Media;
  readonly insertion: TemplateInsertion;
  readonly auditLog: AuditLog;
}
export const ownTemplatesNeeds = needsOf<OwnTemplatesNeeds>('OwnTemplates', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  documents: Documents,
  media: Media,
  insertion: TemplateInsertion,
  auditLog: AuditLog,
});

/** Templates people have saved from their boards. Guests neither make nor see them. */
@Injectable()
export class OwnTemplates {
  private readonly turns = new InTurn();

  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly media: Media;
  private readonly insertion: TemplateInsertion;
  private readonly auditLog: AuditLog;

  constructor(
    @ownTemplatesNeeds.injected
    { database, clock, access, documents, media, insertion, auditLog }: OwnTemplatesNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
    this.media = media;
    this.insertion = insertion;
    this.auditLog = auditLog;
  }

  /** Those of the person, of their teams and of the organization, by name. */
  async list(session: Session, cursor: string | undefined): Promise<Page<OwnTemplate>> {
    const after = decodeCursor(positionSchema, cursor);
    const rows = await this.visibleTo(session)
      .$if(after !== null, (query) =>
        query.where((where) =>
          where.or([
            where('template.name', '>', after?.name ?? ''),
            where.and([
              where('template.name', '=', after?.name ?? ''),
              where('template.id', '>', after?.id ?? ''),
            ]),
          ]),
        ),
      )
      .orderBy('template.name')
      .orderBy('template.id')
      .limit(limits.templatesPerPage + 1)
      .execute();
    return toPage(
      rows,
      limits.templatesPerPage,
      (row) => describe(row, session),
      ({ name, id }) => ({ name, id }),
    );
  }

  /**
   * Takes nothing along that says who has worked on the board or what is hidden there. Repeated with
   * the same key, it only answers once more.
   */
  save(session: Session, key: Id, wanted: TemplateSave): Promise<OwnTemplate> {
    return this.turns.during(session.person.id, () => this.saveNext(session, key, wanted));
  }

  private async saveNext(
    session: Session,
    key: Id,
    { board, frame, name, audience }: TemplateSave,
  ): Promise<OwnTemplate> {
    const { person, role, organization } = session;
    if (isGuest(role)) throw new ProblemException('forbidden');
    const earlier = await this.savedBefore(session, key);
    if (earlier !== null) return earlier;
    await this.access.requireLasting(board, person.id, 'save_template');
    await requireSayOver(this.database, session, audience);
    await this.requireRoomFor(session, audience);

    const { objects, steps } = await this.contentOf(board, frame);
    const copy = copyObjects(objects, { newId: randomUUID, people: 'left_out' });
    if (copy.objects.length === 0) throw new ProblemException('invalid_request');
    const id = randomUUID();
    const preview = previewOf(copy.objects);
    const create = (addImages: AddPictures) =>
      this.access.change(board, person.id, 'save_template', async (transaction) => {
        await this.access.requireLasting(board, person.id, 'save_template', transaction);
        // Copying the pictures takes a while, and the right may have gone meanwhile.
        await requireSayOver(transaction, session, audience);
        const saved = await transaction
          .insertInto('template')
          .values({
            id,
            organization_id: organization,
            owner_id: audience.type === 'personal' ? person.id : null,
            team_id: audience.type === 'team' ? audience.team : null,
            created_by: person.id,
            creation_key: key,
            created_at: this.clock.now(),
            name,
            objects: JSON.stringify(copy.objects),
            preview: JSON.stringify(preview),
            steps: JSON.stringify(copiedAgenda(steps, copy.ids)),
            has_anonymous: await hasAnonymous(transaction, board, objects),
          })
          .onConflict((conflict) => conflict.columns(['created_by', 'creation_key']).doNothing())
          .returning('id')
          .executeTakeFirst();
        if (saved === undefined) return null;
        await addImages(transaction);
        return id;
      });
    await this.media.copyToTemplate(board, id, copy.images, create);
    // On another instance, a request with the same key may have been faster.
    const template = await this.savedBefore(session, key);
    if (template === null) throw new ProblemException('not_found');
    return template;
  }

  async delete(session: Session, template: Id): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      const current = { ...session, role: await currentRole(transaction, session) };
      const row = await this.visibleTo(current, transaction)
        .where('template.id', '=', template)
        .executeTakeFirst();
      if (row === undefined) throw new ProblemException('not_found');
      if (!mayDelete(row, current)) throw new ProblemException('forbidden');
      const gone = await transaction
        .deleteFrom('template')
        .where('id', '=', template)
        .returning('team_id as team')
        .executeTakeFirst();
      // Nobody else could use a personal one.
      if (gone === undefined || row.owner !== null) return;
      await this.auditLog.record(transaction, {
        actor: session.person.id,
        action: 'template.deleted',
        target:
          gone.team === null
            ? { type: 'organization', id: session.organization }
            : { type: 'team', id: gone.team },
        before: { type: 'template', id: template },
      });
    });
  }

  async insert(board: Id, session: Session, key: Id, template: Id): Promise<InsertedTemplate> {
    // Whoever may not change the board does not learn whether there is such a template.
    await this.access.require(board, session.person.id, 'edit_objects');
    if (isGuest(session.role)) throw new ProblemException('forbidden');
    const row = await this.visibleTo(session)
      .select(['template.objects', 'template.steps', 'template.has_anonymous'])
      .where('template.id', '=', template)
      .executeTakeFirst();
    if (row === undefined) throw new ProblemException('not_found');
    const content = {
      objects: row.objects.map(completeObject),
      steps: row.steps,
      hasAnonymous: row.has_anonymous,
    };
    return this.insertion.insert(board, session, {
      key,
      contentIn: () => content,
      withImages: (insert, images) => this.media.copyFromTemplate(template, board, images, insert),
    });
  }

  private async contentOf(board: Id, frame: Id | null): Promise<Content> {
    const all = await this.documents.read(board, ({ objects }) => [...objects.values()]);
    // Asked after reading, so that nothing is taken along that was hidden in between.
    await refuseDuringRound(this.database, board, this.clock.now());
    const visible = withoutHidden(all, await hiddenFor(this.database, board, all));
    const steps = await openStepsOf(this.database, board);
    if (frame === null) return { objects: visible, steps };
    if (visible.find(({ id }) => id === frame)?.kind !== 'frame') {
      throw new ProblemException('not_found');
    }
    const known = new Map(visible.map((object) => [object.id, object]));
    const within = withContent([frame], {
      size: known.size,
      get: (id) => known.get(id),
      ids: () => known.keys(),
    });
    return {
      objects: visible.filter(({ id }) => within.has(id)),
      steps: steps.filter((step) => step.frame !== null && within.has(step.frame)),
    };
  }

  private async requireRoomFor(session: Session, audience: TemplateAudience): Promise<void> {
    const { person, organization } = session;
    // Two requests at the same moment can exceed the limit by one, which does no harm.
    const { count } = await this.database
      .selectFrom('template')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('organization_id', '=', organization)
      .where((where) =>
        audience.type === 'personal'
          ? where('owner_id', '=', person.id)
          : where.and([
              where('owner_id', 'is', null),
              audience.type === 'team'
                ? where('team_id', '=', audience.team)
                : where('team_id', 'is', null),
            ]),
      )
      .executeTakeFirstOrThrow();
    if (count >= limits.templatesPerAudience) throw new ProblemException('too_many_templates');
  }

  private async savedBefore(session: Session, key: Id): Promise<OwnTemplate | null> {
    const row = await this.visibleTo(session)
      .where('template.created_by', '=', session.person.id)
      .where('template.creation_key', '=', key)
      .executeTakeFirst();
    return row === undefined ? null : describe(row, session);
  }

  private visibleTo({ person, role, organization }: Session, database: Database = this.database) {
    return database
      .selectFrom('template')
      .leftJoin('team', 'team.id', 'template.team_id')
      .leftJoin('team_member as member', (join) =>
        join
          .onRef('member.team_id', '=', 'template.team_id')
          .on('member.account_id', '=', person.id),
      )
      .select([
        'template.id',
        'template.name',
        'template.owner_id as owner',
        'template.created_by as creator',
        'template.preview',
        'team.name as team',
        'member.role as teamRole',
      ])
      .where('template.organization_id', '=', organization)
      .where((where) => (isGuest(role) ? where.lit(false) : isFor(where, person.id)));
  }
}

/** The topmost objects, which can be shown without the others. */
function previewOf(objects: readonly BoardObject[]): BoardObject[] {
  const known = new Map(objects.map((object) => [object.id, object]));
  const shown = layerOrder(objects).slice(-limits.previewObjects);
  return standaloneCopies(shown, (object) => known.get(object));
}

/** The role right now, whatever the session says. */
async function currentRole(database: Database, { person }: Session): Promise<Role> {
  const account = await database
    .selectFrom('account')
    .select('role')
    .where('id', '=', person.id)
    .where('blocked_at', 'is', null)
    .executeTakeFirst();
  if (account === undefined) throw new ProblemException('forbidden');
  return account.role;
}

/** Whether the person may give templates to these people right now, whatever the session says. */
async function requireSayOver(
  database: Database,
  session: Session,
  audience: TemplateAudience,
): Promise<void> {
  const { person } = session;
  const role = await currentRole(database, session);
  const isRefused = audience.type === 'organization' ? !isAdministrator(role) : isGuest(role);
  if (isRefused) throw new ProblemException('forbidden');
  if (audience.type !== 'team') return;
  const member = await database
    .selectFrom('team')
    .innerJoin('team_member as member', 'member.team_id', 'team.id')
    .select('member.role')
    .where('team.id', '=', audience.team)
    .where('member.account_id', '=', person.id)
    // The team must not disappear before the template is in it. Whoever changes its members goes on.
    .forKeyShare('team')
    .executeTakeFirst();
  if (member === undefined) throw new ProblemException('not_found');
  if (member.role === 'guest') throw new ProblemException('forbidden');
}

type VisibleTables = Tables & {
  readonly member: { readonly role: Tables['team_member']['role'] | null };
};

function isFor(
  where: ExpressionBuilder<VisibleTables, 'template' | 'member'>,
  person: Id,
): Expression<SqlBool> {
  return where.or([
    where('template.owner_id', '=', person),
    where('member.role', 'in', ['owner', 'admin', 'member']),
    where.and([where('template.owner_id', 'is', null), where('template.team_id', 'is', null)]),
  ]);
}

interface VisibleTemplate {
  readonly id: Id;
  readonly name: string;
  readonly owner: Id | null;
  readonly creator: Id;
  readonly preview: BoardObject[];
  readonly team: string | null;
  readonly teamRole: string | null;
}

function describe(row: VisibleTemplate, session: Session): OwnTemplate {
  return {
    id: row.id,
    name: row.name,
    audience:
      row.team === null
        ? { type: row.owner === null ? 'organization' : 'personal' }
        : { type: 'team', name: row.team },
    mayDelete: mayDelete(row, session),
    objects: row.preview.map((object) => withoutPeople(completeObject(object))),
  };
}

function mayDelete(
  { creator, owner, team, teamRole }: VisibleTemplate,
  { person, role }: Session,
): boolean {
  if (creator === person.id || owner === person.id) return true;
  return team === null ? isAdministrator(role) : teamRole === 'owner' || teamRole === 'admin';
}
