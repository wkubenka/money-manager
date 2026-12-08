import { getContext, setContext } from 'svelte';
import { derived, type Readable } from 'svelte/store';
import type { DocumentSession } from '../document/session';

const KEY = Symbol('document-session');

export function setSession(session: DocumentSession): void {
  setContext(KEY, session);
}

export function getSession(): DocumentSession {
  const session = getContext<DocumentSession | undefined>(KEY);
  if (!session) throw new Error('No document session in context');
  return session;
}

/** True only while a document is open and editable. */
export function canEdit(session: DocumentSession): Readable<boolean> {
  return derived(session.view, (v) => v.kind === 'open' && v.mode === 'editable');
}
