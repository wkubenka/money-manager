export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const CSV_TOO_LARGE = 'This file is over 2 MB. Choose a bank export under 2 MB.';

export function csvSizeError(bytes: number): string | null {
	return bytes > MAX_CSV_BYTES ? CSV_TOO_LARGE : null;
}

/** Decodes UTF-8 (the decoder drops a leading BOM); null when the bytes aren't UTF-8. */
export function decodeCsvBytes(bytes: Uint8Array): string | null {
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return null;
	}
}

/** True while the drag carries files, as opposed to text or an in-page drag such as sorting. */
export function isFileDrag(types: readonly string[] | undefined): boolean {
	return types?.includes('Files') ?? false;
}
