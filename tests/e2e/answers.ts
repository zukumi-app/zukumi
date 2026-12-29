import { hasAll, isNumber, isRecord, isText, listOf, type Guard } from '../../scripts/json.ts';

/** What the server or a route of a test hands over. */
interface Answer {
  readonly json: () => Promise<unknown>;
}

export interface SavedLine {
  readonly direction?: 'ltr' | 'rtl';
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly {
    readonly text: string;
    readonly marks?: readonly {
      readonly type: string;
      readonly attrs?: Readonly<Record<string, string>>;
    }[];
  }[];
}

/** An object as the server has saved it, as far as tests look at it. */
export interface SavedObject {
  readonly id: string;
  readonly kind: string;
  /** Counts the changes of the board, so the oldest object has the smallest. */
  readonly createdSeq?: number;
  readonly props: Readonly<Record<string, unknown>>;
  readonly texts?: Readonly<
    Record<string, { readonly content: { readonly content: readonly SavedLine[] } }>
  >;
}

/** Only the outline is checked, because the server keeps to its schemas. */
const isSavedObject: Guard<SavedObject> = (value): value is SavedObject =>
  isRecord(value) && isText(value['id']) && isText(value['kind']) && isRecord(value['props']);

/** Refuses an answer in which the test would not find what it goes on with. */
export async function answerOf<Shape>(answer: Answer, isExpected: Guard<Shape>): Promise<Shape> {
  const body = await answer.json();
  if (!isExpected(body)) throw new Error(`Another answer than expected: ${JSON.stringify(body)}`);
  return body;
}

export async function textIn(answer: Answer, field: string): Promise<string> {
  const value = (await answerOf(answer, isRecord))[field];
  if (!isText(value)) throw new Error(`The answer has no text "${field}"`);
  return value;
}

export async function numberIn(answer: Answer, field: string): Promise<number> {
  const value = (await answerOf(answer, isRecord))[field];
  if (!isNumber(value)) throw new Error(`The answer has no number "${field}"`);
  return value;
}

export async function objectsIn(answer: Answer): Promise<readonly SavedObject[]> {
  const { objects } = await answerOf(answer, isRecord);
  if (!listOf(isSavedObject)(objects)) throw new Error('The answer has no objects');
  return objects;
}

/** The properties of all objects of a kind. Refuses those that lack one of the named ones. */
export function propsIn<Props>(
  objects: readonly SavedObject[],
  wanted: string,
  names: readonly (keyof Props & string)[],
): readonly Props[] {
  return objects.flatMap(({ kind, props }) => {
    if (kind !== wanted) return [];
    if (!hasAll<Props>(props, names)) throw new Error(`A ${wanted} lacks something`);
    return [props];
  });
}

/** What a page sends or gets over its live connection. */
export function messageIn(payload: string | Buffer): Readonly<Record<string, unknown>> {
  const message: unknown = JSON.parse(payload.toString());
  if (!isRecord(message)) throw new Error('This is no message');
  return message;
}
