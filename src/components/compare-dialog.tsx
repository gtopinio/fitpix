"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { QueueItem, QueueStatus } from "@/core/types";
import { formatBytes } from "@/lib/format";

type DoneStatus = Extract<QueueStatus, { state: "done" }>;

export type CompareDialogProps = {
  item: QueueItem;
  status: DoneStatus;
};

const MAX_PREVIEW_WIDTH = 280;
const MAX_PREVIEW_HEIGHT = 220;

export function CompareDialog({ item, status }: CompareDialogProps) {
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState<{ original: string; compressed: string } | null>(null);
  const [originalDims, setOriginalDims] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    return () => {
      if (urls !== null) {
        URL.revokeObjectURL(urls.original);
        URL.revokeObjectURL(urls.compressed);
      }
    };
  }, [urls]);

  const onOpenChange = (next: boolean): void => {
    if (next) {
      setOriginalDims(null);
      setUrls({
        original: URL.createObjectURL(item.file),
        compressed: URL.createObjectURL(status.blob),
      });
    } else if (urls !== null) {
      URL.revokeObjectURL(urls.original);
      URL.revokeObjectURL(urls.compressed);
      setUrls(null);
    }
    setOpen(next);
  };

  const originalWidth = originalDims?.width ?? item.width ?? status.width;
  const originalHeight = originalDims?.height ?? item.height ?? status.height;
  const compressedWidth = status.width;
  const compressedHeight = status.height;
  const scale = Math.min(
    1,
    MAX_PREVIEW_WIDTH / Math.max(originalWidth, compressedWidth, 1),
    MAX_PREVIEW_HEIGHT / Math.max(originalHeight, compressedHeight, 1),
  );
  const originalDisplayWidth = Math.max(1, Math.round(originalWidth * scale));
  const originalDisplayHeight = Math.max(1, Math.round(originalHeight * scale));
  const compressedDisplayWidth = Math.max(1, Math.round(compressedWidth * scale));
  const compressedDisplayHeight = Math.max(1, Math.round(compressedHeight * scale));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Compare ${item.file.name}`}>
          Compare
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Before and after</DialogTitle>
          <DialogDescription>
            {item.file.name} at the same scale. Original {formatBytes(item.file.size)}; compressed{" "}
            {formatBytes(status.bytes)}.
          </DialogDescription>
        </DialogHeader>

        {urls === null ? null : (
          <div className="flex flex-col gap-4 sm:flex-row sm:justify-center">
            <figure className="flex shrink-0 flex-col items-center gap-2">
              <div className="flex items-center justify-center rounded-md border border-border bg-muted/40 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob URL; next/image is not used for user files */}
                <img
                  src={urls.original}
                  alt="Original image"
                  width={originalDisplayWidth}
                  height={originalDisplayHeight}
                  style={{ width: originalDisplayWidth, height: originalDisplayHeight }}
                  className="object-contain"
                  onLoad={(event) => {
                    const target = event.currentTarget;
                    if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                      setOriginalDims({
                        width: target.naturalWidth,
                        height: target.naturalHeight,
                      });
                    }
                  }}
                />
              </div>
              <figcaption className="text-xs text-muted-foreground" data-testid="compare-original">
                Original — {formatBytes(item.file.size)} · {originalWidth} × {originalHeight}
              </figcaption>
            </figure>

            <figure className="flex shrink-0 flex-col items-center gap-2">
              <div className="flex items-center justify-center rounded-md border border-border bg-muted/40 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob URL; next/image is not used for user files */}
                <img
                  src={urls.compressed}
                  alt="Compressed image"
                  width={compressedDisplayWidth}
                  height={compressedDisplayHeight}
                  style={{ width: compressedDisplayWidth, height: compressedDisplayHeight }}
                  className="object-contain"
                />
              </div>
              <figcaption className="text-xs text-muted-foreground" data-testid="compare-compressed">
                Compressed — {formatBytes(status.bytes)} · {compressedWidth} × {compressedHeight}
                {status.keptOriginal ? " · Kept original" : ""}
              </figcaption>
            </figure>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
