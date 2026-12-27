import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { AuditModule } from '../audit/audit.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { AutomaticVersions } from './automatic-versions.ts';
import { DeletedObjects } from './deleted-objects.ts';
import { HistoryController } from './history.controller.ts';
import { Versions } from './versions.ts';

@Module({
  imports: [AccessModule, AuditModule, DocumentModule, IdentityModule],
  controllers: [HistoryController],
  providers: [AutomaticVersions, DeletedObjects, Versions],
})
export class HistoryModule {}
