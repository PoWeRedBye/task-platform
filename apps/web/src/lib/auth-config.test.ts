import { readAuthConfig } from './auth-config';

describe('readAuthConfig', () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
  });

  it('reads the build-time configuration', () => {
    expect(readAuthConfig()).toEqual({
      domain: 'https://tp-auth.auth.eu-north-1.amazoncognito.com',
      clientId: 'client123',
      googleEnabled: false,
    });
  });

  it('trims whitespace and a trailing slash and reads the Google flag', () => {
    process.env.NEXT_PUBLIC_COGNITO_DOMAIN = ' https://tp.auth.eu-north-1.amazoncognito.com/ ';
    process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID = ' abc ';
    process.env.NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED = 'true';

    expect(readAuthConfig()).toEqual({
      domain: 'https://tp.auth.eu-north-1.amazoncognito.com',
      clientId: 'abc',
      googleEnabled: true,
    });
  });

  it.each(['NEXT_PUBLIC_COGNITO_DOMAIN', 'NEXT_PUBLIC_COGNITO_CLIENT_ID'])(
    'returns null while %s is missing or blank',
    (name) => {
      process.env[name] = ' ';
      expect(readAuthConfig()).toBeNull();
      Reflect.deleteProperty(process.env, name);
      expect(readAuthConfig()).toBeNull();
    },
  );
});
