import { ApiError } from './api-client';
import { errorMessage, loadStateOf } from './query-state';

const query = { data: undefined, error: null, isError: false, isFetching: false };

describe('loadStateOf', () => {
  it.each([
    ['loading while nothing arrived yet', { ...query, isFetching: true }, 'loading'],
    [
      'ready once data is there, also while refetching',
      { ...query, data: [], isFetching: true },
      'ready',
    ],
    ['error after a failed fetch', { ...query, isError: true }, 'error'],
    [
      'loading again while retrying after an error',
      { ...query, isError: true, isFetching: true },
      'loading',
    ],
  ])('is %s', (_label, state, expected) => {
    expect(loadStateOf(state)).toBe(expected);
  });
});

describe('errorMessage', () => {
  it('shows ApiError messages and hides anything else', () => {
    expect(errorMessage(new ApiError('Offline', null), 'Fallback')).toBe('Offline');
    expect(errorMessage(new Error('stack trace'), 'Fallback')).toBe('Fallback');
  });
});
