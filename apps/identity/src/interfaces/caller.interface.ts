/**
 * The signed-in user of a request: their id and the verified access token, which the service
 * passes to the user pool to read their email address.
 */
export interface Caller {
  id: string;
  accessToken: string;
}
