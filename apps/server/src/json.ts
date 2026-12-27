/** `undefined` if the text is no JSON. Whoever calls it checks the result against a schema anyway. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
