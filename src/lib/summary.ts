// Savings summary over finished (Done) results.
import type { QueueItem } from "@/core/types";

export type ResultSummary = {
  count: number;
  originalBytes: number;
  resultBytes: number;
  savedBytes: number;
  savedPercent: number;
};

export function summarizeResults(items: readonly QueueItem[]): ResultSummary {
  let count = 0;
  let originalBytes = 0;
  let resultBytes = 0;
  for (const item of items) {
    if (item.status.state !== "done") {
      continue;
    }
    count += 1;
    originalBytes += item.file.size;
    resultBytes += item.status.bytes;
  }
  const savedBytes = originalBytes - resultBytes;
  const savedPercent = originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 100) : 0;
  return { count, originalBytes, resultBytes, savedBytes, savedPercent };
}
