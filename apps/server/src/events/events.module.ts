import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { BoardEventsController } from './board-events.controller.ts';
import { BoardEvents } from './board-events.ts';

@Module({
  imports: [AccessModule, IdentityModule],
  controllers: [BoardEventsController],
  providers: [BoardEvents],
})
export class EventsModule {}
