const key = 'zukumi-invitation';

/**
 * Keeps the secret of the link for this tab. It has to leave the address, but a reload and the way
 * through the sign-in must not lose it.
 */
export function keepInvitation(token: string): void {
  sessionStorage.setItem(key, token);
}

export function keptInvitation(): string | null {
  return sessionStorage.getItem(key);
}

export function forgetInvitation(): void {
  sessionStorage.removeItem(key);
}
