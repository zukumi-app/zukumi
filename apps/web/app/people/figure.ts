/** The part of the name used in a greeting. */
export function firstName(name: string): string {
  return name.trim().replace(/\s.*$/s, '');
}
