import type { IncomingHttpHeaders } from 'node:http';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

/** Cookie that holds a secret, usually the session. Browsers accept its strict form only over HTTPS. */
export class SessionCookie {
  private readonly name: string;
  private readonly attributes: string;

  constructor(origin: URL, purpose: 'session' | 'sign_in' = 'session') {
    const isSecure = origin.protocol === 'https:';
    this.name = `${isSecure ? '__Host-' : ''}zukumi_${purpose}`;
    this.attributes = `Path=/; HttpOnly; SameSite=Lax${isSecure ? '; Secure' : ''}`;
  }

  /** `null` without a cookie, with a damaged one and with several of the same name. */
  read({ cookie }: IncomingHttpHeaders): string | null {
    const prefix = `${this.name}=`;
    const values = (cookie ?? '')
      .split(';')
      .map((pair) => pair.trim())
      .filter((pair) => pair.startsWith(prefix))
      .map((pair) => pair.slice(prefix.length));
    const [token] = values;
    return values.length === 1 && token !== undefined && tokenPattern.test(token) ? token : null;
  }

  write(token: string, lifetimeSeconds: number): string {
    return `${this.name}=${token}; Max-Age=${String(lifetimeSeconds)}; ${this.attributes}`;
  }

  remove(): string {
    return this.write('', 0);
  }
}
