"use client";

import { Button } from "@heroui/react";

type LoadErrorProps = {
  message: string;
  onRetry: () => void;
  isRetrying?: boolean;
};

// Short "it failed" line with a retry. `message` must be fixed UI text, never
// the text of a server error.
export default function LoadError({ message, onRetry, isRetrying = false }: LoadErrorProps) {
  return (
    <div role="alert" className="flex items-center gap-4">
      <p className="text-danger">{message}</p>
      <Button size="sm" variant="flat" onPress={onRetry} isLoading={isRetrying}>
        Retry
      </Button>
    </div>
  );
}
