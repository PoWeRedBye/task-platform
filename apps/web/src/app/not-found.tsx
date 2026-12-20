import Link from 'next/link';

// Replaces Next's default 404 page, which ships inline <style> and style attributes that the
// Content-Security-Policy (no 'unsafe-inline') would block.
export default function NotFoundPage() {
  return (
    <main className="page">
      <section className="card">
        <h1 className="card__title">Page not found</h1>
        <p>
          <Link href="/">Back to your tasks</Link>
        </p>
      </section>
    </main>
  );
}
