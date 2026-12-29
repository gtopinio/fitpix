"use client";

import { useQueueState } from "@/components/use-queue-state";
import { formatBytes } from "@/lib/format";
import { summarizeResults } from "@/lib/summary";

export function ResultSummary() {
  const state = useQueueState();
  const summary = summarizeResults(state.items);
  if (summary.count === 0) {
    return null;
  }

  const increased = summary.savedBytes < 0;
  const magnitude = Math.abs(summary.savedBytes);
  const percent = Math.abs(summary.savedPercent);

  return (
    <section
      aria-label="Savings summary"
      data-testid="result-summary"
      className="grid gap-2 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-3"
    >
      <p data-testid="summary-original">
        <span className="text-muted-foreground">Original</span>{" "}
        <span className="font-medium">{formatBytes(summary.originalBytes)}</span>
      </p>
      <p data-testid="summary-result">
        <span className="text-muted-foreground">Compressed</span>{" "}
        <span className="font-medium">{formatBytes(summary.resultBytes)}</span>
      </p>
      <p data-testid="summary-savings">
        <span className="text-muted-foreground">
          {increased ? "Increased by" : "Saved"}
        </span>{" "}
        <span className="font-medium">
          {formatBytes(magnitude)} ({percent}%)
        </span>
      </p>
    </section>
  );
}
