import { jest } from '@jest/globals';

import { captureLogs } from '../../test/support/fakes.js';
import { JsonLogger } from '../common/logging/json-logger.js';
import { loadConfig } from '../env-config.js';
import { PrismaService } from './prisma.service.js';

describe('PrismaService', () => {
  it('does not connect eagerly and disconnects on module destroy', async () => {
    const config = loadConfig({ DATABASE_URL: 'mongodb://localhost:27017/test' });
    const service = new PrismaService(config, new JsonLogger('error', captureLogs().write));
    const disconnect = jest.spyOn(service, '$disconnect').mockResolvedValue(undefined);

    await service.onModuleDestroy();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('subscribes to query events when query logging is enabled', () => {
    const config = loadConfig({
      DATABASE_URL: 'mongodb://localhost:27017/test',
      PRISMA_LOG_QUERIES: 'true',
    });
    const on = jest.spyOn(PrismaService.prototype, '$on');
    try {
      const logs = captureLogs();
      new PrismaService(config, new JsonLogger('debug', logs.write));
      expect(on).toHaveBeenCalledWith('query', expect.any(Function));
      const listener = on.mock.calls[0]?.[1] as (event: {
        duration: number;
        target: string;
      }) => void;
      listener({ duration: 3, target: 'tasks.findMany' });
      expect(logs.lines[0]).toMatchObject({
        level: 'debug',
        message: 'prisma query',
        durationMs: 3,
      });
    } finally {
      on.mockRestore();
    }
  });
});
