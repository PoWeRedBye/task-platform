/** Minimal valid environment for tests: no real database or Cognito pool is contacted. */
export const TEST_ENV = {
  DATABASE_URL: 'postgresql://test:test@localhost:5432/task_platform_test',
  COGNITO_ISSUER: 'http://localhost:9229/local_testpool',
  COGNITO_CLIENT_ID: 'testclient0123456789',
} as const;
