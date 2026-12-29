"use client";

import { Button } from "@/components/ui/button";
import { QUALITY_FLOOR_MIN } from "@/core/config";
import { resolveMinQuality } from "@/core/quality-search";
import type { QueueItem, QueueStatus, Settings } from "@/core/types";
import { queueStore } from "@/lib/store";

type AttentionStatus = Extract<QueueStatus, { state: "attention" }>;

export type UnreachableActionsProps = {
  item: QueueItem;
  defaults: Settings;
  status: AttentionStatus;
};

export function UnreachableActions({ item, defaults, status }: UnreachableActionsProps) {
  if (status.reason !== "unreachable-target") {
    return null;
  }
  const effective = item.override ?? defaults;
  const canLowerFloor =
    status.format !== "png" &&
    resolveMinQuality(status.format, effective.minQuality) > QUALITY_FLOOR_MIN;
  const canConvert = status.format !== "webp";
  const canResize = !effective.allowResize;

  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1" data-testid="unreachable-actions">
      {canConvert ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            queueStore.setOverride(item.id, { format: "webp" });
            queueStore.retry(item.id);
          }}
        >
          Convert to WebP and retry
        </Button>
      ) : null}
      {canLowerFloor ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            queueStore.setOverride(item.id, { minQuality: QUALITY_FLOOR_MIN });
            queueStore.retry(item.id);
          }}
        >
          Lower floor to 30
        </Button>
      ) : null}
      {canResize ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            queueStore.setOverride(item.id, { allowResize: true });
            queueStore.retry(item.id);
          }}
        >
          Allow resizing and retry
        </Button>
      ) : null}
    </div>
  );
}
