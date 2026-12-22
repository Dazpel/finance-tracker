"use client";

import { useEffect } from "react";

interface GlobalErrorProps {
  error: unknown;
  retry: () => void;
}

// Replaces the root layout, so globals.css and the HeroUI providers are not available here.
export default function GlobalError({ error, retry }: GlobalErrorProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ colorScheme: "light dark", fontFamily: "system-ui, sans-serif" }}>
        <title>MoneyEye</title>
        <main style={{ padding: "4rem 1rem", textAlign: "center" }}>
          <h1>Something went wrong</h1>
          <p>We couldn&apos;t load MoneyEye. Please try again.</p>
          <button type="button" onClick={() => retry()}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
