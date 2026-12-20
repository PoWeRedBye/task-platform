interface ErrorPanelProps {
  message: string;
  /** Shows a "Try again" button when set. */
  onRetry?: () => void;
}

export function ErrorPanel({ message, onRetry }: Readonly<ErrorPanelProps>) {
  return (
    <div className="panel panel--error" role="alert">
      <p>{message}</p>
      {onRetry ? (
        <button className="button button--secondary" type="button" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}
