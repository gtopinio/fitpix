"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useQueueState } from "@/components/use-queue-state";
import type { FormatPreference } from "@/core/types";
import {
  BYTES_PER_KB,
  BYTES_PER_MB,
  parseByteSize,
  type ByteUnit,
  type ParseByteSizeError,
} from "@/core/units";
import { queueStore } from "@/lib/store";

const ERROR_MESSAGES: Record<ParseByteSizeError, string> = {
  empty: "Enter a target size.",
  invalid: "Enter a number, like 500 KB or 1.5 MB.",
  "not-positive": "Target size must be greater than zero.",
  "too-small": "Target size is too small. Use at least 1 byte.",
  "too-large": "Target size is too large.",
};

const FORMAT_OPTIONS: { value: FormatPreference; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "jpeg", label: "JPEG" },
  { value: "webp", label: "WebP" },
  { value: "png", label: "PNG" },
];

function formatTarget(bytes: number, unit: ByteUnit): string {
  const factor = unit === "MB" ? BYTES_PER_MB : BYTES_PER_KB;
  const value = bytes / factor;
  if (Number.isInteger(value)) {
    return String(value);
  }
  return String(Number(value.toFixed(4)));
}

export function SettingsBar() {
  const state = useQueueState();
  const defaults = state.defaults;
  const [unit, setUnit] = useState<ByteUnit>("MB");
  const [targetText, setTargetText] = useState(() =>
    formatTarget(queueStore.getSnapshot().defaults.targetBytes, "MB"),
  );
  const [targetError, setTargetError] = useState<string | null>(null);
  const [colorValue, setColorValue] = useState(defaults.background ?? "#ffffff");

  const onTargetChange = (nextText: string): void => {
    setTargetText(nextText);
    const parsed = parseByteSize(nextText, unit);
    if (parsed.ok) {
      setTargetError(null);
      queueStore.setGlobalSettings({ targetBytes: parsed.bytes });
    } else {
      setTargetError(ERROR_MESSAGES[parsed.error]);
    }
  };

  const onUnitChange = (nextUnit: ByteUnit): void => {
    setUnit(nextUnit);
    const parsedOld = parseByteSize(targetText, unit);
    if (parsedOld.ok) {
      setTargetText(formatTarget(parsedOld.bytes, nextUnit));
      setTargetError(null);
      return;
    }
    const parsedNew = parseByteSize(targetText, nextUnit);
    if (parsedNew.ok) {
      setTargetError(null);
      queueStore.setGlobalSettings({ targetBytes: parsedNew.bytes });
    } else {
      setTargetError(ERROR_MESSAGES[parsedNew.error]);
    }
  };

  const onFormatChange = (value: string): void => {
    const option = FORMAT_OPTIONS.find((candidate) => candidate.value === value);
    if (option) {
      queueStore.setGlobalSettings({ format: option.value });
    }
  };

  const backgroundEnabled = defaults.background !== undefined;
  const running = state.items.some(
    (item) => item.status.state === "queued" || item.status.state === "processing",
  );
  const hasReady = state.items.some((item) => item.status.state === "ready");
  const canStart = targetError === null && hasReady;

  return (
    <section
      aria-labelledby="settings-heading"
      className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="settings-heading" className="text-lg font-medium">
          Settings
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => queueStore.start()} disabled={!canStart}>
            Compress images
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => queueStore.cancelAll()}
            disabled={!running}
          >
            Cancel batch
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
          <Label htmlFor="target-size">Target size</Label>
          <div className="flex gap-2">
            <Input
              id="target-size"
              data-testid="target-input"
              inputMode="decimal"
              autoComplete="off"
              value={targetText}
              onChange={(event) => onTargetChange(event.target.value)}
              aria-invalid={targetError !== null}
              aria-describedby={targetError ? "target-error" : "target-help"}
              className="max-w-32"
            />
            <Select
              value={unit}
              onValueChange={(value) => {
                if (value === "KB" || value === "MB") {
                  onUnitChange(value);
                }
              }}
            >
              <SelectTrigger id="target-unit" aria-label="Target size unit" className="w-20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="KB">KB</SelectItem>
                <SelectItem value="MB">MB</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {targetError ? (
            <p id="target-error" role="alert" className="text-sm text-destructive">
              {targetError}
            </p>
          ) : (
            <p id="target-help" className="text-xs text-muted-foreground">
              1 KB = 1,000 bytes, 1 MB = 1,000,000 bytes.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="format">Format</Label>
          <Select value={defaults.format} onValueChange={onFormatChange}>
            <SelectTrigger id="format" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FORMAT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col justify-center gap-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id="strip-metadata"
              checked={defaults.stripMetadata}
              onCheckedChange={(checked) =>
                queueStore.setGlobalSettings({ stripMetadata: checked === true })
              }
            />
            <Label htmlFor="strip-metadata">Remove metadata</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="allow-resize"
              checked={defaults.allowResize}
              onCheckedChange={(checked) =>
                queueStore.setGlobalSettings({ allowResize: checked === true })
              }
            />
            <Label htmlFor="allow-resize">Allow resizing</Label>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id="use-background"
              checked={backgroundEnabled}
              onCheckedChange={(checked) => {
                if (checked === true) {
                  const color = /^#[0-9a-f]{6}$/i.test(colorValue) ? colorValue : "#ffffff";
                  setColorValue(color);
                  queueStore.setGlobalSettings({ background: color });
                } else {
                  queueStore.setGlobalSettings({ background: undefined });
                }
              }}
            />
            <Label htmlFor="use-background">Use background color</Label>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="background-color"
              type="color"
              value={backgroundEnabled ? (defaults.background ?? colorValue) : colorValue}
              disabled={!backgroundEnabled}
              onChange={(event) => {
                const value = event.target.value;
                setColorValue(value);
                if (backgroundEnabled) {
                  queueStore.setGlobalSettings({ background: value });
                }
              }}
              className="h-8 w-12 cursor-pointer rounded-md border border-input bg-background p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <Label htmlFor="background-color" className="text-muted-foreground">
              Background color
            </Label>
          </div>
          <p className="text-xs text-muted-foreground">
            Used only when a transparent image is converted to JPEG.
          </p>
        </div>
      </div>
    </section>
  );
}
