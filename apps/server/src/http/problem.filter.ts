import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { isConnectionLoss } from '../database/connection-loss.ts';
import { describeError } from '../log.ts';
import { problemCodeOf, sendProblem } from './problem.ts';

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const { id } = http.getRequest<FastifyRequest>();
    const code = problemCodeOf(error);
    if (code === 'internal_error') {
      this.logger.error('unexpected error', { requestId: id, ...describeError(error) });
    } else if (isConnectionLoss(error)) {
      this.logger.warn('database out of reach', { requestId: id, ...describeError(error) });
    }
    sendProblem(http.getResponse<FastifyReply>(), id, code);
  }
}
