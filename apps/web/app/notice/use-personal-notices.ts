import { rememberPerson } from '../session/same-person';
import { showNotice } from './notices';

export interface PersonalNotices {
  readonly tell: (text: string) => void;
  /** Says what went wrong, if it fails. */
  readonly attempt: (action: () => Promise<void>) => Promise<void>;
}

/** Notices for whoever is signed in now. Whoever has signed in meanwhile learns nothing about it. */
export function usePersonalNotices(explain: (error: unknown) => string): PersonalNotices {
  const isSamePerson = rememberPerson();
  const tell = (text: string): void => {
    if (isSamePerson()) showNotice({ text });
  };
  return {
    tell,
    attempt: async (action) => {
      try {
        await action();
      } catch (error) {
        tell(explain(error));
      }
    },
  };
}
