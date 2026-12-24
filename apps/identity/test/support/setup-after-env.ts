import { afterEach, jest } from '@jest/globals';

// Undo jest.spyOn() after every test (e.g. the stdout spy of captureLogs).
afterEach(() => {
  jest.restoreAllMocks();
});
