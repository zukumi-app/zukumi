import { Injectable } from '@nestjs/common';
import type { ExternalIdentity } from './identity-provider.ts';

type Listener = (identity: ExternalIdentity) => void;

/** Tells other parts of the server that somebody has signed in. Signing in waits for none of them. */
@Injectable()
export class SignInNews {
  private readonly listeners: Listener[] = [];

  listen(listener: Listener): void {
    this.listeners.push(listener);
  }

  tell(identity: ExternalIdentity): void {
    for (const listener of this.listeners) listener(identity);
  }
}
