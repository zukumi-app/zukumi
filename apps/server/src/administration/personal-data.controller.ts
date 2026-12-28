import { Controller, Get, Header, Param, UseGuards } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { AdministratorGuard } from './administrator.guard.ts';
import { PersonalDataExport, type PersonalDataFile } from './personal-data-export.ts';
import { Inject } from '../inject.ts';

const asFile = ['content-disposition', 'attachment; filename="zukumi-data.json"'] as const;

@Controller('api')
@UseGuards(SessionGuard)
export class PersonalDataController {
  private readonly personalData: PersonalDataExport;
  private readonly limits: RequestLimits;

  constructor(
    @Inject(PersonalDataExport) personalData: PersonalDataExport,
    @Inject(RequestLimits) limits: RequestLimits,
  ) {
    this.personalData = personalData;
    this.limits = limits;
  }

  @Get('me/data')
  @Header(...asFile)
  async own(@CurrentSession() { person }: Session): Promise<PersonalDataFile> {
    this.count(person.id);
    return this.personalData.forPerson(person.id);
  }

  @Get('organization/accounts/:account/data')
  @UseGuards(AdministratorGuard)
  @Header(...asFile)
  async onBehalf(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
  ): Promise<PersonalDataFile> {
    this.count(session.person.id);
    return this.personalData.forAdministration(session, account);
  }

  /** Looks through all boards, which must not happen too often. */
  private count(person: Id): void {
    if (!this.limits.dataExportsPerPerson.take(person)) throw new ProblemException('rate_limited');
  }
}
