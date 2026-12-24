/** The user pool whose access tokens a service accepts. */
export interface CognitoConfig {
  /** `<endpoint>/<user pool id>`, e.g. http://localhost:9229/local_taskplatform. */
  COGNITO_ISSUER: string;
  /** App client the web app signs in with. */
  COGNITO_CLIENT_ID: string;
}
