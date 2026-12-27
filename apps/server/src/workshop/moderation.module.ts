import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { Moderation } from './moderation.ts';

/** On its own, because rounds and votes are steered by the same people and the workshop starts both. */
@Module({ imports: [AccessModule, BusModule], providers: [Moderation], exports: [Moderation] })
export class ModerationModule {}
