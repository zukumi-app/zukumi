import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { ObjectInfo } from '@zukumi/model/service';
import { ProblemException } from '../http/problem.ts';
import { idPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { AskingLimit } from './asking-limit.ts';
import { ObjectInfos } from './object-info.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board/objects/:object/info')
@UseGuards(SessionGuard)
export class ObjectInfoController {
  private readonly infos: ObjectInfos;
  private readonly limit: AskingLimit;

  constructor(@Inject(ObjectInfos) infos: ObjectInfos, @Inject(AskingLimit) limit: AskingLimit) {
    this.infos = infos;
    this.limit = limit;
  }

  @Get()
  async of(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('object', idPipe) object: Id,
  ): Promise<ObjectInfo> {
    if (!(await this.limit.take(session.person.id))) {
      throw new ProblemException('rate_limited');
    }
    return this.infos.of(board, object, session);
  }
}
