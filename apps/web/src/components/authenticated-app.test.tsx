import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';

import type { ApiClient } from '@/lib/api-client';
import { createApiClient } from '@/lib/api-client';
import { SESSION_KEY } from '@/lib/auth';
import { navigateTo } from '@/lib/browser';

import {
  changeSessionInAnotherTab,
  fakeApiClient,
  makeSession,
  makeTask,
  storeSession,
  testAuthConfig,
} from '@test/support/fixtures';

import { AuthenticatedApp } from './authenticated-app';

jest.mock('@/lib/browser');
jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual<typeof import('@/lib/api-client')>('@/lib/api-client'),
  createApiClient: jest.fn(),
}));

const createApiClientMock = jest.mocked(createApiClient);
const navigateMock = jest.mocked(navigateTo);

/** The auth options the app passed when it created its current client. */
function currentAuth(): NonNullable<Parameters<typeof createApiClient>[0]> {
  const auth = createApiClientMock.mock.calls.at(-1)?.[0];
  if (!auth) throw new Error('no client created');
  return auth;
}

let client: jest.Mocked<ApiClient>;

beforeEach(() => {
  localStorage.clear();
  navigateMock.mockReset();
  client = fakeApiClient({ listTasks: jest.fn().mockResolvedValue([makeTask('1', 'Mine')]) });
  createApiClientMock.mockReset().mockReturnValue(client);
});

describe('AuthenticatedApp', () => {
  it('renders nothing while prerendering (no storage on the server)', () => {
    expect(renderToString(<AuthenticatedApp config={testAuthConfig} />)).toBe('');
  });

  it('shows the welcome panel when signed out', async () => {
    render(<AuthenticatedApp config={testAuthConfig} />);

    expect(screen.getByRole('heading', { name: 'Your personal task list' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledTimes(1);
    });
    expect(new URL(navigateMock.mock.calls[0]?.[0] ?? '').pathname).toBe('/signup');
  });

  it('shows the account and the tasks of the signed-in user, sent with their token', async () => {
    storeSession(makeSession({ accessToken: 'token-ann', email: 'ann@example.com' }));
    render(<AuthenticatedApp config={testAuthConfig} />);

    expect(screen.getByLabelText('Account')).toHaveTextContent('ann@example.com');
    expect(await screen.findByText('Mine')).toBeInTheDocument();
    expect(currentAuth().getAccessToken()).toBe('token-ann');
  });

  it('signs out', async () => {
    storeSession(makeSession());
    render(<AuthenticatedApp config={testAuthConfig} />);

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(screen.getByRole('heading', { name: 'Your personal task list' })).toBeInTheDocument();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(new URL(navigateMock.mock.calls[0]?.[0] ?? '').pathname).toBe('/logout');
  });

  it('returns to the welcome panel with a notice when the API rejects the token', async () => {
    storeSession(makeSession({ accessToken: 'token-ann' }));
    render(<AuthenticatedApp config={testAuthConfig} />);
    await screen.findByText('Mine');

    act(() => {
      currentAuth().onUnauthorized('token-ann');
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Your session has expired. Please sign in again.',
    );
  });

  it("does not show the previous user's tasks after another user signs in", async () => {
    storeSession(makeSession({ accessToken: 'token-ann', email: 'ann@example.com' }));
    render(<AuthenticatedApp config={testAuthConfig} />);
    await screen.findByText('Mine');

    const bobClient = fakeApiClient({
      listTasks: jest.fn(() => new Promise<never>(() => undefined)),
    });
    createApiClientMock.mockReturnValue(bobClient);
    act(() => {
      changeSessionInAnotherTab(
        makeSession({ accessToken: 'token-bob', email: 'bob@example.com' }),
      );
    });

    expect(screen.getByLabelText('Account')).toHaveTextContent('bob@example.com');
    expect(screen.queryByText('Mine')).not.toBeInTheDocument();
    expect(screen.getByText('Loading tasks…')).toBeInTheDocument();
    expect(currentAuth().getAccessToken()).toBe('token-bob');
  });
});
