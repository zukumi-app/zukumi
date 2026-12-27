import { failureCode } from '../api/request';
import { signOut } from '../api/routes';

/** Signs out. Answers `false` if somebody else has signed in meanwhile, whose session stays. */
export async function endSession(): Promise<boolean> {
  try {
    await signOut(false);
    return true;
  } catch (error) {
    if (failureCode(error) === 'signed_out') return false;
    throw error;
  }
}
