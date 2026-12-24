import { defineConfig, devices } from '@playwright/test';

/** Values baked into the static export for the browser tests; e2e/support/fake-backend.ts serves them. */
export const E2E_BUILD_ENV = {
  NEXT_PUBLIC_API_URL: 'https://api.e2e.test',
  NEXT_PUBLIC_IDENTITY_URL: 'https://identity.e2e.test',
  NEXT_PUBLIC_COGNITO_ENDPOINT: 'https://auth.e2e.test',
  NEXT_PUBLIC_COGNITO_CLIENT_ID: 'e2e-client',
};

const PORT = 4173;
const isCi = Boolean(process.env.CI);

/**
 * The production build (static export with its real CSP and security headers) in Chromium,
 * against a fake API, identity service and user pool (page.route). Runs in CI for every change.
 */
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: isCi,
  // No retries: a test that fails once fails the run, it is never reported green as "flaky".
  retries: 0,
  // In CI: every test with ✓/✘ in the log (list), failures as annotations (github), and the
  // HTML report that the jobs upload on failure.
  reporter: isCi ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    {
      name: 'browser',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${String(PORT)}` },
    },
  ],
  webServer: {
    command: `pnpm run build && node e2e/support/static-server.ts ${String(PORT)}`,
    url: `http://localhost:${String(PORT)}/`,
    env: { ...process.env, ...E2E_BUILD_ENV },
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: 'ignore',
  },
});
