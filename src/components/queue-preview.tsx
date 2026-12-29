"use client";

import { Badge } from "@/components/ui/badge";
import { useQueueState } from "@/components/use-queue-state";

export function QueuePreview() {
  const state = useQueueState();

  return (
    <section aria-labelledby="queue-heading" className="flex flex-col gap-3">
      <h2 id="queue-heading" className="text-lg font-medium">
        Queue{" "}
        {state.items.length > 0 ? (
          <span className="text-muted-foreground">({state.items.length})</span>
        ) : null}
      </h2>
      {state.items.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="queue-empty">
          No images yet. Add images to get started.
        </p>
      ) : (
        <ul data-testid="queue-list" className="flex flex-col gap-2">
          {state.items.map((item) => (
            <li
              key={item.id}
              data-testid="queue-item"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate font-medium">{item.file.name}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary">{item.inputFormat.toUpperCase()}</Badge>
                <span>
                  {item.width ?? "?"} × {item.height ?? "?"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
