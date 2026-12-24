import { jest } from '@jest/globals';

/**
 * Captures what JsonLogger writes to stdout as parsed JSON lines for the rest of the test.
 * Restore the spy after each test (`jest.restoreAllMocks()` in the Jest setup).
 */
export function captureLogs(): { lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  jest.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
    for (const line of String(chunk).split('\n')) {
      if (line.startsWith('{')) lines.push(JSON.parse(line) as Record<string, unknown>);
    }
    return true;
  });
  return { lines };
}
