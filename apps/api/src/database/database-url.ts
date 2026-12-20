import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

/**
 * In AWS the MongoDB connection string is an SSM Parameter Store SecureString, so it is in
 * neither the Lambda configuration nor the Terraform state: the function gets only the
 * parameter name (DATABASE_URL_PARAMETER) and reads the value once per execution environment,
 * before the app is built. A DATABASE_URL that is already set (local development, the Docker
 * emulator, tests) wins and SSM is not called.
 */
export async function resolveDatabaseUrl(): Promise<void> {
  const parameterName = process.env.DATABASE_URL_PARAMETER;
  if (process.env.DATABASE_URL || !parameterName) return;

  const { Parameter } = await new SSMClient({}).send(
    new GetParameterCommand({ Name: parameterName, WithDecryption: true }),
  );
  if (!Parameter?.Value) throw new Error(`SSM parameter ${parameterName} has no value`);
  process.env.DATABASE_URL = Parameter.Value;
}
