import type { Id } from '@zukumi/model';
import { failureCode } from '../api/request';
import { signOut } from '../api/routes';

/** Signs the person out. Answers `false` if somebody else has signed in meanwhile, whose session stays. */
export async function endSession(person: Id): Promise<boolean> {
  try {
    await signOut(false, person);
    return true;
  } catch (error) {
    if (failureCode(error) === 'signed_out') return false;
    throw error;
  }
}
