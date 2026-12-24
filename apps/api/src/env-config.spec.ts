import { TEST_ENV } from '../test/support/test-env.js';
import { loadConfig } from './env-config.js';

describe('loadConfig', () => {
  it('reads the service configuration with port 3000 by default', () => {
    expect(loadConfig(TEST_ENV)).toMatchObject({
      PORT: 3000,
      DATABASE_URL: TEST_ENV.DATABASE_URL,
      COGNITO_ISSUER: TEST_ENV.COGNITO_ISSUER,
    });
  });

  it('fails fast on an invalid environment', () => {
    expect(() => loadConfig({})).toThrow(/^Invalid configuration: /);
  });
});
