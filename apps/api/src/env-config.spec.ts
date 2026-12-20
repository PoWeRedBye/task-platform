import { InvalidConfigError, loadConfig } from './env-config.js';

const validEnv = {
  DATABASE_URL: 'mongodb+srv://user:secret@cluster.example.net/db',
  COGNITO_USER_POOL_ID: 'eu-north-1_AbC123xyz',
  COGNITO_CLIENT_ID: '1example23456789abcdefghij',
};

describe('loadConfig', () => {
  it('applies defaults for optional variables', () => {
    expect(loadConfig(validEnv)).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: validEnv.DATABASE_URL,
      COGNITO_USER_POOL_ID: validEnv.COGNITO_USER_POOL_ID,
      COGNITO_CLIENT_ID: validEnv.COGNITO_CLIENT_ID,
      CORS_ORIGINS: ['http://localhost:3001'],
      LOG_LEVEL: 'info',
      TASKS_LIST_LIMIT: 1000,
      PRISMA_LOG_QUERIES: false,
    });
  });

  it('parses explicit values', () => {
    const config = loadConfig({
      ...validEnv,
      NODE_ENV: 'production',
      PORT: '8080',
      CORS_ORIGINS: ' https://a.example , https://b.example ,',
      LOG_LEVEL: 'warn',
      TASKS_LIST_LIMIT: '50',
      PRISMA_LOG_QUERIES: 'true',
    });
    expect(config).toMatchObject({
      NODE_ENV: 'production',
      PORT: 8080,
      CORS_ORIGINS: ['https://a.example', 'https://b.example'],
      LOG_LEVEL: 'warn',
      TASKS_LIST_LIMIT: 50,
      PRISMA_LOG_QUERIES: true,
    });
  });

  it('fails fast when DATABASE_URL is missing', () => {
    expect(() => loadConfig({})).toThrow(InvalidConfigError);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('rejects non-MongoDB connection strings', () => {
    expect(() => loadConfig({ ...validEnv, DATABASE_URL: 'postgres://localhost/db' })).toThrow(
      /DATABASE_URL: DATABASE_URL must be a MongoDB connection string/,
    );
  });

  it.each([
    ['PORT', 'abc'],
    ['PORT', '70000'],
    ['LOG_LEVEL', 'trace'],
    ['TASKS_LIST_LIMIT', '0'],
    ['PRISMA_LOG_QUERIES', 'yes'],
  ])('rejects invalid %s=%s', (name, value) => {
    expect(() => loadConfig({ ...validEnv, [name]: value })).toThrow(InvalidConfigError);
  });

  it('never echoes secret values in the error message', () => {
    const env = { ...validEnv, DATABASE_URL: 'redis://user:topsecret@host' };
    expect.assertions(2);
    try {
      loadConfig(env);
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidConfigError);
      expect((error as Error).message).not.toContain('topsecret');
    }
  });

  it.each([
    ['COGNITO_USER_POOL_ID', undefined, /COGNITO_USER_POOL_ID is required/],
    ['COGNITO_USER_POOL_ID', 'not-a-pool', /COGNITO_USER_POOL_ID must look like/],
    ['COGNITO_CLIENT_ID', undefined, /COGNITO_CLIENT_ID is required/],
    ['COGNITO_CLIENT_ID', 'has spaces', /COGNITO_CLIENT_ID must be alphanumeric/],
  ])('rejects %s=%s', (name, value, message) => {
    expect(() => loadConfig({ ...validEnv, [name]: value })).toThrow(message);
  });
});
