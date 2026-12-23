import { TEST_ENV } from './test-env.js';

// Unit tests never talk to a real database or Cognito: values only have to pass config validation.
process.env.DATABASE_URL ??= TEST_ENV.DATABASE_URL;
process.env.COGNITO_ISSUER ??= TEST_ENV.COGNITO_ISSUER;
process.env.COGNITO_CLIENT_ID ??= TEST_ENV.COGNITO_CLIENT_ID;
process.env.LOG_LEVEL ??= 'error';
