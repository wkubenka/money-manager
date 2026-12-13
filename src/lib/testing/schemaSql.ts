/** Schema SQL without its layout: whitespace runs collapse, and none is kept around parentheses and commas. */
export function normalizeSql(sql: string): string {
	return sql
		.replace(/\s+/g, ' ')
		.replace(/\s*([(),])\s*/g, '$1')
		.trim();
}
