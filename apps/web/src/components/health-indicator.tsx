import type { HealthState } from '@/hooks/use-health';

const LABELS: Record<HealthState, string> = {
  checking: 'Checking API…',
  online: 'API online',
  offline: 'API unreachable',
};

interface HealthIndicatorProps {
  state: HealthState;
}

export function HealthIndicator({ state }: Readonly<HealthIndicatorProps>) {
  return (
    <p className={`health health--${state}`} role="status" aria-live="polite">
      <span className="health__dot" aria-hidden="true" />
      {LABELS[state]}
    </p>
  );
}
