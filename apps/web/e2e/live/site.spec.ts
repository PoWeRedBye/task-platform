import { expect, test } from '@playwright/test';

/**
 * Smoke test of the deployed site with a real user, after a deploy. The CI job signs the e2e user
 * in through the Cognito admin API and passes the refresh token; the page trades it for a session
 * like after a reload. Its task is titled "[e2e <run id>] …", the namespace the e2e cleanup of
 * this run removes.
 */
const refreshToken = process.env.E2E_REFRESH_TOKEN ?? '';
const email = process.env.E2E_EMAIL ?? '';
const runId = process.env.E2E_RUN_ID ?? '';

if (!refreshToken || !email || !runId) {
  throw new Error(
    'Set E2E_REFRESH_TOKEN, E2E_EMAIL and E2E_RUN_ID (scripts/e2e-live-browser.sh does)',
  );
}

test('the live site signs in, manages a task and signs out', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
      problems.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    problems.push(error.message);
  });

  await page.goto('/');
  await expect(page.getByText('API online')).toBeVisible({ timeout: 15_000 });
  await page.evaluate((token) => {
    sessionStorage.setItem('task-platform.refresh-token', token);
  }, refreshToken);
  await page.reload();
  await expect(page.getByLabel('Account')).toContainText(email, { timeout: 15_000 });

  const title = `[e2e ${runId}] browser`;
  await page.getByLabel('New task').fill(title);
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByRole('list', { name: 'Tasks' }).getByText(title)).toBeVisible();

  await page.reload();
  await expect(page.getByText(title)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: `Delete task "${title}"` }).click();
  await expect(page.getByText(title)).toHaveCount(0);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Your personal task list' })).toBeVisible({
    timeout: 15_000,
  });
  expect(new URL(page.url()).pathname).toBe('/');
  expect(problems).toEqual([]);
});
