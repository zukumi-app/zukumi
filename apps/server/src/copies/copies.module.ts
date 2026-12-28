import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { WorkspaceModule } from '../workspace/workspace.module.ts';
import { CopiesController } from './copies.controller.ts';
import { Copies, copiesNeeds } from './copies.ts';

@Module({
  imports: [AccessModule, DocumentModule, IdentityModule, WorkspaceModule],
  controllers: [CopiesController],
  providers: [copiesNeeds, Copies],
})
export class CopiesModule {}
