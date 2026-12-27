import { Module } from '@nestjs/common';
import { Bus } from './bus.ts';
import { PresentPeople } from './present-people.ts';

@Module({ providers: [Bus, PresentPeople], exports: [Bus, PresentPeople] })
export class BusModule {}
