"use client";

import { useState, type FormEvent } from "react";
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
import type { FormatPreference, QueueItem, Settings } from "@/core/types";
import { parseByteSize, type ByteUnit } from "@/core/units";
import { byteSizeErrorMessage, formatLabel, formatTargetValue } from "@/lib/format";
import { queueStore } from "@/lib/store";

const FORMAT_OPTIONS: FormatPreference[] = ["auto", "jpeg", "webp", "png"];

export type OverrideFormProps = {
  item: QueueItem;
  defaults: Settings;
  onClose: () => void;
};

export function OverrideForm({ item, defaults, onClose }: OverrideFormProps) {
  const initial = item.override ?? defaults;
  const [targetText, setTargetText] = useState(() => formatTargetValue(initial.targetBytes, "MB"));
  const [unit, setUnit] = useState<ByteUnit>("MB");
  const [targetError, setTargetError] = useState<string | null>(null);
  const [format, setFormat] = useState<FormatPreference>(initial.format);
  const [stripMetadata, setStripMetadata] = useState(initial.stripMetadata);
  const [allowResize, setAllowResize] = useState(initial.allowResize);
  const [backgroundEnabled, setBackgroundEnabled] = useState(initial.background !== undefined);
  const [background, setBackground] = useState(initial.background ?? "#ffffff");

  const onTargetChange = (value: string): void => {
    setTargetText(value);
    const parsed = parseByteSize(value, unit);
    setTargetError(parsed.ok ? null : byteSizeErrorMessage(parsed.error));
  };

  const onUnitChange = (nextUnit: ByteUnit): void => {
    setUnit(nextUnit);
    const parsedOld = parseByteSize(targetText, unit);
    if (parsedOld.ok) {
      setTargetText(formatTargetValue(parsedOld.bytes, nextUnit));
      setTargetError(null);
    } else {
      const parsedNew = parseByteSize(targetText, nextUnit);
      setTargetError(parsedNew.ok ? null : byteSizeErrorMessage(parsedNew.error));
    }
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const parsed = parseByteSize(targetText, unit);
    if (!parsed.ok) {
      setTargetError(byteSizeErrorMessage(parsed.error));
      return;
    }
    const patch: Partial<Settings> = {
      targetBytes: parsed.bytes,
      format,
      stripMetadata,
      allowResize,
      background: backgroundEnabled ? background : undefined,
    };
    if (initial.minQuality !== undefined) {
      patch.minQuality = initial.minQuality;
    }
    queueStore.setOverride(item.id, patch);
    onClose();
  };

  const errorId = targetError !== null ? "override-target-error" : undefined;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="override-target">Target size</Label>
        <div className="flex gap-2">
          <Input
            id="override-target"
            inputMode="decimal"
            autoComplete="off"
            value={targetText}
            onChange={(event) => onTargetChange(event.target.value)}
            aria-invalid={targetError !== null}
            aria-describedby={errorId}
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
            <SelectTrigger aria-label="Override target unit" className="w-20">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="KB">KB</SelectItem>
              <SelectItem value="MB">MB</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {targetError !== null ? (
          <p id="override-target-error" role="alert" className="text-sm text-destructive">
            {targetError}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="override-format">Format</Label>
        <Select
          value={format}
          onValueChange={(value) => {
            const option = FORMAT_OPTIONS.find((candidate) => candidate === value);
            if (option) {
              setFormat(option);
            }
          }}
        >
          <SelectTrigger id="override-format" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FORMAT_OPTIONS.map((option) => (
              <SelectItem key={option} value={option}>
                {formatLabel(option)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <Checkbox
          id="override-strip"
          checked={stripMetadata}
          onCheckedChange={(checked) => setStripMetadata(checked === true)}
        />
        <Label htmlFor="override-strip">Remove metadata</Label>
      </div>

      <div className="flex items-center gap-2">
        <Checkbox
          id="override-resize"
          checked={allowResize}
          onCheckedChange={(checked) => setAllowResize(checked === true)}
        />
        <Label htmlFor="override-resize">Allow resizing</Label>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Checkbox
            id="override-background-enabled"
            checked={backgroundEnabled}
            onCheckedChange={(checked) => setBackgroundEnabled(checked === true)}
          />
          <Label htmlFor="override-background-enabled">Use background color</Label>
        </div>
        <div className="flex items-center gap-2">
          <input
            id="override-background-color"
            type="color"
            value={background}
            disabled={!backgroundEnabled}
            onChange={(event) => setBackground(event.target.value)}
            className="h-8 w-12 cursor-pointer rounded-md border border-input bg-background p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <Label htmlFor="override-background-color" className="text-muted-foreground">
            Background color
          </Label>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {item.override !== undefined ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              queueStore.resetOverride(item.id);
              onClose();
            }}
          >
            Use global settings
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Save</Button>
      </div>
    </form>
  );
}
