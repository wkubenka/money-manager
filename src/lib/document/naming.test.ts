import { describe, expect, it } from 'vitest';
import { DocumentError, ReadOnlyError } from './errors';
import { conflictCopyPath, fileLabel, serverLabel } from './naming';

describe('naming', () => {
  it('conflictCopyPath', () => {
    expect(conflictCopyPath("/Volumes/Family Share/Our Money's.astute", 'Mac: Pro', new Date(2026, 11, 7, 14, 32))).toBe(
      "/Volumes/Family Share/Our Money's (conflict from Mac- Pro 2026-12-07 1432).astute",
    );
  });
  it('fileLabel', () => {
    expect(fileLabel('/Volumes/Share/My Money.astute')).toBe('My Money.astute');
  });
  it('serverLabel', () => {
    expect(serverLabel('smb://nas.local/Finance')).toBe('nas.local');
    expect(serverLabel(null)).toBeNull();
    expect(serverLabel('not a url')).toBeNull();
  });
});

describe('errors', () => {
  it('DocumentError carries code and message', () => {
    const e = new DocumentError('too-new');
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe('too-new');
    expect(e.message).toBe('This file was saved by a newer version of Astute Money. Please update.');
    expect(new DocumentError('not-astute').message).toBe("This isn't an Astute Money file.");
    expect(new DocumentError('save-failed').message).toBe(
      "Couldn't save to the server. Your changes are kept on this Mac.",
    );
  });
  it('ReadOnlyError', () => {
    expect(new ReadOnlyError().message).toBe('This file is read-only right now.');
    expect(new ReadOnlyError().name).toBe('ReadOnlyError');
  });
});
