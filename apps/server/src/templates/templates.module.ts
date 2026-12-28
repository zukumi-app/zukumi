import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { AuditModule } from '../audit/audit.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { ModerationModule } from '../workshop/moderation.module.ts';
import { OwnTemplates, ownTemplatesNeeds } from './own-templates.ts';
import { TemplateInsertion, templateInsertionNeeds } from './template-insertion.ts';
import { TemplatesController } from './templates.controller.ts';
import { Templates } from './templates.ts';

@Module({
  imports: [AccessModule, AuditModule, BusModule, DocumentModule, IdentityModule, ModerationModule],
  controllers: [TemplatesController],
  providers: [
    templateInsertionNeeds,
    ownTemplatesNeeds,
    OwnTemplates,
    Templates,
    TemplateInsertion,
  ],
})
export class TemplatesModule {}
