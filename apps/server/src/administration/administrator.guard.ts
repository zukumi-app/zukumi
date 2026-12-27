import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { ProblemException } from '../http/problem.ts';
import { isAdministrator } from '../identity/roles.ts';
import { sessionOf } from '../identity/session.guard.ts';

/** Lets only the administration of the organization through. Needs the session guard in front. */
@Injectable()
export class AdministratorGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!isAdministrator(sessionOf(context).role)) throw new ProblemException('forbidden');
    return true;
  }
}
