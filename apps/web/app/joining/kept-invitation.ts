const key = 'zukumi-invitation';

/** Of a tab whose storage is full. It lasts until the page goes away, which is enough to join. */
let unstored: string | null = null;

/**
 * Keeps the secret of the link for this tab. It has to leave the address, but a reload and the way
 * through the sign-in must not lose it.
 */
export function keepInvitation(token: string): void {
  forgetInvitation();
  try {
    sessionStorage.setItem(key, token);
  } catch {
    unstored = token;
  }
}

export function keptInvitation(): string | null {
  return unstored ?? sessionStorage.getItem(key);
}

export function forgetInvitation(): void {
  unstored = null;
  sessionStorage.removeItem(key);
}
