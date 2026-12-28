import { HttpException } from '@nestjs/common';
import type { Problem, ProblemCode } from '@zukumi/model/service';
import type { FastifyReply } from 'fastify';
import { isConnectionLoss } from '../database/connection-loss.ts';
import { windowSeconds } from './rate-limiter.ts';

const statusByCode: Readonly<Record<ProblemCode, number>> = {
  invalid_request: 400,
  unknown_person: 400,
  signed_out: 401,
  forbidden: 403,
  foreign_origin: 403,
  reason_needed: 403,
  domain_not_allowed: 403,
  not_found: 404,
  belongings_changed: 409,
  contents_hidden: 409,
  id_taken: 409,
  last_owner: 409,
  no_votes_left: 409,
  nothing_running: 409,
  round_over: 409,
  round_running: 409,
  somebody_presents: 409,
  step_changed: 409,
  team_not_empty: 409,
  vote_over: 409,
  vote_running: 409,
  too_many_guests: 409,
  too_many_versions: 409,
  too_many_templates: 409,
  link_ended: 410,
  version_mismatch: 412,
  payload_too_large: 413,
  unsupported_media_type: 415,
  invalid_image: 422,
  rate_limited: 429,
  internal_error: 500,
  unavailable: 503,
  quota_exceeded: 507,
};

/** Codes for errors that the framework raises itself. */
const codeByFrameworkStatus: Readonly<Record<number, ProblemCode>> = {
  404: 'not_found',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
};

/** An expected failure that the client can recognise by its code. */
export class ProblemException extends HttpException {
  readonly code: ProblemCode;

  constructor(code: ProblemCode) {
    super(code, statusByCode[code]);
    this.code = code;
  }
}

/** Maps any thrown value to a code. Client errors raised by the framework keep their meaning. */
export function problemCodeOf(error: unknown): ProblemCode {
  if (error instanceof ProblemException) return error.code;
  // Nothing is wrong with the request, so it can work a moment later.
  if (isConnectionLoss(error)) return 'unavailable';
  const status = error instanceof HttpException ? error.getStatus() : frameworkStatus(error);
  if (status === undefined || status >= 500) return 'internal_error';
  return codeByFrameworkStatus[status] ?? 'invalid_request';
}

export function sendProblem(reply: FastifyReply, requestId: string, code: ProblemCode): void {
  const problem: Problem = { type: 'about:blank', status: statusByCode[code], code, requestId };
  if (code === 'rate_limited') reply.header('retry-after', String(windowSeconds));
  void reply.status(problem.status).type('application/problem+json').send(JSON.stringify(problem));
}

function frameworkStatus(error: unknown): number | undefined {
  return error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number'
    ? error.statusCode
    : undefined;
}
