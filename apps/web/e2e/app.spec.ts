import type { Locator, Page } from '@playwright/test';

import { USER_EMAIL } from './support/fake-backend';
import { expect, test } from './support/test';

const REFRESH_TOKEN_KEY = 'task-platform.refresh-token';

async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Account')).toContainText(USER_EMAIL);
}

/** Five clicks on the same element in one task, before React can re-render it as disabled. */
function clickFiveTimesAtOnce(button: Locator): Promise<void> {
  return button.evaluate((element: HTMLElement) => {
    for (let click = 0; click < 5; click += 1) element.click();
  });
}

function storedRefreshToken(page: Page): Promise<string | null> {
  return page.evaluate((key) => sessionStorage.getItem(key), REFRESH_TOKEN_KEY);
}

test('signed out: welcome page, API status and security headers', async ({
  page,
  backend: _backend,
}) => {
  const response = await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Your personal task list' })).toBeVisible();
  await expect(page.getByText('API online')).toBeVisible();
  const headers = response?.headers() ?? {};
  expect(headers['content-security-policy']).toMatch(/script-src 'self'( 'sha256-[^']+')+;/);
  expect(headers['content-security-policy']).not.toContain('unsafe-inline');
  expect(headers['x-frame-options']).toBe('DENY');
});

test('sign-in with PKCE keeps only the refresh token, in sessionStorage', async ({
  page,
  backend,
}) => {
  await signIn(page);

  // The callback exchanges the code and keeps the refresh token; the task page then trades it
  // for the in-memory session, which rotates it.
  const [exchange, restore] = backend.tokenRequests;
  expect(exchange?.get('grant_type')).toBe('authorization_code');
  expect(exchange?.get('code_verifier')).toMatch(/^[\w-]{43}$/);
  expect(restore?.get('refresh_token')).toBe('refresh-1');
  expect(new URL(page.url()).pathname).toBe('/');
  expect(await storedRefreshToken(page)).toBe('refresh-2');
  const stored = await page.evaluate((): string[] =>
    [localStorage, sessionStorage].flatMap((storage) =>
      Array.from({ length: storage.length }, (_, index) =>
        storage.getItem(storage.key(index) ?? ''),
      ).filter((value) => value !== null),
    ),
  );
  expect(stored.join()).not.toContain('access-');
});

test('create account opens the Cognito sign-up page', async ({ page, backend: _backend }) => {
  await page.goto('/');
  const signUp = page.waitForRequest((request) => request.url().includes('/signup?'));
  await page.getByRole('button', { name: 'Create account' }).click();
  expect(new URL((await signUp).url()).searchParams.get('code_challenge_method')).toBe('S256');
  await expect(page.getByLabel('Account')).toBeVisible();
});

test('tasks: validate, create, survive a reload, delete', async ({ page, backend }) => {
  await signIn(page);
  await expect(page.getByText('No tasks yet')).toBeVisible();

  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByText('Title must not be empty')).toBeVisible();

  await page.getByLabel('New task').fill('Buy milk');
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByRole('list', { name: 'Tasks' }).getByText('Buy milk')).toBeVisible();
  await expect(page.getByLabel('New task')).toHaveValue('');

  // A reload restores the session from the rotated refresh token.
  await page.reload();
  await expect(page.getByText('Buy milk')).toBeVisible();
  expect(backend.tokenRequests.map((form) => form.get('grant_type'))).toEqual([
    'authorization_code',
    'refresh_token',
    'refresh_token',
  ]);
  expect(await storedRefreshToken(page)).toBe('refresh-3');

  await page.getByRole('button', { name: 'Delete task "Buy milk"' }).click();
  await expect(page.getByText('No tasks yet')).toBeVisible();
  expect(backend.tasks).toEqual([]);
});

