import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { reportSchema, type BoardReports, type Report } from '@zukumi/model/service';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Reports } from './reports.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board/reports')
@UseGuards(SessionGuard)
export class ReportsController {
  private readonly reports: Reports;

  constructor(@Inject(Reports) reports: Reports) {
    this.reports = reports;
  }

  @Get()
  list(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<BoardReports> {
    return this.reports.list(board, session);
  }

  @Post()
  @HttpCode(204)
  async report(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(reportSchema)) reported: Report,
  ): Promise<void> {
    await this.reports.report(board, session, reported);
  }

  @Delete(':report')
  @HttpCode(204)
  async resolve(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('report', idPipe) report: Id,
  ): Promise<void> {
    await this.reports.resolve(board, session, report);
  }
}
