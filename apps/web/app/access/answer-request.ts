import type { Id } from '@zukumi/model';
import type { LinkRight } from '@zukumi/model/service';
import { failureCode } from '../api/request';
import { answerRequest } from './routes';

/**
 * `null` declines. Tells whether the request was still open, because somebody else may have been faster.
 * Fails with any other error.
 */
export async function answerIfOpen(request: Id, right: LinkRight | null): Promise<boolean> {
  try {
    await answerRequest(request, right);
    return true;
  } catch (error) {
    if (failureCode(error) !== 'not_found') throw error;
    return false;
  }
}
