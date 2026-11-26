"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="auth-screen">
      <section className="panel auth-card stack">
        <h1>Something broke</h1>
        <p>The page could not finish loading.</p>
        <button className="btn" type="button" onClick={reset}>Try again</button>
      </section>
    </main>
  );
}
