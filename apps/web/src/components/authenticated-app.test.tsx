import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';

import type { ApiClient } from '@/lib/api-client';
import { createApiClient } from '@/lib/api-client';
import { createIdentityClient } from '@/lib/identity-client';

import {
  REFRESH_TOKEN_KEY,
  authReply,
  fakeApiClient,
  fakeIdentityClient,
  jsonReply,
  makeTask,
  page,
  testAuthConfig,
  tokenName,
  userPoolCalls,
  userPoolError,
} from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { AuthenticatedApp } from './authenticated-app';

jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual<typeof import('@/lib/api-client')>('@/lib/api-client'),
  createApiClient: jest.fn(),
}));

jest.mock('@/lib/identity-client', () => ({ createIdentityClient: jest.fn() }));

const createApiClientMock = jest.mocked(createApiClient);
const createIdentityClientMock = jest.mocked(createIdentityClient);
const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

/** The auth options the app passed when it created its current client. */
function currentAuth(): NonNullable<Parameters<typeof createApiClient>[0]> {
  const auth = createApiClientMock.mock.calls.at(-1)?.[0];
  if (!auth) throw new Error('no client created');
  return auth;
}

/** Renders with a refresh token in this tab that the user pool trades for `accessToken`. */
async function renderSignedIn(accessToken = 'token-ann'): Promise<void> {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
  fetchMock.mockResolvedValueOnce(authReply(accessToken, null));
  renderWithQuery(<AuthenticatedApp config={testAuthConfig} />);
  await screen.findByText('Mine');
}

let client: jest.Mocked<ApiClient>;

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
  client = fakeApiClient({ listTasks: jest.fn().mockResolvedValue(page([makeTask('1', 'Mine')])) });
  createApiClientMock.mockReset().mockReturnValue(client);
  createIdentityClientMock.mockReset().mockReturnValue(fakeIdentityClient());
});

describe('AuthenticatedApp', () => {
  it('shows a loading panel while prerendering (no storage on the server)', () => {
    expect(renderToString(<AuthenticatedApp config={testAuthConfig} />)).toContain('Loading…');
  });

  it('signs in from the welcome panel and shows the board', async () => {
    renderWithQuery(<AuthenticatedApp config={testAuthConfig} />);
    expect(screen.getByRole('heading', { name: 'Your personal task list' })).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(authReply('token-ann', 'refresh-1'));

    await userEvent.type(screen.getByLabelText('Email'), 'ann@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'a long password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Mine')).toBeInTheDocument();
    expect(tokenName(currentAuth().getAccessToken())).toBe('token-ann');
    expect(userPoolCalls(fetchMock)).toEqual(['InitiateAuth:USER_PASSWORD_AUTH']);
  });

  it('shows a loading panel while the session is restored', () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockReturnValue(new Promise<never>(() => undefined));

    renderWithQuery(<AuthenticatedApp config={testAuthConfig} />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
  });

  it('shows the account and the tasks of the signed-in user, sent with their token', async () => {
    await renderSignedIn('token-ann');

    expect(screen.getByLabelText('Account')).toHaveTextContent('ann@example.com');
    expect(tokenName(currentAuth().getAccessToken())).toBe('token-ann');
  });

  it('shows the team panel with an identity client signed in with the same token', async () => {
    await renderSignedIn();

    expect(await screen.findByRole('heading', { name: 'Team' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Create a group')).toBeInTheDocument();
    const auth = createIdentityClientMock.mock.calls.at(-1)?.[0];
    expect(tokenName(auth?.getAccessToken() ?? null)).toBe('token-ann');
  });

  it('keeps the board after a token renewal and uses the new token', async () => {
    await renderSignedIn('token-ann');
    fetchMock.mockResolvedValueOnce(authReply('token-ann-2', null));

    await act(() => currentAuth().renewAccessToken(currentAuth().getAccessToken() ?? ''));

    expect(tokenName(currentAuth().getAccessToken())).toBe('token-ann-2');
    expect(screen.getByText('Mine')).toBeInTheDocument();
    expect(client.listTasks).toHaveBeenCalledTimes(1);
  });

  it('signs out', async () => {
    await renderSignedIn();
    fetchMock.mockResolvedValue(jsonReply(true, {}));

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(screen.getByRole('heading', { name: 'Your personal task list' })).toBeInTheDocument();
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    expect(userPoolCalls(fetchMock).at(-1)).toBe('RevokeToken');
  });

  it('returns to the welcome panel with a notice when the session cannot be renewed', async () => {
    await renderSignedIn('token-ann');
    fetchMock.mockResolvedValueOnce(userPoolError('NotAuthorizedException'));

    await act(() => currentAuth().renewAccessToken(currentAuth().getAccessToken() ?? ''));

    expect(screen.getByRole('status')).toHaveTextContent(
      'Your session has expired. Please sign in again.',
    );
  });
});
