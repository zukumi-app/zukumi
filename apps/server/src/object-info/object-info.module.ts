import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { AskingLimit } from './asking-limit.ts';
import { ChangeRecorder } from './change-recorder.ts';
import { ObjectInfoController } from './object-info.controller.ts';
import { ObjectInfos } from './object-info.ts';

@Module({
  imports: [AccessModule, BusModule, DocumentModule, IdentityModule],
  controllers: [ObjectInfoController],
  providers: [AskingLimit, ChangeRecorder, ObjectInfos],
})
export class ObjectInfoModule {}
