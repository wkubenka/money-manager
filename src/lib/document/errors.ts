export type DocumentErrorCode = 'not-astute' | 'too-new' | 'save-failed' | 'not-found';

const MESSAGES: Record<DocumentErrorCode, string> = {
  'not-astute': "This isn't an Astute Money file.",
  'too-new': 'This file was saved by a newer version of Astute Money. Please update.',
  'save-failed': "Couldn't save to the server. Your changes are kept on this Mac.",
  'not-found': "Couldn't find this file. It may have been moved, renamed or deleted.",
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

/** A db call made for the document on screen, refused because another file opened (or it closed) meanwhile. */
export class DocumentChangedError extends Error {
  constructor() {
    super('The open file changed before this could finish.');
    this.name = 'DocumentChangedError';
  }
}
