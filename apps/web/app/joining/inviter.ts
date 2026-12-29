/** Whom a guest can ask. The invitation has named this person already. */
let inviter: string | null = null;

export function keepInviter(name: string): void {
  inviter = name;
}

export function keptInviter(): string | null {
  return inviter;
}
