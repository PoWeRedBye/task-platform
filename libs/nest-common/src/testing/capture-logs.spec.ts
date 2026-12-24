import { captureLogs } from './capture-logs.js';

describe('captureLogs', () => {
  it('collects JSON lines written to stdout and ignores other output', () => {
    const logs = captureLogs();

    process.stdout.write('{"level":"info","message":"a"}\nplain text\n');
    process.stdout.write(Buffer.from('{"level":"warn","message":"b"}\n'));

    expect(logs.lines).toEqual([
      { level: 'info', message: 'a' },
      { level: 'warn', message: 'b' },
    ]);
  });
});
