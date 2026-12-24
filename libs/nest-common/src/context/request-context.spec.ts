import { setTimeout as delay } from 'node:timers/promises';

import { getRequestContext, runWithRequestContext } from './request-context.js';

describe('request context', () => {
  it('is undefined outside a request', () => {
    expect(getRequestContext()).toBeUndefined();
  });

  it('follows the request across awaits', async () => {
    const seen = await runWithRequestContext({ requestId: 'r1' }, async () => {
      await delay(1);
      return getRequestContext()?.requestId;
    });
    expect(seen).toBe('r1');
    expect(getRequestContext()).toBeUndefined();
  });

  it('keeps concurrent requests apart', async () => {
    const run = (id: string, wait: number) =>
      runWithRequestContext({ requestId: id }, async () => {
        await delay(wait);
        return getRequestContext()?.requestId;
      });
    await expect(Promise.all([run('slow', 10), run('fast', 1)])).resolves.toEqual(['slow', 'fast']);
  });
});
