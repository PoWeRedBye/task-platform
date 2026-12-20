import { render, screen } from '@testing-library/react';

import { HealthIndicator } from './health-indicator';

describe('HealthIndicator', () => {
  it.each([
    ['checking', 'Checking API…'],
    ['online', 'API online'],
    ['offline', 'API unreachable'],
  ] as const)('shows %s as "%s"', (state, label) => {
    render(<HealthIndicator state={state} />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(label);
    expect(status).toHaveClass(`health--${state}`);
  });
});
