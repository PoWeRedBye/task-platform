import { screen } from '@testing-library/react';

import { publicApiClient } from '@/lib/api-client';

import { healthy } from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { AppShell } from './app-shell';

jest.mock('@/lib/browser');
jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual<typeof import('@/lib/api-client')>('@/lib/api-client'),
  publicApiClient: { getHealth: jest.fn() },
}));

const getHealth = jest.mocked(publicApiClient.getHealth);
const savedEnv = { ...process.env };

beforeEach(() => {
  localStorage.clear();
  getHealth.mockResolvedValue(healthy);
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe('AppShell', () => {
  it('shows the API status and the sign-in panel', async () => {
    renderWithQuery(<AppShell />);

    expect(screen.getByRole('heading', { level: 1, name: 'Tasks' })).toBeInTheDocument();
    expect(await screen.findByText('API online')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('explains a build without sign-in configuration', async () => {
    delete process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
    renderWithQuery(<AppShell />);

    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in is not configured');
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
    await screen.findByText('API online');
  });
});
