const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "never", "just now", "5 min ago", "3 hr ago", then a local date (`Dec 7`, or `Dec 7, 2025` in another year). */
export function formatRelative(iso: string | null, now: number): string {
  if (iso === null) return 'never';
  const then = new Date(iso);
  const diff = now - then.getTime();
  if (diff < 60_000) return 'just now';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 24) return `${hours} hr ago`;
  const date = `${MONTHS[then.getMonth()]} ${then.getDate()}`;
  return then.getFullYear() === new Date(now).getFullYear() ? date : `${date}, ${then.getFullYear()}`;
}
