import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveBoards, liveBoardsNeeds } from './live-boards.ts';
import { LiveGateway, liveGatewayNeeds } from './live.gateway.ts';

@Module({
  imports: [AccessModule, BusModule, DocumentModule, IdentityModule],
  providers: [liveGatewayNeeds, liveBoardsNeeds, LiveBoards, LiveGateway],
  exports: [LiveBoards],
})
export class LiveModule {}
