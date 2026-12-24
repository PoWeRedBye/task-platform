/** The caller, as established from a verified access token. */
export interface AuthenticatedUser {
  /** Stable user id: the Cognito `sub` claim. Tasks and group memberships are keyed by it. */
  id: string;
}
