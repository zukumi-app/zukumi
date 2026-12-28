import { Body, Controller, HttpCode, Logger, Post, UseGuards } from '@nestjs/common';
import { problemReportSchema, type ProblemReport } from '@zukumi/model/service';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Inject } from '../inject.ts';

/** Reports go to the log and nowhere else. They stay without person and board. */
@Controller('api/problems')
@UseGuards(SessionGuard)
export class ProblemsController {
  private readonly logger = new Logger(ProblemsController.name);

  private readonly limits: RequestLimits;

  constructor(@Inject(RequestLimits) limits: RequestLimits) {
    this.limits = limits;
  }

  @Post()
  @HttpCode(204)
  report(
    @CurrentSession() { person }: Session,
    @Body(new SchemaPipe(problemReportSchema)) { requestId, browser, version }: ProblemReport,
  ): void {
    if (!this.limits.problemReportsPerPerson.take(person.id)) {
      throw new ProblemException('rate_limited');
    }
    this.logger.warn('problem reported', { failedRequestId: requestId, browser, version });
  }
}
