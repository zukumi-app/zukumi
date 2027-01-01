import { isObjectKind, kindDefinition } from './kinds/index.ts';
import { isTextField, isWritableProperty } from './kinds/writable.ts';
import type { BoardObject } from './objects.ts';
import type { SentOperation } from './operations.ts';
import { textProperty } from './writes.ts';

/**
 * Names end up in the report about overruled changes even if the object is gone. Therefore they are
 * checked first, without knowing its kind.
 */
export function hasKnownNames(operation: SentOperation): boolean {
  switch (operation.op) {
    case 'set':
      return hasKnownProps(operation);
    case 'text':
      return isTextField(operation.field);
    case 'convert':
      // Whether the object can become this kind is checked with the object.
      return isObjectKind(operation.kind);
    case 'create':
    case 'delete':
    case 'restore':
      break;
  }
  return true;
}

function hasKnownProps({
  props,
  ifUnchangedSince = {},
  basis = {},
}: Extract<SentOperation, { op: 'set' }>): boolean {
  return (
    Object.keys(props).every(isWritableProperty) &&
    Object.keys(basis).every((name) => Object.hasOwn(props, name)) &&
    Object.keys(ifUnchangedSince).every((name) => {
      // Texts that go with a removed entry have a number of their own.
      const isText =
        name.startsWith(textProperty('')) && isTextField(name.slice(textProperty('').length));
      return isText || Object.hasOwn(props, name);
    })
  );
}

export function isAllowedChange(object: BoardObject, props: Record<string, unknown>): boolean {
  return kindDefinition(object.kind).changeSchema.safeParse(props).success;
}
