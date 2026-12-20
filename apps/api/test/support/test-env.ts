/** Minimal valid environment for tests: no real database or Cognito pool is contacted. */
export const TEST_ENV = {
  DATABASE_URL: 'mongodb://localhost:27017/task-platform-test',
  COGNITO_USER_POOL_ID: 'eu-north-1_TestPool01',
  COGNITO_CLIENT_ID: 'testclient0123456789',
} as const;
