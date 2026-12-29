import { preferencesPatchSchema, type PreferencesPatch } from '@zukumi/model/service';

const key = 'zukumi-early-choice';

/** Of a tab whose storage is full. It lasts until the page goes away. */
let unstored: PreferencesPatch | null = null;

/**
 * What somebody has chosen on the sign-in page, where no account exists yet. The way through a sign-in
 * elsewhere must not lose it.
 */
export function earlyChoice(): PreferencesPatch {
  if (unstored !== null) return unstored;
  const kept = sessionStorage.getItem(key);
  return kept === null ? {} : readChoice(kept);
}

/** What nobody can read any more counts as no choice. */
function readChoice(text: string): PreferencesPatch {
  try {
    return preferencesPatchSchema.safeParse(JSON.parse(text)).data ?? {};
  } catch {
    return {};
  }
}

export function chooseEarly(change: PreferencesPatch): void {
  keep({ ...earlyChoice(), ...change });
}

/** Forgets a language that could not be shown. Everything else chosen since stays. */
export function returnToLanguage({ language }: PreferencesPatch): void {
  const choice = { ...earlyChoice() };
  if (language === undefined) delete choice.language;
  else choice.language = language;
  keep(choice);
}

function keep(choice: PreferencesPatch): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(choice));
  } catch {
    unstored = choice;
  }
}

/** The choice now belongs to the account of whoever has signed in. */
export function takeEarlyChoice(): PreferencesPatch {
  const choice = earlyChoice();
  unstored = null;
  sessionStorage.removeItem(key);
  return choice;
}
