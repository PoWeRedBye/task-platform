import { jest } from '@jest/globals';

import { captureLogs } from '../../../test/support/fakes.js';
import { runWithRequestContext } from '../context/request-context.js';
import { JsonLogger } from './json-logger.js';

describe('JsonLogger', () => {
  it('writes structured JSON lines with timestamp, level and fields', () => {
    const { lines, write } = captureLogs();
    new JsonLogger('info', write).info('hello', { requestId: 'abc' });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 'info', message: 'hello', requestId: 'abc' });
    expect(new Date(String(lines[0]?.timestamp)).toISOString()).toBe(lines[0]?.timestamp);
  });

  it('filters messages below the configured level', () => {
    const { lines, write } = captureLogs();
    const logger = new JsonLogger('warn', write);
    logger.debug('d');
    logger.verbose('v');
    logger.log('i');
    logger.warn('w');
    logger.error('e');
    logger.fatal('f');
    expect(lines.map((line) => line.message)).toEqual(['w', 'e', 'f']);
    expect(logger.isEnabled('debug')).toBe(false);
  });

  it('maps Nest logger arguments: trailing string is the context, earlier string is the stack', () => {
    const { lines, write } = captureLogs();
    new JsonLogger('debug', write).error('boom', 'Error: boom\n    at x', 'ExceptionsHandler');
    expect(lines[0]).toMatchObject({
      level: 'error',
      message: 'boom',
      stack: 'Error: boom\n    at x',
      context: 'ExceptionsHandler',
    });
  });

  it('merges object parameters and serialises non-string messages', () => {
    const { lines, write } = captureLogs();
    const logger = new JsonLogger('debug', write);
    logger.log({ some: 'object' }, { extra: 1 });
    logger.debug('with array', [1, 2]);
    expect(lines[0]).toMatchObject({ level: 'info', message: '{"some":"object"}', extra: 1 });
    expect(lines[1]).toMatchObject({ level: 'debug', message: 'with array' });
  });

  it('serialises Error instances with name, message and stack', () => {
    const { lines, write } = captureLogs();
    new JsonLogger('info', write).error(new TypeError('bad'), { path: '/x' });
    expect(lines[0]).toMatchObject({
      level: 'error',
      message: 'bad',
      path: '/x',
      error: { name: 'TypeError', message: 'bad' },
    });
  });

  it('writes to stdout by default', () => {
    const spy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      new JsonLogger().info('to stdout');
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('"message":"to stdout"'));
    } finally {
      spy.mockRestore();
    }
  });

  it('stamps lines inside a request with the request id and user id', () => {
    const logs = captureLogs();
    const logger = new JsonLogger('info', logs.write);

    runWithRequestContext({ requestId: 'req-42', userId: 'user-7' }, () => {
      logger.info('inside');
      logger.error(new Error('boom'));
    });
    logger.info('outside');

    expect(logs.lines[0]).toMatchObject({
      message: 'inside',
      requestId: 'req-42',
      userId: 'user-7',
    });
    expect(logs.lines[1]).toMatchObject({ message: 'boom', requestId: 'req-42' });
    expect(logs.lines[2]).not.toHaveProperty('requestId');
  });
});
