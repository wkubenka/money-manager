export type DocumentErrorCode = 'not-astute' | 'too-new' | 'save-failed';

const MESSAGES: Record<DocumentErrorCode, string> = {
  'not-astute': "This isn't an Astute Money file.",
  'too-new': 'This file was saved by a newer version of Astute Money. Please update.',
  'save-failed': "Couldn't save to the server. Your changes are kept on this Mac.",
};

export class DocumentError extends Error {
  readonly code: DocumentErrorCode;

  constructor(code: DocumentErrorCode) {
    super(MESSAGES[code]);
    this.name = 'DocumentError';
    this.code = code;
  }
}

export class ReadOnlyError extends Error {
  constructor() {
    super('This file is read-only right now.');
    this.name = 'ReadOnlyError';
  }
}
