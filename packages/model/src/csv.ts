/** Without it some programs take letters beyond the English ones for others. */
const BYTE_ORDER_MARK = '\uFEFF';
const LINE_END = '\r\n';
/**
 * Where a program could begin to read a formula: at the start of a cell, and after everything that
 * some program takes for the end of one, whatever the quotes around it say. The wide forms of the
 * signs count as well. It also matches without a sign, so that no space is ever looked at twice.
 * The start of the cell comes last, or a separator right there would be passed over.
 */
const BEGINNING = /([;\t\r\n]|^)(\s*)([=+\-@\uFF1D\uFF0B\uFF0D\uFF20]?)/g;
/** Digits with a sign, and with points or commas between them. */
const SIGNED_NUMBER = /^[+-]\d+(?:[.,]\d+)*$/;

/**
 * What a cell may say in another program. An apostrophe keeps what people have written from running
 * as a formula, and a plain number stays one.
 */
export function withoutFormulas(cell: string): string {
  if (SIGNED_NUMBER.test(cell)) return cell;
  return cell.replace(BEGINNING, (all, end: string, space: string, sign: string) =>
    sign === '' ? all : `${end}${space}'${sign}`,
  );
}

/** A table as a text file after RFC 4180, with commas and every cell in quotes. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return BYTE_ORDER_MARK + rows.map((cells) => cells.map(cellOf).join(',') + LINE_END).join('');
}

function cellOf(content: string): string {
  return `"${withoutFormulas(content).replaceAll('"', '""')}"`;
}
