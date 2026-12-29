"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, useState } from "react";
import { QueueRow } from "@/components/queue-row";
import { ResultSummary } from "@/components/result-summary";
import { ZipDownload } from "@/components/zip-download";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useQueueState } from "@/components/use-queue-state";
import { parseByteSize, type ByteUnit } from "@/core/units";
import { namedDoneResults } from "@/lib/downloads";
import { byteSizeErrorMessage, formatBytes, formatTargetValue } from "@/lib/format";
import { queueStore } from "@/lib/store";

export function QueueList() {
  const state = useQueueState();
  const items = state.items;
  const [applyText, setApplyText] = useState("500");
  const [applyUnit, setApplyUnit] = useState<ByteUnit>("KB");
  const [applyError, setApplyError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // TanStack Virtual's hook is intentionally not memoizable under the React Compiler.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 124,
    overscan: 6,
  });

  const total = items.length;
  if (total === 0) {
    return (
      <section aria-labelledby="queue-heading" className="flex flex-col gap-3">
        <h2 id="queue-heading" className="text-lg font-medium">
          Queue
        </h2>
        <p className="text-sm text-muted-foreground" data-testid="queue-empty">
          No images yet. Add images to get started.
        </p>
      </section>
    );
  }

  const finished = items.filter(
    (item) =>
      item.status.state === "done" ||
      item.status.state === "attention" ||
      item.status.state === "failed",
  ).length;
  const percent = Math.round((finished / total) * 100);
  const selectedCount = items.filter((item) => item.selected).length;
  const applyParsed = parseByteSize(applyText, applyUnit);

  const onApplyTextChange = (value: string): void => {
    setApplyText(value);
    const parsed = parseByteSize(value, applyUnit);
    setApplyError(parsed.ok ? null : byteSizeErrorMessage(parsed.error));
  };

  const onApplyUnitChange = (nextUnit: ByteUnit): void => {
    setApplyUnit(nextUnit);
    const parsedOld = parseByteSize(applyText, applyUnit);
    if (parsedOld.ok) {
      setApplyText(formatTargetValue(parsedOld.bytes, nextUnit));
      setApplyError(null);
    } else {
      const parsedNew = parseByteSize(applyText, nextUnit);
      setApplyError(parsedNew.ok ? null : byteSizeErrorMessage(parsedNew.error));
    }
  };

  const applyToSelected = (): void => {
    const parsed = parseByteSize(applyText, applyUnit);
    if (!parsed.ok) {
      setApplyError(byteSizeErrorMessage(parsed.error));
      return;
    }
    setApplyError(null);
    queueStore.applyToSelected({ targetBytes: parsed.bytes });
  };

  const virtualItems = virtualizer.getVirtualItems();
  const downloadNames = new Map(
    namedDoneResults(items).map((result) => [result.item.id, result.name] as const),
  );

  return (
    <section aria-labelledby="queue-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="queue-heading" className="text-lg font-medium">
            Queue <span className="text-muted-foreground">({total})</span>
          </h2>
          <p
            role="status"
            aria-live="polite"
            className="text-sm text-muted-foreground"
            data-testid="overall-progress"
          >
            {finished} of {total} finished
          </p>
        </div>
        <Progress value={percent} aria-label="Overall progress" />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => queueStore.selectAll()}>
            Select all
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => queueStore.selectNone()}>
            Select none
          </Button>
          <span className="text-sm text-muted-foreground" data-testid="selection-count">
            {selectedCount} selected
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="selected-target">Target for selected</Label>
          <div className="flex gap-2">
            <Input
              id="selected-target"
              inputMode="decimal"
              autoComplete="off"
              value={applyText}
              onChange={(event) => onApplyTextChange(event.target.value)}
              aria-invalid={applyError !== null}
              aria-describedby={applyError !== null ? "apply-target-error" : undefined}
              className="h-8 max-w-28"
            />
            <Select
              value={applyUnit}
              onValueChange={(value) => {
                if (value === "KB" || value === "MB") {
                  onApplyUnitChange(value);
                }
              }}
            >
              <SelectTrigger aria-label="Selected target unit" className="h-8 w-20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="KB">KB</SelectItem>
                <SelectItem value="MB">MB</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={selectedCount === 0 || !applyParsed.ok}
          onClick={applyToSelected}
        >
          Apply target
        </Button>
        {applyError !== null ? (
          <p id="apply-target-error" role="alert" className="text-sm text-destructive">
            {applyError}
          </p>
        ) : null}
      </div>

      <ResultSummary />
      <ZipDownload />

      <div
        ref={scrollRef}
        data-testid="queue-scroll"
        className={
          total > 4 ? "h-[26rem] max-h-[60vh] overflow-auto rounded-xl" : "rounded-xl"
        }
      >
        <ul
          data-testid="queue-list"
          className="relative w-full"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualItems.map((virtualRow) => {
            const item = items[virtualRow.index];
            if (!item) {
              return null;
            }
            return (
              <li
                key={item.id}
                ref={virtualizer.measureElement}
                data-index={virtualRow.index}
                className="absolute top-0 left-0 w-full pb-2"
                style={{ transform: `translateY(${virtualRow.start}px)` }}
              >
                <QueueRow
                  item={item}
                  defaults={state.defaults}
                  downloadName={downloadNames.get(item.id) ?? null}
                />
              </li>
            );
          })}
        </ul>
      </div>
      <p className="sr-only" aria-live="polite">
        {finished === total
          ? `All ${total} images finished. Total size ${formatBytes(items.reduce((sum, item) => sum + item.file.size, 0))}.`
          : ""}
      </p>
    </section>
  );
}
