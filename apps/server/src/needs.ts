import type { FactoryProvider } from '@nestjs/common';
import { keysOf } from '@zukumi/model';
import { injectedAs, type InjectedAs } from './inject.ts';
import type { TokenFor } from './tokens.ts';

type TokenOf<Value> = TokenFor<Value> | (abstract new (...values: never) => Value);

interface NeedsProvider<Needs> extends FactoryProvider<unknown> {
  /** Marks the parameter that takes them. */
  readonly injected: InjectedAs<Needs>;
}

/** Everything a class needs as one object, because a constructor takes four values at most. */
export function needsOf<Needs extends object>(
  className: string,
  tokens: { readonly [Name in keyof Needs]: TokenOf<Needs[Name]> },
): NeedsProvider<Needs> {
  const names = keysOf(tokens);
  const provide = Symbol(`needs of ${className}`);
  return {
    provide,
    injected: injectedAs<Needs>(provide),
    inject: names.map((name) => tokens[name]),
    useFactory: (...values: unknown[]) =>
      Object.fromEntries(names.map((name, index) => [name, values[index]])),
  };
}
