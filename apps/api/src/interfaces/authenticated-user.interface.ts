/** The caller, as established from a verified access token. */
export interface AuthenticatedUser {
  /** Stable user id: the Cognito `sub` claim. Tasks are owned by this id. */
  id: string;
}
