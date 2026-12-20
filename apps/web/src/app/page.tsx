import { AppShell } from '@/components/app-shell';
import { QueryProvider } from '@/components/query-provider';

export default function HomePage() {
  return (
    <QueryProvider>
      <AppShell />
    </QueryProvider>
  );
}
