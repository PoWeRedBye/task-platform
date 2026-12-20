import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { resolveDatabaseUrl } from './database-url.js';

const PARAMETER = '/task-platform/prod/database-url';
const URL_FROM_SSM = 'mongodb+srv://app:secret@cluster.example.net/task-platform';

describe('resolveDatabaseUrl', () => {
  const saved = { url: process.env.DATABASE_URL, parameter: process.env.DATABASE_URL_PARAMETER };

  beforeEach(() => {
    Reflect.deleteProperty(process.env, 'DATABASE_URL');
    Reflect.deleteProperty(process.env, 'DATABASE_URL_PARAMETER');
  });

  afterEach(() => {
    for (const [key, value] of [
      ['DATABASE_URL', saved.url],
      ['DATABASE_URL_PARAMETER', saved.parameter],
    ] as const) {
      if (value === undefined) Reflect.deleteProperty(process.env, key);
      else process.env[key] = value;
    }
  });

  it('reads the decrypted SecureString once and exposes it as DATABASE_URL', async () => {
    process.env.DATABASE_URL_PARAMETER = PARAMETER;
    const send = jest
      .spyOn(SSMClient.prototype, 'send')
      .mockResolvedValue({ Parameter: { Value: URL_FROM_SSM } } as never);

    await resolveDatabaseUrl();

    expect(process.env.DATABASE_URL).toBe(URL_FROM_SSM);
    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(GetParameterCommand);
    expect((command as GetParameterCommand).input).toEqual({
      Name: PARAMETER,
      WithDecryption: true,
    });
  });

  it('keeps an explicit DATABASE_URL and does not call SSM', async () => {
    process.env.DATABASE_URL = 'mongodb://localhost:27017/task-platform';
    process.env.DATABASE_URL_PARAMETER = PARAMETER;
    const send = jest.spyOn(SSMClient.prototype, 'send');

    await resolveDatabaseUrl();

    expect(process.env.DATABASE_URL).toBe('mongodb://localhost:27017/task-platform');
    expect(send).not.toHaveBeenCalled();
  });

  it('does nothing without a parameter name, so config validation reports the missing URL', async () => {
    const send = jest.spyOn(SSMClient.prototype, 'send');

    await resolveDatabaseUrl();

    expect(process.env.DATABASE_URL).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('fails when the parameter has no value', async () => {
    process.env.DATABASE_URL_PARAMETER = PARAMETER;
    jest.spyOn(SSMClient.prototype, 'send').mockResolvedValue({ Parameter: {} } as never);

    await expect(resolveDatabaseUrl()).rejects.toThrow(`SSM parameter ${PARAMETER} has no value`);
    expect(process.env.DATABASE_URL).toBeUndefined();
  });

  it('passes SSM errors through (the Lambda bootstrap retries on the next invocation)', async () => {
    process.env.DATABASE_URL_PARAMETER = PARAMETER;
    jest.spyOn(SSMClient.prototype, 'send').mockRejectedValue(new Error('AccessDenied') as never);

    await expect(resolveDatabaseUrl()).rejects.toThrow('AccessDenied');
  });
});
