"use client";

import {
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  Download,
  ImageOff,
  LoaderCircle,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { CompareDialog } from "@/components/compare-dialog";
import { OverrideDialog } from "@/components/override-dialog";
import { UnreachableActions } from "@/components/unreachable-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { QueueItem, Settings } from "@/core/types";
import { downloadBlob } from "@/lib/downloads";
import { formatBytes, formatLabel } from "@/lib/format";
import { queueStore } from "@/lib/store";
import { thumbnailClient } from "@/lib/thumbnail-client";

export type QueueRowProps = {
  item: QueueItem;
  defaults: Settings;
  downloadName: string | null;
};

function statusContent(status: QueueItem["status"]): ReactNode {
  switch (status.state) {
    case "ready":
      return (
        <>
          <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
          <span>Ready</span>
        </>
      );
    case "queued":
      return (
        <>
          <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
          <span>Queued</span>
        </>
      );
    case "processing":
      return (
        <>
          <LoaderCircle
            aria-hidden="true"
            className="size-4 animate-spin motion-reduce:animate-none"
          />
          <span>
            Compressing — attempt {status.attempt} of {status.maxAttempts}
          </span>
        </>
      );
    case "done":
      return (
        <>
          <CircleCheck aria-hidden="true" className="size-4 text-primary" />
          <span>
            {status.keptOriginal ? "Kept original" : "Done"} — {formatBytes(status.bytes)} ·{" "}
            {formatLabel(status.format)} · {status.width} × {status.height}
          </span>
          {status.notes.length > 0 ? (
            <span className="w-full text-xs text-muted-foreground">{status.notes.join(" ")}</span>
          ) : null}
        </>
      );
    case "attention":
      return (
        <>
          <CircleAlert aria-hidden="true" className="size-4 text-destructive" />
          <span>
            {status.reason === "background-required"
              ? "Needs attention — choose a background color to convert this transparent image to JPEG."
              : `Needs attention — couldn't reach the target. Smallest reached: ${formatBytes(status.smallestBytes)} (${formatLabel(status.format)}).`}
          </span>
        </>
      );
    case "failed":
      return (
        <>
          <CircleX aria-hidden="true" className="size-4 text-destructive" />
          <span>Failed — {status.message}</span>
        </>
      );
  }
}

export function QueueRow({ item, defaults, downloadName }: QueueRowProps) {
  const status = item.status;
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    thumbnailClient.request(item.file).then(
      (result) => {
        if (cancelled) {
          return;
        }
        objectUrl = URL.createObjectURL(result.blob);
        setThumbUrl(objectUrl);
      },
      () => {
        if (!cancelled) {
          setThumbFailed(true);
        }
      },
    );
    return () => {
      cancelled = true;
      if (objectUrl !== null) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [item.file]);

  const effective = item.override ?? defaults;

  return (
    <div
      data-testid="queue-row"
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-start sm:gap-3"
    >
      <div className="flex items-center gap-2 sm:pt-1">
        <Checkbox
          checked={item.selected}
          onCheckedChange={(checked) => queueStore.setSelected(item.id, checked === true)}
          aria-label={`Select ${item.file.name}`}
        />
      </div>

      <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
        {thumbUrl !== null ? (
          // eslint-disable-next-line @next/next/no-img-element -- local blob URL; next/image is not used for user files
          <img src={thumbUrl} alt="" className="size-full object-cover" />
        ) : thumbFailed ? (
          <>
            <ImageOff aria-hidden="true" className="size-5 text-muted-foreground" />
            <span className="sr-only">Preview unavailable</span>
          </>
        ) : (
          <LoaderCircle
            aria-hidden="true"
            className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate text-sm font-medium" title={item.file.name}>
            {item.file.name}
          </span>
          {item.override !== undefined ? (
            <Badge variant="secondary" data-testid="row-custom">
              Custom
            </Badge>
          ) : null}
          <Badge variant="outline">{formatLabel(item.inputFormat)}</Badge>
        </div>
        <p className="text-xs text-muted-foreground" data-testid="row-meta">
          {item.width ?? "?"} × {item.height ?? "?"} · {formatBytes(item.file.size)} ·{" "}
          <span data-testid="row-target">Target {formatBytes(effective.targetBytes)}</span>
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid="row-status">
          {statusContent(status)}
        </div>
        {status.state === "attention" ? (
          <UnreachableActions item={item} defaults={defaults} status={status} />
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
        {status.state === "done" && downloadName !== null ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Download ${downloadName}`}
            onClick={() => downloadBlob(status.blob, downloadName)}
          >
            <Download aria-hidden="true" />
            Download
          </Button>
        ) : null}
        {status.state === "done" ? <CompareDialog item={item} status={status} /> : null}
        <OverrideDialog item={item} defaults={defaults} />
        {item.override !== undefined ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Reset ${item.file.name}`}
            onClick={() => queueStore.resetOverride(item.id)}
          >
            Reset
          </Button>
        ) : null}
        {status.state === "failed" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Retry ${item.file.name}`}
            onClick={() => queueStore.retry(item.id)}
          >
            Retry
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Remove ${item.file.name}`}
          onClick={() => queueStore.removeItem(item.id)}
        >
          Remove
        </Button>
      </div>
    </div>
  );
}
