import { Reflector } from '@nestjs/core';

import { IS_PUBLIC_KEY, Public } from './public.decorator.js';

class Routes {
  @Public()
  open(): void {
    // route handler stub
  }

  closed(): void {
    // route handler stub
  }
}

@Public()
class PublicController {}

describe('@Public()', () => {
  const reflector = new Reflector();

  it('marks a route handler as public', () => {
    expect(reflector.get<boolean>(IS_PUBLIC_KEY, Routes.prototype.open)).toBe(true);
    expect(reflector.get<boolean>(IS_PUBLIC_KEY, Routes.prototype.closed)).toBeUndefined();
  });

  it('marks a whole controller as public', () => {
    expect(reflector.get<boolean>(IS_PUBLIC_KEY, PublicController)).toBe(true);
  });
});
