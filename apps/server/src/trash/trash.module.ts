import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { AuditModule } from '../audit/audit.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { TrashController } from './trash.controller.ts';
import { Trash } from './trash.ts';

@Module({
  imports: [AccessModule, AuditModule, IdentityModule],
  controllers: [TrashController],
  providers: [Trash],
})
export class TrashModule {}
