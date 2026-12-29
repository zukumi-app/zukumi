const name = 'zukumi-shown-language';
/** What the browser asked for before there was a choice. It stays as it is, as others may still need it. */
const formerName = 'zukumi-language';
const year = 365 * 24 * 60 * 60;

/** The language this device remembers. */
export function languageIn(cookies: string): string | null {
  return valueOf(name, cookies) ?? valueOf(formerName, cookies);
}

function valueOf(cookie: string, cookies: string): string | null {
  const entry = cookies.split('; ').find((each) => each.startsWith(`${cookie}=`));
  return entry === undefined ? null : entry.slice(cookie.length + 1);
}

/** Lets a device remember a language for a year. */
export function languageCookie(language: string): string {
  return `${name}=${language}; path=/; max-age=${String(year)}; samesite=lax`;
}
