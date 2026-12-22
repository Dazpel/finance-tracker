"use client";

import { useEffect } from "react";
import { Button } from "@heroui/react";

interface ErrorPageProps {
  error: unknown;
  retry: () => void;
}

export default function ErrorPage({ error, retry }: ErrorPageProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex flex-col items-center gap-4 py-16 text-center">
      <h2 className="text-xl font-semibold">Something went wrong</h2>
      <p className="text-sm text-default-500">We couldn&apos;t load this page. Please try again.</p>
      <Button color="primary" onPress={() => retry()}>
        Try again
      </Button>
    </div>
  );
}
