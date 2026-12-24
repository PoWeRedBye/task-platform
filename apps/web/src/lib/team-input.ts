import { GROUP_NAME_MAX_LENGTH } from '@task-platform/api-types-generator';

type Check = { ok: true; value: string } | { ok: false; error: string };

/**
 * Client-side mirror of the identity service's CreateGroupRequestDto rules, for instant
 * feedback. The service stays the authority; the limit comes from the generated contract.
 */
export function checkGroupName(raw: string): Check {
  const value = raw.trim();
  if (value.length === 0) return { ok: false, error: 'Name must not be empty' };
  if (value.length > GROUP_NAME_MAX_LENGTH) {
    return { ok: false, error: `Name must be at most ${GROUP_NAME_MAX_LENGTH} characters` };
  }
  return { ok: true, value };
}

/** A rough address check (something@something.tld); the identity service validates properly. */
export function checkEmail(raw: string): Check {
  const value = raw.trim().toLowerCase();
  const [local, domain, ...rest] = value.split('@');
  const valid =
    rest.length === 0 &&
    Boolean(local) &&
    domain !== undefined &&
    !/\s/.test(value) &&
    domain.includes('.') &&
    !domain.startsWith('.') &&
    !domain.endsWith('.');
  return valid ? { ok: true, value } : { ok: false, error: 'Enter a valid email address' };
}
