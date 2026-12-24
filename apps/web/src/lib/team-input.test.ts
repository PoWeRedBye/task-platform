import { checkEmail, checkGroupName } from './team-input';

describe('checkGroupName', () => {
  it('trims the name', () => {
    expect(checkGroupName('  Platform team ')).toEqual({ ok: true, value: 'Platform team' });
  });

  it.each([
    ['', 'Name must not be empty'],
    ['   ', 'Name must not be empty'],
    ['x'.repeat(101), 'Name must be at most 100 characters'],
  ])('rejects %j', (raw, error) => {
    expect(checkGroupName(raw)).toEqual({ ok: false, error });
  });
});

describe('checkEmail', () => {
  it('trims and lower-cases the address', () => {
    expect(checkEmail('  Colleague@Example.COM ')).toEqual({
      ok: true,
      value: 'colleague@example.com',
    });
  });

  it.each([
    '',
    'colleague',
    '@example.com',
    'a@b',
    'a@b@c.com',
    'a b@example.com',
    'a@.com',
    'a@example.',
  ])('rejects %j', (raw) => {
    expect(checkEmail(raw)).toEqual({ ok: false, error: 'Enter a valid email address' });
  });
});
