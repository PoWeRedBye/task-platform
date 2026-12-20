/**
 * @jest-environment node
 */
// jsdom's window.location cannot navigate or be spied on, so this runs in Node with a stub window.
import { navigateTo, replaceLocation } from './browser';

const location = { assign: jest.fn(), replace: jest.fn() };

beforeAll(() => {
  Object.defineProperty(globalThis, 'window', { value: { location }, configurable: true });
});

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'window');
});

describe('browser navigation', () => {
  it('navigateTo opens the URL as a new history entry', () => {
    navigateTo('https://auth.example/login');
    expect(location.assign).toHaveBeenCalledWith('https://auth.example/login');
  });

  it('replaceLocation replaces the current history entry', () => {
    replaceLocation('/');
    expect(location.replace).toHaveBeenCalledWith('/');
  });
});
