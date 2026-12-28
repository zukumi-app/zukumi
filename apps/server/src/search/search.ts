import { Injectable } from '@nestjs/common';
import { excerptAround, foldText, isGuest, limits, type Id } from '@zukumi/model';
import {
  shortestContentSearch,
  type SearchResultHit,
  type SearchResults,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import type { Session } from '../identity/sessions.ts';
import { chosenLook } from '../teams/team-look.ts';
import { DATABASE } from '../tokens.ts';
import { Boards } from '../workspace/boards.ts';
import { findableTexts, likePattern } from './board-texts.ts';
import { Inject } from '../inject.ts';

const hitsPerBoard = 5;

/** Finds text on all boards the person may read, and teams and projects of the person. */
@Injectable()
export class Search {
  private readonly database: Database;
  private readonly boards: Boards;

  constructor(@Inject(DATABASE) database: Database, @Inject(Boards) boards: Boards) {
    this.database = database;
    this.boards = boards;
  }

  /** Boards come in the order of the overview, so that the most familiar ones are first. */
  async find(session: Session, text: string, cursor: string | undefined): Promise<SearchResults> {
    const { folded } = foldText(text);
    // Only signs that disappear without case and accents.
    if (folded === '') return { boards: [], teams: [], projects: [], next: null };
    const isNameOnly = folded.length < shortestContentSearch;
    const { items, next } = await this.boards.list(
      session.person.id,
      { contains: { folded, isNameOnly } },
      cursor,
    );
    const hits = await this.hitsOn(
      items.map(({ id }) => id),
      text,
      folded,
      isNameOnly,
    );
    const boards = items.map((board) => {
      const all = hits.get(board.id) ?? [];
      return { board, hits: all.slice(0, hitsPerBoard), hasMoreHits: all.length > hitsPerBoard };
    });
    // Further pages only bring more boards.
    if (cursor !== undefined) return { boards, teams: [], projects: [], next };
    return { boards, ...(await this.teamsOf(session, folded)), next };
  }

  /**
   * The name first, and only some of the others, because the board itself can show all of them. One more
   * than wanted tells that there are more.
   */
  private async hitsOn(
    boards: readonly Id[],
    text: string,
    folded: string,
    isNameOnly: boolean,
  ): Promise<Map<Id, SearchResultHit[]>> {
    const hits = new Map<Id, SearchResultHit[]>();
    if (boards.length === 0) return hits;
    const rows = await this.database
      .selectFrom(
        findableTexts(this.database)
          .select([
            'board_text.board_id as board',
            'board_text.source',
            'board_text.source_id as target',
            'board_text.text',
            sql<number>`row_number() over (
              partition by board_text.board_id
              order by board_text.source <> 'name', board_text.source_id
            )`.as('position'),
          ])
          .where('board_text.board_id', 'in', boards)
          .where('board_text.folded', 'like', likePattern(folded))
          .$if(isNameOnly, (texts) => texts.where('board_text.source', '=', 'name'))
          .as('hit'),
      )
      .selectAll()
      .where('hit.position', '<=', hitsPerBoard + 1)
      .orderBy('hit.board')
      .orderBy('hit.position')
      .execute();
    for (const { board, source, target, text: found } of rows) {
      const excerpt = excerptAround(found, text, limits.excerptCharacters);
      if (excerpt === null) continue;
      const hit = { type: source, target: source === 'name' ? null : target, text: excerpt };
      hits.set(board, [...(hits.get(board) ?? []), hit]);
    }
    return hits;
  }

  /**
   * There are few enough of them to compare the names here. Guests of the organization do not get to
   * see the projects of a team.
   */
  private async teamsOf(
    { person, organization, role }: Session,
    folded: string,
  ): Promise<Pick<SearchResults, 'teams' | 'projects'>> {
    const teams = await this.database
      .selectFrom('team')
      .innerJoin('team_member as member', 'member.team_id', 'team.id')
      .leftJoin('team_logo as logo', 'logo.team_id', 'team.id')
      .select([
        'team.id',
        'team.name',
        'team.color',
        'team.sign',
        'team.icon',
        'logo.id as logo',
        'member.role',
      ])
      .where('member.account_id', '=', person.id)
      .where('team.organization_id', '=', organization)
      .orderBy(inNameOrder('team.name'))
      .orderBy('team.id')
      .execute();
    const projects = isGuest(role) ? [] : await this.projectsOf(person.id);
    const matches = ({ name }: { readonly name: string }): boolean =>
      foldText(name).folded.includes(folded);
    return {
      teams: teams
        .filter(matches)
        .map(({ icon, logo, ...team }) => ({ ...team, ...chosenLook({ icon, logo }) })),
      projects: projects.filter(matches).map(({ id, name, teamId, teamName }) => ({
        id,
        name,
        team: { id: teamId, name: teamName },
      })),
    };
  }

  private projectsOf(person: Id) {
    return this.database
      .selectFrom('project')
      .innerJoin('team', 'team.id', 'project.team_id')
      .innerJoin('team_member as member', 'member.team_id', 'team.id')
      .select(['project.id', 'project.name', 'team.id as teamId', 'team.name as teamName'])
      .where('member.account_id', '=', person)
      .orderBy(inNameOrder('project.name'))
      .orderBy('project.id')
      .execute();
  }
}
