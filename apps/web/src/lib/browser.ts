/**
 * The only module that changes the page location. jsdom cannot navigate, so tests replace this
 * module with `jest.mock('@/lib/browser')`.
 */
export function navigateTo(url: string): void {
  window.location.assign(url);
}

/** Navigates without leaving the current page in the history (used after sign-in). */
export function replaceLocation(url: string): void {
  window.location.replace(url);
}
