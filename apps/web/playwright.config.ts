import { defineConfig, devices } from '@playwright/test';

/** Values baked into the static export for the browser tests; e2e/support/fake-backend.ts serves them. */
export const E2E_BUILD_ENV = {
  NEXT_PUBLIC_API_URL: 'https://api.e2e.test',
  NEXT_PUBLIC_COGNITO_DOMAIN: 'https://auth.e2e.test',
  NEXT_PUBLIC_COGNITO_CLIENT_ID: 'e2e-client',
  NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED: 'false',
};

const PORT = 4173;
const isCi = Boolean(process.env.CI);

/**
 * Two projects:
 * - browser: the production build (static export with its real CSP and security headers) against
 *   a fake API and Cognito (page.route). Runs in CI for every change.
 * - live: the deployed site with a real user, after a deploy (`LIVE_URL`, `E2E_REFRESH_TOKEN`).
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
      testIgnore: 'live/**',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}` },
    },
    {
      name: 'live',
      testMatch: 'live/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: process.env.LIVE_URL ?? 'https://task-platform.pages.dev',
      },
    },
  ],
  // Only the browser project needs the local build; `--project=live` skips nothing here, so the
  // server starts only when E2E_LIVE is not set.
  webServer: process.env.E2E_LIVE
    ? undefined
    : {
        command: `pnpm run build && node e2e/support/static-server.ts ${String(PORT)}`,
        url: `http://localhost:${String(PORT)}/`,
        env: { ...process.env, ...E2E_BUILD_ENV },
        timeout: 300_000,
        reuseExistingServer: false,
        stdout: 'ignore',
      },
});
