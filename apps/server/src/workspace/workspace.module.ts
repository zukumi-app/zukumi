import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { AuditModule } from '../audit/audit.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { BoardsController } from './boards.controller.ts';
import { BoardPeople } from './board-people.ts';
import { BoardPlaces } from './board-places.ts';
import { Boards, boardsNeeds } from './boards.ts';

@Module({
  imports: [AccessModule, AuditModule, BusModule, DocumentModule, IdentityModule],
  controllers: [BoardsController],
  providers: [boardsNeeds, BoardPeople, BoardPlaces, Boards],
  exports: [Boards],
})
export class WorkspaceModule {}
