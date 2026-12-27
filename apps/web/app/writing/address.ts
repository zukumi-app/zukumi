import { linkSchema } from '@zukumi/model';

const mail = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;

/** Completes what a person has typed as an address. `null` if it cannot be one. */
export function addressFrom(typed: string): string | null {
  const text = typed.trim();
  const hasScheme = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(text);
  const isHost = /^[^\s/?#]+\.[^\s/?#]+/.test(text);
  const address = hasScheme ? text : mail.test(text) ? `mailto:${text}` : `https://${text}`;
  if (!hasScheme && !isHost) return null;
  const checked = linkSchema.safeParse(address);
  return checked.success ? checked.data : null;
}

/** The other page learns nothing about the board and cannot reach it. */
export function openAddress(address: string | null): void {
  const checked = linkSchema.safeParse(address);
  if (checked.success) window.open(checked.data, '_blank', 'noopener,noreferrer');
}
