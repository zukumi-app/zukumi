import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.ts';
import { ProblemsController } from './problems.controller.ts';

@Module({ imports: [IdentityModule], controllers: [ProblemsController] })
export class ProblemsModule {}
