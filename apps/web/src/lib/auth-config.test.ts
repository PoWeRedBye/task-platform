import { readAuthConfig } from './auth-config';

describe('readAuthConfig', () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
  });

  it('reads the build-time configuration', () => {
    expect(readAuthConfig()).toEqual({
      endpoint: 'http://cognito.example:9229',
      clientId: 'client123',
    });
  });

  it('trims whitespace and a trailing slash', () => {
    process.env.NEXT_PUBLIC_COGNITO_ENDPOINT = ' http://localhost:9229/ ';
    process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID = ' abc ';

    expect(readAuthConfig()).toEqual({ endpoint: 'http://localhost:9229', clientId: 'abc' });
  });

  it.each(['NEXT_PUBLIC_COGNITO_ENDPOINT', 'NEXT_PUBLIC_COGNITO_CLIENT_ID'])(
    'returns null while %s is missing or blank',
    (name) => {
      process.env[name] = ' ';
      expect(readAuthConfig()).toBeNull();
      Reflect.deleteProperty(process.env, name);
      expect(readAuthConfig()).toBeNull();
    },
  );
});
