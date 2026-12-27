import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { AccessController } from './access.controller.ts';
import { AccessEntries } from './access-entries.ts';
import { BoardAccess } from './board-access.ts';

@Module({
  imports: [AuditModule, BusModule, IdentityModule],
  controllers: [AccessController],
  providers: [AccessEntries, BoardAccess],
  exports: [AccessEntries, BoardAccess],
})
export class AccessModule {}
