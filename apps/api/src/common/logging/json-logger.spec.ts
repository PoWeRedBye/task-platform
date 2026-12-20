import { jest } from '@jest/globals';

import { captureLogs } from '../../../test/support/fakes.js';
import { runWithRequestContext } from '../context/index.js';
import { JsonLogger } from './json-logger.js';

describe('JsonLogger', () => {
  it('writes structured JSON lines with timestamp, level and fields', () => {
    const { lines } = captureLogs();
    new JsonLogger('info').info('hello', { path: '/tasks' });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 'info', message: 'hello', path: '/tasks' });
    expect(new Date(String(lines[0]?.timestamp)).toISOString()).toBe(lines[0]?.timestamp);
  });

  it('filters messages below the configured level', () => {
    const { lines } = captureLogs();
    const logger = new JsonLogger('warn');
    logger.debug('d');
    logger.verbose('v');
    logger.log('i');
    logger.info('structured', { path: '/x' });
    logger.warn('w');
    logger.error('e');
    logger.fatal('f');
    expect(lines.map((line) => line.message)).toEqual(['w', 'e', 'f']);
    expect(logger.isEnabled('debug')).toBe(false);
  });

  it('maps Nest logger arguments: trailing string is the context, earlier string is the stack', () => {
    const { lines } = captureLogs();
    new JsonLogger('debug').error('boom', 'Error: boom\n    at x', 'ExceptionsHandler');
    expect(lines[0]).toMatchObject({
      level: 'error',
      message: 'boom',
      stack: 'Error: boom\n    at x',
      context: 'ExceptionsHandler',
    });
  });

  it('merges object parameters and serialises non-string messages', () => {
    const { lines } = captureLogs();
    const logger = new JsonLogger('debug');
    logger.log({ some: 'object' }, { extra: 1 });
    logger.debug('with array', [1, 2]);
    expect(lines[0]).toMatchObject({ level: 'info', message: '{"some":"object"}', extra: 1 });
    expect(lines[1]).toMatchObject({ level: 'debug', message: 'with array' });
  });

  it('serialises Error instances with name, message and stack', () => {
    const { lines } = captureLogs();
    new JsonLogger('info').error(new TypeError('bad'), { path: '/x' });
    expect(lines[0]).toMatchObject({
      level: 'error',
      message: 'bad',
      path: '/x',
      error: { name: 'TypeError', message: 'bad' },
    });
  });

  it('writes one line per entry to stdout', () => {
    const write = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    new JsonLogger().info('to stdout');
    expect(write).toHaveBeenCalledWith(expect.stringMatching(/^\{.*"message":"to stdout".*\}\n$/));
  });

  it('never lets caller fields replace the standard ones', () => {
    const { lines } = captureLogs();
    runWithRequestContext({ requestId: 'req-1' }, () => {
      new JsonLogger('info').info('real', {
        level: 'error',
        message: 'fake',
        requestId: 'forged',
        timestamp: 'never',
      });
    });
    expect(lines[0]).toMatchObject({ level: 'info', message: 'real', requestId: 'req-1' });
    expect(lines[0]?.timestamp).not.toBe('never');
  });

  it('keeps a request id passed as a field outside a request (e.g. captured earlier)', () => {
    const { lines } = captureLogs();
    new JsonLogger('info').info('late', { requestId: 'req-2', userId: 'user-2' });
    expect(lines[0]).toMatchObject({ requestId: 'req-2', userId: 'user-2' });
  });

  it('stamps lines inside a request with the request id and user id', () => {
    const logs = captureLogs();
    const logger = new JsonLogger('info');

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
