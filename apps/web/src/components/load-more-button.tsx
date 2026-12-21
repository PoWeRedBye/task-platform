interface LoadMoreButtonProps {
  loading: boolean;
  /** Why the last attempt failed, shown above the button. */
  error: string | null;
  onLoadMore: () => void;
}

/** Loads the next (older) page of tasks. */
export function LoadMoreButton({ loading, error, onLoadMore }: Readonly<LoadMoreButtonProps>) {
  return (
    <div className="load-more">
      {error && (
        <p className="load-more__error" role="alert">
          {error}
        </p>
      )}
      <button
        className="button button--secondary"
        type="button"
        disabled={loading}
        onClick={onLoadMore}
      >
        {loading ? 'Loading…' : 'Load more'}
      </button>
    </div>
  );
}
