"use client";

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";

// Client queries derived from the user's bank connections. Server actions and
// router.refresh() never touch the TanStack cache, so invalidate these explicitly.
const CONNECTION_QUERY_KEYS = [["accessTokenValid"], ["home", "connection-health"]];

export function useInvalidateConnectionQueries() {
  const queryClient = useQueryClient();

  return useCallback(() => {
    for (const queryKey of CONNECTION_QUERY_KEYS) {
      queryClient.invalidateQueries({ queryKey });
    }
  }, [queryClient]);
}
