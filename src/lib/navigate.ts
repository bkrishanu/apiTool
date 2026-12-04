/**
 * Full-page navigation. Used deliberately after sign-in / sign-out / account changes: the
 * workspace store and sync engine hold per-user state in memory, so a fresh page load is the
 * simplest way to reset them (client-side routing would keep the previous user's state).
 */
export function hardNavigate(path: string) {
  window.location.assign(new URL(path, window.location.origin).toString());
}
