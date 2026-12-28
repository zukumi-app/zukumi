/** `undefined` if the text is no JSON. Whoever calls it checks the result against a schema anyway. */
export function parseJson(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return undefined;
  }
}
