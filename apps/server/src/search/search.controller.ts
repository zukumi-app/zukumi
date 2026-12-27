import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { searchTextSchema, type SearchResults } from '@zukumi/model';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Search } from './search.ts';

@Controller('api/search')
@UseGuards(SessionGuard)
export class SearchController {
  constructor(
    @Inject(Search) private readonly search: Search,
    @Inject(RequestLimits) private readonly limits: RequestLimits,
  ) {}

  @Get()
  async find(
    @CurrentSession() session: Session,
    @Query('text', new SchemaPipe(searchTextSchema)) text: string,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<SearchResults> {
    if (!this.limits.searchesPerPerson.take(session.person.id)) {
      throw new ProblemException('rate_limited');
    }
    return this.search.find(session, text, cursor);
  }
}
