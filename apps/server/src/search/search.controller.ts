import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { searchTextSchema, type SearchResults } from '@zukumi/model/service';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Search } from './search.ts';
import { Inject } from '../inject.ts';

@Controller('api/search')
@UseGuards(SessionGuard)
export class SearchController {
  private readonly search: Search;
  private readonly limits: RequestLimits;

  constructor(@Inject(Search) search: Search, @Inject(RequestLimits) limits: RequestLimits) {
    this.search = search;
    this.limits = limits;
  }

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
