import { createHash } from 'node:crypto';

import { buildHeadersFile, inlineScriptHashes } from './security-headers.mjs';

const urls = {
  apiUrl: 'https://api.example.com/',
  identityUrl: 'https://identity.example.com/',
};

describe('buildHeadersFile', () => {
  it('allows connections only to the configured API and identity origins', () => {
    const file = buildHeadersFile(urls, []);

    expect(file).toContain(
      "connect-src 'self' https://api.example.com https://identity.example.com;",
    );
    expect(file).not.toContain('localhost');
  });

  it('falls back to the local services when the variables are not set', () => {
    expect(buildHeadersFile({}, [])).toContain(
      "connect-src 'self' http://localhost:3000 http://localhost:3002;",
    );
  });

  it('allows the user pool endpoint when sign-in is configured', () => {
    const file = buildHeadersFile({ ...urls, cognitoEndpoint: 'http://localhost:9229/' }, []);
    expect(file).toContain(
      "connect-src 'self' https://api.example.com https://identity.example.com http://localhost:9229;",
    );
  });

  it('lists an origin shared by two services once', () => {
    const file = buildHeadersFile(
      { apiUrl: 'https://example.com/api', identityUrl: 'https://example.com/identity' },
      [],
    );
    expect(file).toContain("connect-src 'self' https://example.com;");
  });

  it('forbids framing and plugins', () => {
    const file = buildHeadersFile(urls, []);

    expect(file).toContain("frame-ancestors 'none'");
    expect(file).toContain("object-src 'none'");
    expect(file).toContain('X-Frame-Options: DENY');
  });

  it.each([
    ['API', { apiUrl: 'not a url' }],
    ['identity', { identityUrl: 'not a url' }],
  ])('rejects an invalid %s URL instead of writing a broken policy', (_name, bad) => {
    expect(() => buildHeadersFile(bad, [])).toThrow();
  });

  it('caches hashed build assets immutably', () => {
    expect(buildHeadersFile({}, [])).toMatch(
      /\/_next\/static\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/,
    );
  });

  it('allows inline scripts only by hash, never with unsafe-inline', () => {
    const file = buildHeadersFile(urls, ["'sha256-b'", "'sha256-a'", "'sha256-b'"]);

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
