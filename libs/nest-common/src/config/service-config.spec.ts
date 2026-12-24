import { loadServiceConfig } from './service-config.js';

const loadConfig = (env: NodeJS.ProcessEnv) => loadServiceConfig(env, 3000);

const validEnv = {
  DATABASE_URL: 'postgresql://user:secret@db.example.net:5432/tasks',
  COGNITO_ISSUER: 'https://cognito-idp.eu-north-1.amazonaws.com/eu-north-1_AbC123xyz',
  COGNITO_CLIENT_ID: '1example23456789abcdefghij',
};

describe('loadServiceConfig', () => {
  it('uses the default port of the service', () => {
    expect(loadServiceConfig(validEnv, 3002).PORT).toBe(3002);
  });

  it('applies defaults for optional variables', () => {
    expect(loadConfig(validEnv)).toEqual({
      PORT: 3000,
      DATABASE_URL: validEnv.DATABASE_URL,
      COGNITO_ISSUER: validEnv.COGNITO_ISSUER,
      COGNITO_CLIENT_ID: validEnv.COGNITO_CLIENT_ID,
      CORS_ORIGINS: ['http://localhost:3001'],
      LOG_LEVEL: 'info',
      PRISMA_LOG_QUERIES: false,
    });
  });

  it('parses explicit values', () => {
    const config = loadConfig({
      ...validEnv,
      PORT: '8080',
      CORS_ORIGINS: ' https://a.example , https://b.example ,',
      LOG_LEVEL: 'warn',
      PRISMA_LOG_QUERIES: 'true',
    });
    expect(config).toMatchObject({
      PORT: 8080,
      CORS_ORIGINS: ['https://a.example', 'https://b.example'],
      LOG_LEVEL: 'warn',
      PRISMA_LOG_QUERIES: true,
    });
  });

  it('fails fast when DATABASE_URL is missing', () => {
    expect(() => loadConfig({})).toThrow(/^Invalid configuration: /);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('rejects non-PostgreSQL connection strings', () => {
    expect(() => loadConfig({ ...validEnv, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL: DATABASE_URL must be a PostgreSQL connection string/,
    );
  });

  it('accepts both postgres:// and postgresql:// URLs', () => {
    expect(loadConfig({ ...validEnv, DATABASE_URL: 'postgres://u:p@localhost/db' })).toMatchObject({
      DATABASE_URL: 'postgres://u:p@localhost/db',
    });
  });

  it.each([
    ['PORT', 'abc'],
    ['PORT', '70000'],
    ['LOG_LEVEL', 'trace'],
    ['PRISMA_LOG_QUERIES', 'yes'],
  ])('rejects invalid %s=%s', (name, value) => {
    expect(() => loadConfig({ ...validEnv, [name]: value })).toThrow(/^Invalid configuration: /);
  });

  it('never echoes secret values in the error message', () => {
    const env = { ...validEnv, DATABASE_URL: 'redis://user:topsecret@host' };
    expect.assertions(2);
    try {
      loadConfig(env);
    } catch (error) {
      expect(error).toMatchObject({ name: 'InvalidConfigError' });
      expect((error as Error).message).not.toContain('topsecret');
    }
  });

  it.each([
    ['COGNITO_ISSUER', undefined, /COGNITO_ISSUER is required/],
    ['COGNITO_ISSUER', 'local_taskplatform', /COGNITO_ISSUER must look like/],
    [
      'COGNITO_ISSUER',
      'http://localhost:9229/local_taskplatform/',
      /COGNITO_ISSUER must look like/,
    ],
    ['COGNITO_CLIENT_ID', undefined, /COGNITO_CLIENT_ID is required/],
    ['COGNITO_CLIENT_ID', 'has spaces', /COGNITO_CLIENT_ID must be alphanumeric/],
  ])('rejects %s=%s', (name, value, message) => {
    expect(() => loadConfig({ ...validEnv, [name]: value })).toThrow(message);
  });
});
