import { Module } from '@nestjs/common';
import { Deadlines } from './deadlines.ts';

@Module({ providers: [Deadlines], exports: [Deadlines] })
export class DeadlinesModule {}
