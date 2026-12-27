import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { ModerationModule } from '../workshop/moderation.module.ts';
import { WithheldParts } from './withheld-parts.ts';

/** On its own, because pictures need it without the routes that hide something. */
@Module({
  imports: [AccessModule, ModerationModule],
  providers: [WithheldParts],
  exports: [WithheldParts],
})
export class WithheldPartsModule {}
