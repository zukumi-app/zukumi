import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Deadlines, type DueTask } from '../deadlines/deadlines.ts';
import { Votes } from './votes.ts';
import { Inject } from '../inject.ts';

/** Closes votes when their time is up, whether or not anybody is on the board. */
@Injectable()
export class VoteClosing implements DueTask, OnModuleInit {
  readonly name = 'close votes';
  private isClosing = false;

  private readonly deadlines: Deadlines;
  private readonly votes: Votes;

  constructor(@Inject(Deadlines) deadlines: Deadlines, @Inject(Votes) votes: Votes) {
    this.deadlines = deadlines;
    this.votes = votes;
  }

  onModuleInit(): void {
    this.deadlines.add(this);
  }

  /** Nothing marks a vote as claimed, because closing it twice does no harm. */
  async claim(now: Date): Promise<(() => Promise<void>) | null> {
    if (this.isClosing) return null;
    const boards = await this.votes.overdue(now);
    if (boards.length === 0) return null;
    this.isClosing = true;
    return async () => {
      try {
        await Promise.all(boards.map((board) => this.votes.closeOver(board)));
      } finally {
        this.isClosing = false;
      }
    };
  }
}
