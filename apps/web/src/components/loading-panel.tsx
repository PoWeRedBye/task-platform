interface LoadingPanelProps {
  label: string;
}

export function LoadingPanel({ label }: Readonly<LoadingPanelProps>) {
  return (
    <div className="panel panel--muted" aria-busy="true" role="status">
      {label}
    </div>
  );
}
