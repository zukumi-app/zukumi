import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.ts';
import { WorkspaceModule } from '../workspace/workspace.module.ts';
import { SearchController } from './search.controller.ts';
import { Search } from './search.ts';

@Module({
  imports: [IdentityModule, WorkspaceModule],
  controllers: [SearchController],
  providers: [Search],
})
export class SearchModule {}
