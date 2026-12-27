import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveBoards } from './live-boards.ts';
import { LiveGateway } from './live.gateway.ts';

@Module({
  imports: [AccessModule, BusModule, DocumentModule, IdentityModule],
  providers: [LiveBoards, LiveGateway],
  exports: [LiveBoards],
})
export class LiveModule {}
