import { jest } from '@jest/globals';

import { HealthController } from './healthcheck.controller.js';

describe('HealthController', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reports ok with process uptime in whole seconds', () => {
    jest.spyOn(process, 'uptime').mockReturnValue(1234.987);
    expect(new HealthController().check()).toEqual({ status: 'ok', uptime: 1234 });
  });
});
