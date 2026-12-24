import type { Locator, Page } from '@playwright/test';

import { CONFIRMATION_CODE, USER_EMAIL, USER_PASSWORD } from './support/fake-backend';
import { expect, test } from './support/test';

const REFRESH_TOKEN_KEY = 'task-platform.refresh-token';

async function fillSignIn(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await fillSignIn(page, USER_EMAIL, USER_PASSWORD);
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

test('sign-in keeps only the refresh token, in sessionStorage', async ({ page, backend }) => {
  await signIn(page);

  expect(backend.userPoolCalls).toEqual(['InitiateAuth:USER_PASSWORD_AUTH']);
  expect(await storedRefreshToken(page)).toBe('refresh-1');
  const stored = await page.evaluate((): string[] =>
    [localStorage, sessionStorage].flatMap((storage) =>
      Array.from({ length: storage.length }, (_, index) =>
        storage.getItem(storage.key(index) ?? ''),
      ).filter((value) => value !== null),
    ),
  );
  // Access and ID tokens stay in memory: nothing JWT-shaped is stored.
  expect(stored).toEqual(['refresh-1']);
});

test('a wrong password shows a message and keeps the user signed out', async ({
  page,
  backend: _backend,
}) => {
  await page.goto('/');
  await fillSignIn(page, USER_EMAIL, 'not the password');

  await expect(page.getByRole('form', { name: 'Sign in' }).getByRole('alert')).toHaveText(
    'Incorrect email or password.',
  );
  await expect(page.getByLabel('Account')).toHaveCount(0);
  expect(await storedRefreshToken(page)).toBeNull();
});

test('create account, confirm with the code, then sign in', async ({ page, backend }) => {
  const email = 'new-user@example.com';
  const password = 'a new long password';
  await page.goto('/');

  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('too short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('form', { name: 'Create account' }).getByRole('alert')).toHaveText(
    'Use at least 12 characters for the password.',
  );

  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('form', { name: 'Confirm account' })).toContainText(email);

  // Signing in before confirming leads back to the code form.
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await fillSignIn(page, email, password);
  await expect(page.getByRole('form', { name: 'Confirm account' })).toBeVisible();

  await page.getByLabel('Confirmation code').fill('000000');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('form', { name: 'Confirm account' }).getByRole('alert')).toHaveText(
    'This code is not correct.',
  );
  await page.getByLabel('Confirmation code').fill(CONFIRMATION_CODE);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Your account is confirmed. Sign in to continue.')).toBeVisible();

  await fillSignIn(page, email, password);
  await expect(page.getByLabel('Account')).toBeVisible();
  expect(backend.userPoolCalls).toEqual([
    'SignUp',
    'InitiateAuth:USER_PASSWORD_AUTH',
    'ConfirmSignUp',
    'ConfirmSignUp',
    'InitiateAuth:USER_PASSWORD_AUTH',
  ]);
});

test('a slow sign-in is sent once however often the button is pressed', async ({
  page,
  backend,
}) => {
  await page.goto('/');
  await page.getByLabel('Email').fill(USER_EMAIL);
  await page.getByLabel('Password').fill(USER_PASSWORD);

  await clickFiveTimesAtOnce(page.getByRole('button', { name: 'Sign in' }));

  await expect(page.getByLabel('Account')).toBeVisible();
  expect(backend.userPoolCalls).toEqual(['InitiateAuth:USER_PASSWORD_AUTH']);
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

  // A reload restores the session from the refresh token of this tab.
  await page.reload();
  await expect(page.getByText('Buy milk')).toBeVisible();
  expect(backend.userPoolCalls).toEqual([
    'InitiateAuth:USER_PASSWORD_AUTH',
    'InitiateAuth:REFRESH_TOKEN_AUTH',
  ]);
  expect(await storedRefreshToken(page)).toBe('refresh-1');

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
  expect(backend.userPoolCalls.at(-1)).toBe('InitiateAuth:REFRESH_TOKEN_AUTH');
  await expect(page.getByLabel('Account')).toBeVisible();
});

test('a refresh token the user pool refuses ends the session with a notice', async ({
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
  expect(backend.revoked).toEqual(['refresh-1']);
  expect(await storedRefreshToken(page)).toBeNull();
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

test('team: create a group, invite once however often clicked, revoke, delete the group', async ({
  page,
  backend,
}) => {
  await signIn(page);
  const team = page.getByRole('region', { name: 'Team' });

  await team.getByLabel('Create a group').fill('Platform team');
  await team.getByRole('button', { name: 'Create group' }).click();
  await expect(team.getByRole('heading', { name: 'Platform team' })).toBeVisible();
  await expect(team.getByRole('list', { name: 'Members' })).toContainText(USER_EMAIL);

  const invite = team.locator('form', { has: page.getByLabel('Invite by email') });
  await invite.getByLabel('Invite by email').fill('not-an-address');
  await invite.getByRole('button', { name: 'Invite' }).click();
  await expect(invite.getByRole('alert')).toHaveText('Enter a valid email address');

  backend.identity.writeDelayMs = 800;
  await invite.getByLabel('Invite by email').fill('Colleague@Example.com');
  await clickFiveTimesAtOnce(invite.getByRole('button', { name: 'Invite' }));
  await expect(invite.getByRole('button', { name: 'Inviting…' })).toBeDisabled();
  const pending = team.getByRole('list', { name: 'Pending invitations' });
  await expect(pending).toContainText('colleague@example.com');
  backend.identity.writeDelayMs = 0;

  await pending
    .getByRole('button', { name: 'Revoke the invitation of colleague@example.com' })
    .click();
  await expect(team.getByText('No pending invitations')).toBeVisible();

  await team.getByRole('button', { name: 'Delete group' }).click();
  await expect(team.getByLabel('Create a group')).toBeVisible();
  expect(backend.identity.writes.filter((write) => write.endsWith('/invitations'))).toHaveLength(1);
  expect(backend.identity.writes.at(-1)).toMatch(/^DELETE \/groups\/group-1$/);
});

test('team: join a group from a received invitation, then leave it', async ({ page, backend }) => {
  backend.identity.received = [
    {
      id: 'invitation-9',
      groupId: 'group-9',
      groupName: 'Alpha',
      invitedByEmail: 'boss@example.com',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
  ];
  await signIn(page);
  const team = page.getByRole('region', { name: 'Team' });

  await expect(team.getByText('Invited by boss@example.com')).toBeVisible();
  await team.getByRole('button', { name: 'Join Alpha' }).click();
  await expect(team.getByRole('heading', { name: 'Alpha' })).toBeVisible();
  await expect(team.getByLabel('Invite by email')).toBeHidden();

  await team.getByRole('button', { name: 'Leave group' }).click();
  await expect(team.getByLabel('Create a group')).toBeVisible();
  await expect(team.getByText('No invitations')).toBeVisible();
  expect(backend.identity.writes).toEqual([
    'POST /me/invitations/invitation-9/accept',
    'DELETE /groups/group-9/members/e2e-user',
  ]);
});
