import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common';
import type { Id, ObjectInfo } from '@zukumi/model';
import { ProblemException } from '../http/problem.ts';
import { idPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { AskingLimit } from './asking-limit.ts';
import { ObjectInfos } from './object-info.ts';

@Controller('api/boards/:board/objects/:object/info')
@UseGuards(SessionGuard)
export class ObjectInfoController {
  constructor(
    @Inject(ObjectInfos) private readonly infos: ObjectInfos,
    @Inject(AskingLimit) private readonly limit: AskingLimit,
  ) {}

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
