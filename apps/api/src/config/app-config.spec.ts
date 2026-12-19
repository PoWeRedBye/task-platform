import { InvalidConfigError, loadConfig } from './app-config.js';

const validEnv = { DATABASE_URL: 'mongodb+srv://user:secret@cluster.example.net/db' };

describe('loadConfig', () => {
  it('applies defaults for optional variables', () => {
    expect(loadConfig(validEnv)).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: validEnv.DATABASE_URL,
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
    expect(() => loadConfig({ DATABASE_URL: 'postgres://localhost/db' })).toThrow(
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
    const env = { DATABASE_URL: 'redis://user:topsecret@host' };
    expect.assertions(2);
    try {
      loadConfig(env);
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidConfigError);
      expect((error as Error).message).not.toContain('topsecret');
    }
  });
});
