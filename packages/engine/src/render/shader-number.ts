/** The shading language tells whole numbers and others apart by the point. */
export function float(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}
