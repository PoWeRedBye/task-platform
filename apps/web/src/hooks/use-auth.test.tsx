import { act, renderHook, waitFor } from '@testing-library/react';

import { SESSION_KEY } from '@/lib/auth';
import { navigateTo } from '@/lib/browser';

import {
  changeSessionInAnotherTab,
  makeSession,
  storeSession,
  testAuthConfig,
} from '@test/support/fixtures';

import { useAuth } from './use-auth';

jest.mock('@/lib/browser');

const navigateMock = jest.mocked(navigateTo);
const EXPIRED = 'Your session has expired. Please sign in again.';

function renderAuth() {
  return renderHook(() => useAuth(testAuthConfig));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  navigateMock.mockReset();
});

describe('useAuth', () => {
  it('is signed out without a stored session', () => {
    const { result } = renderAuth();
    expect(result.current).toMatchObject({ status: 'signed-out', session: null, notice: null });
  });

  it('restores a stored session', () => {
    const session = makeSession();
    storeSession(session);

    expect(renderAuth().result.current).toMatchObject({ status: 'signed-in', session });
  });

  it('treats a stored session that has expired as signed out, with a notice', () => {
    storeSession(makeSession({ expiresAt: Date.now() - 1 }));

    expect(renderAuth().result.current).toMatchObject({
      status: 'signed-out',
      session: null,
      notice: EXPIRED,
    });
  });

  it('starts the Cognito flow for the chosen mode', async () => {
    const { result } = renderAuth();

    act(() => {
      result.current.signIn('sign-up');
    });

    // PKCE hashing is asynchronous.
    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledTimes(1);
    });
    expect(new URL(navigateMock.mock.calls[0]?.[0] ?? '').pathname).toBe('/signup');
  });

  it('explains when the browser cannot start sign-in securely', async () => {
    const realCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
    try {
      const { result } = renderAuth();

      act(() => {
        result.current.signIn('sign-in');
      });

      await waitFor(() => {
        expect(result.current.notice).toBe(
          'This browser could not start sign-in securely. Open the site over HTTPS.',
        );
      });
      expect(navigateMock).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: realCrypto, configurable: true });
    }
  });

  it('signs out locally and at Cognito', () => {
    storeSession(makeSession());
    const { result } = renderAuth();

    act(() => {
      result.current.signOut();
    });

    expect(result.current.status).toBe('signed-out');
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(new URL(navigateMock.mock.calls[0]?.[0] ?? '').pathname).toBe('/logout');
  });

  it('drops the session the API rejected and says why', () => {
    storeSession(makeSession({ accessToken: 'current' }));
    const { result } = renderAuth();

    act(() => {
      result.current.expire('current');
    });

    expect(result.current).toMatchObject({ status: 'signed-out', notice: EXPIRED });
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('ignores a late 401 for a token that was already replaced', () => {
    storeSession(makeSession({ accessToken: 'newer' }));
    const { result } = renderAuth();

    act(() => {
      result.current.expire('older');
    });

    expect(result.current).toMatchObject({ status: 'signed-in', notice: null });
  });

  it('ignores a late 401 after the user has signed out', () => {
    const { result } = renderAuth();
    act(() => {
      result.current.expire('older');
    });
    expect(result.current.notice).toBeNull();
  });

  it('follows sign-in and sign-out in other tabs', () => {
    const { result } = renderAuth();

    act(() => {
      changeSessionInAnotherTab(makeSession({ email: 'bob@example.com' }));
    });
    expect(result.current.session?.email).toBe('bob@example.com');

    act(() => {
      changeSessionInAnotherTab(null);
    });
    expect(result.current.status).toBe('signed-out');
  });
});
