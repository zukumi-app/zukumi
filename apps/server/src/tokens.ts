import type { FactoryProvider, ValueProvider } from '@nestjs/common';
import type { Clock } from './clock.ts';
import type { Database } from './database/database.ts';
import type { Migrations } from './database/migrations.ts';
import type { IdentityProvider } from './identity/identity-provider.ts';
import type { OidcSettings } from './identity/oidc-client.ts';
import type { SessionCookie } from './identity/session-cookie.ts';
import type { MailConfiguration } from './config.ts';
import type { ImageCleaner } from './media/image-cleaner.ts';
import type { MediaStore } from './media/media-store.ts';

/** Injection tokens for values that have no class. */
export const DATABASE = Symbol('database');
export const MIGRATIONS = Symbol('migrations');
export const CLOCK = Symbol('clock');
export const BUS_URL = Symbol('bus address');
export const PUBLIC_ORIGIN = Symbol('public origin');
export const REQUESTS_PER_MINUTE = Symbol('requests per minute');
export const SETTINGS_KEY = Symbol('settings key');
export const IDENTITY_PROVIDER = Symbol('identity provider');
export const OIDC = Symbol('OpenID Connect');
export const MAIL = Symbol('mail');
export const SIGN_IN_COOKIE = Symbol('cookie of a sign-in that is under way');
export const IMAGE_CLEANER = Symbol('image cleaner');
export const MEDIA_STORE = Symbol('media store');

/** What stands behind each of them. */
export interface TokenValues {
  readonly [DATABASE]: Database;
  readonly [MIGRATIONS]: Migrations;
  readonly [CLOCK]: Clock;
  readonly [BUS_URL]: string;
  readonly [PUBLIC_ORIGIN]: URL;
  readonly [REQUESTS_PER_MINUTE]: number;
  readonly [SETTINGS_KEY]: Buffer;
  readonly [IDENTITY_PROVIDER]: IdentityProvider;
  readonly [OIDC]: OidcSettings | null;
  readonly [MAIL]: MailConfiguration | null;
  readonly [SIGN_IN_COOKIE]: SessionCookie;
  readonly [IMAGE_CLEANER]: ImageCleaner;
  readonly [MEDIA_STORE]: MediaStore;
}

/** The tokens that stand for such a value. */
export type TokenFor<Value> = {
  [Token in keyof TokenValues]: TokenValues[Token] extends Value ? Token : never;
}[keyof TokenValues];

export function valueFor<Token extends keyof TokenValues>(
  token: Token,
  value: TokenValues[Token],
): ValueProvider<TokenValues[Token]> {
  return { provide: token, useValue: value };
}

export function madeFor<Token extends keyof TokenValues>(
  token: Token,
  make: () => Promise<TokenValues[Token]>,
): FactoryProvider<TokenValues[Token]> {
  return { provide: token, useFactory: make };
}
