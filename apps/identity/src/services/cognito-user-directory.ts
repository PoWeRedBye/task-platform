import type { CognitoConfig } from '@task-platform/nest-common';
import {
  ForbiddenError,
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
} from '@task-platform/nest-common';

import { UserDirectory } from './user-directory.js';

const REQUEST_TIMEOUT_MS = 5_000;

/** Errors of GetUser that mean "this token no longer identifies a user" (→ 401). */
const TOKEN_ERRORS = new Set(['NotAuthorizedException', 'UserNotFoundException']);

interface GetUserResponse {
  UserAttributes?: { Name: string; Value?: string }[];
}

/**
 * Reads the caller's attributes with the user pool's GetUser call, authorised by their own access
 * token (no AWS credentials needed). The endpoint is the issuer's origin: cognito-local
 * (http://localhost:9229) or https://cognito-idp.<region>.amazonaws.com.
 */
export class CognitoUserDirectory extends UserDirectory {
  private readonly endpoint: string;

  constructor(config: CognitoConfig) {
    super();
    this.endpoint = `${new URL(config.COGNITO_ISSUER).origin}/`;
  }

  async verifiedEmail(accessToken: string): Promise<string> {
    const attributes = await this.getUser(accessToken);
    const email = attributes.get('email');
    if (!email) throw new ForbiddenError('Your account has no email address');
    // cognito-local leaves email_verified unset after a confirmed sign-up; a real pool sets it.
    // Only an address the pool explicitly marks unverified (e.g. just changed) is refused.
    if (attributes.get('email_verified') === 'false') {
      throw new ForbiddenError('Confirm your email address first');
    }
    return email.toLowerCase();
  }

  private async getUser(accessToken: string): Promise<Map<string, string>> {
    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-amz-json-1.1',
          'x-amz-target': 'AWSCognitoIdentityProviderService.GetUser',
        },
        body: JSON.stringify({ AccessToken: accessToken }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (cause) {
      throw new IdentityProviderUnavailableError({ cause });
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const type = errorType(body);
      if (TOKEN_ERRORS.has(type)) throw new InvalidAccessTokenError();
      throw new IdentityProviderUnavailableError({
        cause: new Error(`GetUser failed: ${String(response.status)} ${type}`),
      });
    }
    const attributes = (body as GetUserResponse | null)?.UserAttributes ?? [];
    return new Map(attributes.map(({ Name, Value }) => [Name, Value ?? '']));
  }
}

/** `__type` of an error reply, without the namespace AWS may prefix (`…#NotAuthorizedException`). */
function errorType(body: unknown): string {
  if (typeof body !== 'object' || body === null || !('__type' in body)) return 'unknown';
  return String(body.__type).split('#').at(-1) ?? 'unknown';
}
