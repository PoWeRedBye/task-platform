import { test as base, expect } from '@playwright/test';

import type { FakeBackend } from './fake-backend';
import { fakeBackend } from './fake-backend';

interface Fixtures {
  backend: FakeBackend;
  /** Console errors about the Content-Security-Policy, and uncaught page errors. */
  browserProblems: string[];
}

/**
 * Every test gets a fake API + Cognito, and fails if the page broke its CSP or threw.
 */
export const test = base.extend<Fixtures>({
  browserProblems: async ({ page }, provide) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
        problems.push(message.text());
      }
    });
    page.on('pageerror', (error) => {
      problems.push(error.message);
    });
    await provide(problems);
    expect(problems).toEqual([]);
  },
  backend: async ({ page, baseURL, browserProblems: _problems }, provide) => {
    await provide(await fakeBackend(page, new URL(baseURL ?? '').origin));
  },
});

export { expect };
