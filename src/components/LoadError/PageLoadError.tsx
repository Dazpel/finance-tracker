"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import LoadError from "./LoadError";

// LoadError for server components: retrying re-runs the page on the server.
export default function PageLoadError({ message }: { message: string }) {
  const router = useRouter();
  const [isRetrying, startTransition] = useTransition();

  return (
    <LoadError
      message={message}
      isRetrying={isRetrying}
      onRetry={() => startTransition(() => router.refresh())}
    />
  );
}
