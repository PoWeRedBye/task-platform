import { createHash } from 'node:crypto';

import { buildHeadersFile, inlineScriptHashes } from './security-headers.mjs';

describe('buildHeadersFile', () => {
  it('allows connections only to the configured API origin', () => {
    const file = buildHeadersFile('https://abc.lambda-url.eu-north-1.on.aws/', undefined, []);

    expect(file).toContain("connect-src 'self' https://abc.lambda-url.eu-north-1.on.aws;");
    expect(file).not.toContain('localhost');
  });

  it('falls back to the local API when the variable is not set', () => {
    expect(buildHeadersFile(undefined, undefined, [])).toContain(
      "connect-src 'self' http://localhost:3000;",
    );
  });

  it('allows the Cognito token endpoint when sign-in is configured', () => {
    const file = buildHeadersFile(
      'https://api.example.com',
      'https://tp-auth.auth.eu-north-1.amazoncognito.com/',
      [],
    );
    expect(file).toContain(
      "connect-src 'self' https://api.example.com https://tp-auth.auth.eu-north-1.amazoncognito.com;",
    );
  });

  it('forbids framing and plugins', () => {
    const file = buildHeadersFile('https://api.example.com', undefined, []);

    expect(file).toContain("frame-ancestors 'none'");
    expect(file).toContain("object-src 'none'");
    expect(file).toContain('X-Frame-Options: DENY');
  });

  it('rejects an invalid API URL instead of writing a broken policy', () => {
    expect(() => buildHeadersFile('not a url', undefined, [])).toThrow();
  });

  it('caches hashed build assets immutably', () => {
    expect(buildHeadersFile(undefined, undefined, [])).toMatch(
      /\/_next\/static\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/,
    );
  });

  it('allows inline scripts only by hash, never with unsafe-inline', () => {
    const file = buildHeadersFile('https://api.example.com', undefined, [
      "'sha256-b'",
      "'sha256-a'",
      "'sha256-b'",
    ]);

    expect(file).toContain("script-src 'self' 'sha256-a' 'sha256-b';");
    expect(file).toContain("style-src 'self';");
    expect(file).not.toContain('unsafe-inline');
  });
});

describe('inlineScriptHashes', () => {
  const sha256 = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

  it('hashes the exact body of each inline script', () => {
    const html =
      '<html><script>self.__next_f=[]</script><body><script id="x">push("é")</script></body></html>';

    expect(inlineScriptHashes(html)).toEqual([sha256('self.__next_f=[]'), sha256('push("é")')]);
  });

  it('skips external and empty scripts', () => {
    const html = '<script src="/_next/static/chunks/a.js" async=""></script><script></script>';

    expect(inlineScriptHashes(html)).toEqual([]);
  });
});
