import { Inject as InjectToken } from '@nestjs/common';
import type { TokenValues } from './tokens.ts';

type Class = abstract new (...values: never) => unknown;
type Token = keyof TokenValues | Class;
type ValueOf<Known extends Token> = Known extends keyof TokenValues
  ? TokenValues[Known]
  : Known extends abstract new (...values: never) => infer Value
    ? Value
    : never;

/** Only fits a parameter of a constructor that takes such a value. */
export type InjectedAs<Value> = <Target extends Class, Index extends number>(
  target: [Value] extends [ConstructorParameters<Target>[Index]] ? Target : never,
  name: undefined,
  index: Index,
) => void;

/** The same for a value that has no class and no token of its own. */
export function injectedAs<Value>(token: symbol): InjectedAs<Value> {
  return InjectToken(token);
}

/** Injects what stands behind a token. The compiler compares it with the type of the parameter. */
export function Inject<Known extends Token>(token: Known): InjectedAs<ValueOf<Known>> {
  return InjectToken(token);
}
