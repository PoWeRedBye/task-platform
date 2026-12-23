'use client';

import { useMemo } from 'react';

import { AuthenticatedApp } from '@/components/authenticated-app';
import { ErrorPanel } from '@/components/error-panel';
import { HealthIndicator } from '@/components/health-indicator';
import { useHealth } from '@/hooks/use-health';
import { readAuthConfig } from '@/lib/auth-config';

export function AppShell() {
  const health = useHealth();
  const authConfig = useMemo(() => readAuthConfig(), []);

  return (
    <main className="page">
      <header className="page__header">
        <h1>Tasks</h1>
        <HealthIndicator state={health} />
      </header>
      {authConfig ? (
        <AuthenticatedApp config={authConfig} />
      ) : (
        <section className="card">
          <ErrorPanel message="Sign-in is not configured: set NEXT_PUBLIC_COGNITO_ENDPOINT and NEXT_PUBLIC_COGNITO_CLIENT_ID for the build." />
        </section>
      )}
    </main>
  );
}
