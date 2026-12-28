import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { DocumentController } from './document.controller.ts';
import { Documents, documentsNeeds } from './documents.ts';

@Module({
  imports: [AccessModule, BusModule, IdentityModule],
  controllers: [DocumentController],
  providers: [documentsNeeds, Documents],
  exports: [Documents],
})
export class DocumentModule {}
