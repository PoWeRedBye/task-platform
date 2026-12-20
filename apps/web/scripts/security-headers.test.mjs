import { buildHeadersFile } from './security-headers.mjs';

describe('buildHeadersFile', () => {
  it('allows connections only to the configured API origin', () => {
    const file = buildHeadersFile('https://abc.lambda-url.eu-north-1.on.aws/');

    expect(file).toContain("connect-src 'self' https://abc.lambda-url.eu-north-1.on.aws;");
    expect(file).not.toContain('localhost');
  });

  it('falls back to the local API when the variable is not set', () => {
    expect(buildHeadersFile(undefined)).toContain("connect-src 'self' http://localhost:3000;");
  });

  it('allows the Cognito token endpoint when sign-in is configured', () => {
    const file = buildHeadersFile(
      'https://api.example.com',
      'https://tp-auth.auth.eu-north-1.amazoncognito.com/',
    );
    expect(file).toContain(
      "connect-src 'self' https://api.example.com https://tp-auth.auth.eu-north-1.amazoncognito.com;",
    );
  });

  it('forbids framing and plugins', () => {
    const file = buildHeadersFile('https://api.example.com');

    expect(file).toContain("frame-ancestors 'none'");
    expect(file).toContain("object-src 'none'");
    expect(file).toContain('X-Frame-Options: DENY');
  });

  it('rejects an invalid API URL instead of writing a broken policy', () => {
    expect(() => buildHeadersFile('not a url')).toThrow();
  });

  it('caches hashed build assets immutably', () => {
    expect(buildHeadersFile(undefined)).toMatch(
      /\/_next\/static\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/,
    );
  });
});
