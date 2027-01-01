import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { DeadlinesModule } from '../deadlines/deadlines.module.ts';
import { OutgoingMails, outgoingMailsNeeds } from './outgoing-mails.ts';

@Module({
  imports: [AccessModule, DeadlinesModule],
  providers: [outgoingMailsNeeds, OutgoingMails],
  exports: [OutgoingMails],
})
export class MailModule {}
