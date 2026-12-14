/** A quoted string or identifier: '…', "…", `…` (a doubled quote stays inside), or […]. */
const QUOTED = /('(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\])/;

/**
 * Schema SQL without its layout: outside quotes, whitespace runs collapse and none is kept around parentheses and
 * commas. Quoted strings and identifiers are kept exactly, so a change inside a default or a check still shows.
 */
export function normalizeSql(sql: string): string {
  return sql
    .split(QUOTED)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/\s+/g, ' ').replace(/\s*([(),])\s*/g, '$1')))
    .join('')
    .trim();
}

/** A query for every row of `table`, reading `columns` and ordered by them, since a WITHOUT ROWID table has no rowid. */
export function selectRows(table: string, columns: string[]): string {
  const list = columns.map((column) => `"${column}"`).join(', ');
  return `SELECT ${list} FROM "${table}" ORDER BY ${columns.map((_, i) => i + 1).join(', ')}`;
}
