"use client";

import { useSyncExternalStore } from "react";
import type { QueueState } from "@/lib/queue-store";
import { queueStore } from "@/lib/store";

export function useQueueState(): QueueState {
  return useSyncExternalStore(
    queueStore.subscribe,
    queueStore.getSnapshot,
    queueStore.getSnapshot,
  );
}
