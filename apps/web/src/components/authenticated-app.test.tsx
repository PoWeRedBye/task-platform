import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';

import type { ApiClient } from '@/lib/api-client';
import { createApiClient } from '@/lib/api-client';
import { navigateTo } from '@/lib/browser';

import {
  REFRESH_TOKEN_KEY,
  fakeApiClient,
  jsonReply,
  makeTask,
  page,
  testAuthConfig,
  tokenReply,
} from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { AuthenticatedApp } from './authenticated-app';

jest.mock('@/lib/browser');
jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual<typeof import('@/lib/api-client')>('@/lib/api-client'),
  createApiClient: jest.fn(),
}));

const createApiClientMock = jest.mocked(createApiClient);
const navigateMock = jest.mocked(navigateTo);
const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

/** The auth options the app passed when it created its current client. */
function currentAuth(): NonNullable<Parameters<typeof createApiClient>[0]> {
  const auth = createApiClientMock.mock.calls.at(-1)?.[0];
  if (!auth) throw new Error('no client created');
  return auth;
}

/** Renders with a refresh token in this tab that Cognito trades for `accessToken`. */
async function renderSignedIn(accessToken = 'token-ann'): Promise<void> {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
  fetchMock.mockResolvedValueOnce(tokenReply(accessToken, 'refresh-2'));
  renderWithQuery(<AuthenticatedApp config={testAuthConfig} />);
  await screen.findByText('Mine');
}

let client: jest.Mocked<ApiClient>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  navigateMock.mockReset();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
  client = fakeApiClient({ listTasks: jest.fn().mockResolvedValue(page([makeTask('1', 'Mine')])) });
  createApiClientMock.mockReset().mockReturnValue(client);
});

describe('AuthenticatedApp', () => {
  it('shows a loading panel while prerendering (no storage on the server)', () => {
    expect(renderToString(<AuthenticatedApp config={testAuthConfig} />)).toContain('Loading…');
  });

  it('shows the welcome panel when signed out', async () => {
    renderWithQuery(<AuthenticatedApp config={testAuthConfig} />);

    expect(screen.getByRole('heading', { name: 'Your personal task list' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledTimes(1);
    });
    expect(new URL(navigateMock.mock.calls[0]?.[0] ?? '').pathname).toBe('/signup');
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
    expect(currentAuth().getAccessToken()).toBe('token-ann');
  });

  it('keeps the board after a token renewal and uses the new token', async () => {
    await renderSignedIn('token-ann');
    fetchMock.mockResolvedValueOnce(tokenReply('token-ann-2', 'refresh-3'));

    await act(() => currentAuth().renewAccessToken('token-ann'));

    expect(currentAuth().getAccessToken()).toBe('token-ann-2');
    expect(screen.getByText('Mine')).toBeInTheDocument();
    expect(client.listTasks).toHaveBeenCalledTimes(1);
  });

  it('signs out', async () => {
    await renderSignedIn();
    fetchMock.mockResolvedValue(jsonReply(true, {}));

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(screen.getByRole('heading', { name: 'Your personal task list' })).toBeInTheDocument();
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    expect(new URL(navigateMock.mock.calls[0]?.[0] ?? '').pathname).toBe('/logout');
  });

  it('returns to the welcome panel with a notice when the session cannot be renewed', async () => {
    await renderSignedIn('token-ann');
    fetchMock.mockResolvedValueOnce(jsonReply(false, { error: 'invalid_grant' }));

    await act(() => currentAuth().renewAccessToken('token-ann'));

    expect(screen.getByRole('status')).toHaveTextContent(
      'Your session has expired. Please sign in again.',
    );
  });
});
