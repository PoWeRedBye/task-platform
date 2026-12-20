interface EmptyStateProps {
  title: string;
  hint: string;
}

export function EmptyState({ title, hint }: Readonly<EmptyStateProps>) {
  return (
    <div className="panel panel--muted">
      <p className="empty__title">{title}</p>
      <p>{hint}</p>
    </div>
  );
}
