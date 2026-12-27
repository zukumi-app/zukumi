import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { reportSchema, type BoardReports, type Id, type Report } from '@zukumi/model';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Reports } from './reports.ts';

@Controller('api/boards/:board/reports')
@UseGuards(SessionGuard)
export class ReportsController {
  constructor(@Inject(Reports) private readonly reports: Reports) {}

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
