import { entryFieldPattern } from '../base.ts';
import { kinds, type ObjectKind, objectKinds, isEntry, propertyNames } from './index.ts';

const writableProperties = new Set(objectKinds.flatMap(writablePropertiesOf));

const textFields = new Set<string>(objectKinds.flatMap((kind) => kinds[kind].textFields));

/** Whether any kind lets a browser write the property. Also answers for objects that are gone. */
export function isWritableProperty(name: string): boolean {
  return writableProperties.has(name) || isEntry(name);
}

/** Whether any kind has the text field. */
export function isTextField(name: string): boolean {
  return textFields.has(name) || entryFieldPattern.test(name);
}

function writablePropertiesOf(kind: ObjectKind): string[] {
  const reserved: readonly string[] = kinds[kind].serverProps;
  return propertyNames(kind).filter((name) => !reserved.includes(name));
}