test('a rejected access token is renewed and the request retried', async ({ page, backend }) => {
  backend.tasks.push({ id: 't1', title: 'Existing', createdAt: '2026-01-01T00:00:00.000Z' });
  await signIn(page);
  await expect(page.getByText('Existing')).toBeVisible();

  backend.rejectNextApiRequest = true;
  await page.getByLabel('New task').fill('After renewal');
  await page.getByRole('button', { name: 'Add task' }).click();

  await expect(page.getByText('After renewal')).toBeVisible();
  expect(backend.tokenRequests.at(-1)?.get('grant_type')).toBe('refresh_token');
  await expect(page.getByLabel('Account')).toBeVisible();
});

test('a refresh token Cognito refuses ends the session with a notice', async ({
  page,
  backend,
}) => {
  await signIn(page);
  backend.refuseRefreshTokens = true;

  await page.reload();

  await expect(page.getByText('Your session has expired. Please sign in again.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your personal task list' })).toBeVisible();
  expect(await storedRefreshToken(page)).toBeNull();
});

test('sign out revokes the refresh token and returns to the welcome page', async ({
  page,
  backend,
}) => {
  await signIn(page);

  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page.getByRole('heading', { name: 'Your personal task list' })).toBeVisible();
  expect(backend.revoked).toEqual(['refresh-2']);
  expect(await storedRefreshToken(page)).toBeNull();
});

test('a callback this tab did not start shows only a fixed message', async ({ page, backend }) => {
  await page.goto('/auth/callback/?state=forged&error=server_error&error_description=Call%20us');

  await expect(page.getByText('This sign-in link is invalid or has expired.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Call us');
  expect(backend.tokenRequests).toEqual([]);
});

test('unknown paths get the 404 page with status 404', async ({ page, backend: _backend }) => {
  const response = await page.goto('/no-such-page/');

  expect(response?.status()).toBe(404);
  await expect(page.getByText('Page not found')).toBeVisible();
});

test('a slow create or delete is sent once however often the button is pressed', async ({
  page,
  backend,
}) => {
  await signIn(page);
  backend.writeDelayMs = 800;

  await page.getByLabel('New task').fill('Only once');
  const add = page.getByRole('button', { name: 'Add task' });
  await clickFiveTimesAtOnce(add);
  await expect(page.getByRole('button', { name: 'Adding…' })).toBeDisabled();
  await expect(page.getByRole('list', { name: 'Tasks' }).getByText('Only once')).toBeVisible();
  const [created] = backend.tasks;

  const remove = page.getByRole('button', { name: 'Delete task "Only once"' });
  await clickFiveTimesAtOnce(remove);
  await expect(page.getByText('No tasks yet')).toBeVisible();

  expect(backend.writes).toEqual(['POST /tasks', `DELETE /tasks/${created?.id ?? ''}`]);
});

test('after a create the list is fetched again and shows tasks added elsewhere', async ({
  page,
  backend,
}) => {
  await signIn(page);
  await expect(page.getByText('No tasks yet')).toBeVisible();
  // Another tab or device adds a task; this tab does not know about it yet.
  backend.tasks.push({
    id: 'elsewhere',
    title: 'From the phone',
    createdAt: new Date(0).toISOString(),
  });

  await page.getByLabel('New task').fill('From the laptop');
  await page.getByRole('button', { name: 'Add task' }).click();

  const list = page.getByRole('list', { name: 'Tasks' });
  await expect(list.getByRole('listitem')).toHaveText([/From the laptop/, /From the phone/]);
});

test('older tasks load page by page, 20 at a time, through the exposed cursor header', async ({
  page,
  backend,
}) => {
  backend.tasks = Array.from({ length: 25 }, (_unused, index) => ({
    id: `task-${String(index)}`,
    title: `Task ${String(index)}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 60 - index)).toISOString(),
  }));
  await signIn(page);

  const items = page.getByRole('list', { name: 'Tasks' }).getByRole('listitem');
  await expect(items).toHaveCount(20);
  // The total is unknown while more pages exist.
  await expect(page.getByRole('heading', { name: 'My tasks', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(items).toHaveCount(25);
  await expect(items.last()).toContainText('Task 24');
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'My tasks (25)' })).toBeVisible();
});
