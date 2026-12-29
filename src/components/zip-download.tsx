"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useQueueState } from "@/components/use-queue-state";
import { detectDeviceProfile } from "@/lib/device";
import { downloadBlob, namedDoneResults } from "@/lib/downloads";
import {
  createZipBlob,
  getSaveFilePicker,
  planZipParts,
  saveZipWithPicker,
  zipBaseName,
  zipEntriesFromResults,
  zipSplitLimitBytes,
} from "@/lib/zip";

type PreparedPart = {
  name: string;
  blob: Blob;
};

export function ZipDownload() {
  const state = useQueueState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parts, setParts] = useState<PreparedPart[]>([]);

  const doneResults = namedDoneResults(state.items);
  const doneCount = doneResults.length;
  const excludedCount = state.items.length - doneCount;

  if (doneCount === 0) {
    return null;
  }

  const handleClick = async (): Promise<void> => {
    if (busy) {
      return;
    }
    setError(null);
    setParts([]);
    const baseName = zipBaseName();
    const entries = zipEntriesFromResults(doneResults);
    const picker = getSaveFilePicker();

    if (picker !== null) {
      setBusy(true);
      try {
        const result = await saveZipWithPicker(entries, baseName, picker);
        if (result === "cancelled") {
          return;
        }
      } catch (caught: unknown) {
        setError(caught instanceof Error ? caught.message : "The ZIP could not be saved. Try again.");
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      const limit = zipSplitLimitBytes(detectDeviceProfile());
      const plan = planZipParts(baseName, entries, limit);
      if (plan.length <= 1) {
        const single = plan[0];
        if (single) {
          const blob = await createZipBlob(single.entries);
          downloadBlob(blob, single.name);
        }
        return;
      }
      const prepared: PreparedPart[] = [];
      for (const part of plan) {
        const blob = await createZipBlob(part.entries);
        prepared.push({ name: part.name, blob });
      }
      setParts(prepared);
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "The ZIP could not be created. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2" data-testid="zip-download">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void handleClick();
          }}
          disabled={busy}
        >
          <Download aria-hidden="true" />
          {busy ? "Preparing ZIP..." : "Download ZIP"}
        </Button>
        {excludedCount > 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="zip-excluded">
            {excludedCount} {excludedCount === 1 ? "image is" : "images are"} not finished and
            excluded from the ZIP.
          </p>
        ) : null}
      </div>
      {error !== null ? (
        <p role="alert" data-testid="zip-error" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {parts.length > 0 ? (
        <div className="flex flex-col gap-2" data-testid="zip-parts">
          <p className="text-sm text-muted-foreground">
            This set is larger than one ZIP part. Save each part separately:
          </p>
          <div className="flex flex-wrap gap-2">
            {parts.map((part) => (
              <Button
                key={part.name}
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => downloadBlob(part.blob, part.name)}
              >
                <Download aria-hidden="true" />
                Download {part.name}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
