import { FetchError } from 'aws-jwt-verify/error';
import type { Fetcher } from 'aws-jwt-verify/https';

/** How long one JWKS download may take before the request is answered with 503. */
const TIMEOUT_MS = 5_000;

/**
 * Downloads the issuer's JWKS with the global fetch. The library's own fetcher speaks only
 * HTTPS; cognito-local serves its keys over plain HTTP on localhost. Every failure is a
 * FetchError, so the verifier reports it as "identity provider unavailable" (503).
 */
export class JwksFetcher implements Fetcher {
  async fetch(uri: string): Promise<ArrayBuffer> {
    let response: Response;
    try {
      response = await fetch(uri, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (cause) {
      throw new FetchError(uri, cause);
    }
    if (!response.ok) throw new FetchError(uri, `status ${String(response.status)}`);
    return response.arrayBuffer();
  }
}
