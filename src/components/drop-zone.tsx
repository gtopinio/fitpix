"use client";

import { CircleAlert, ImagePlus, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { ClientReady } from "@/components/client-ready";
import { Button } from "@/components/ui/button";
import { maxPixelsForDevice } from "@/core/scheduler";
import { detectDeviceProfile } from "@/lib/device";
import {
  createIntakeSession,
  createItemId,
  type IntakeDuplicate,
  type IntakeRejection,
} from "@/lib/intake";
import { queueStore } from "@/lib/store";

export function DropZone() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [session] = useState(() => createIntakeSession());
  const [device] = useState(() => detectDeviceProfile());
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rejections, setRejections] = useState<IntakeRejection[]>([]);
  const [duplicates, setDuplicates] = useState<IntakeDuplicate[]>([]);
  const [announcement, setAnnouncement] = useState("");

  const limitMp = Math.round(maxPixelsForDevice(device) / 1_000_000);

  const addFiles = async (files: readonly File[]): Promise<void> => {
    if (files.length === 0 || busy) {
      return;
    }
    setBusy(true);
    setAnnouncement("Checking files...");
    try {
      const result = await session.addFiles(files, queueStore.getSnapshot().items, device);
      if (result.accepted.length > 0) {
        queueStore.addItems(
          result.accepted.map((item) => ({
            id: item.id,
            file: item.file,
            inputFormat: item.inputFormat,
            width: item.width,
            height: item.height,
            ...(item.hasAlpha !== undefined ? { hasAlpha: item.hasAlpha } : {}),
          })),
        );
      }
      setRejections(result.rejected);
      setDuplicates(result.duplicates);

      const parts: string[] = [];
      if (result.accepted.length > 0) {
        parts.push(
          `Added ${result.accepted.length} ${result.accepted.length === 1 ? "image" : "images"}.`,
        );
      }
      if (result.duplicates.length > 0) {
        parts.push(
          `${result.duplicates.length} duplicate ${result.duplicates.length === 1 ? "file was" : "files were"} skipped.`,
        );
      }
      if (result.rejected.length > 0) {
        parts.push(
          `${result.rejected.length} ${result.rejected.length === 1 ? "file was" : "files were"} not added.`,
        );
      }
      setAnnouncement(parts.join(" "));
    } catch (error: unknown) {
      setRejections([
        {
          fileName: "Selection",
          message:
            error instanceof Error
              ? error.message
              : "The files could not be added. Try again.",
        },
      ]);
      setDuplicates([]);
      setAnnouncement("The files could not be added.");
    } finally {
      setBusy(false);
    }
  };

  const onInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void addFiles(files);
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (event.dataTransfer.types.includes("Files")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDragActive(true);
    }
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    const related = event.relatedTarget;
    if (related instanceof Node && event.currentTarget.contains(related)) {
      return;
    }
    setDragActive(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragActive(false);
    const files = Array.from(event.dataTransfer.files);
    void addFiles(files);
  };

  const addDuplicateAnyway = (duplicate: IntakeDuplicate): void => {
    queueStore.addItems([
      {
        id: createItemId(),
        file: duplicate.file,
        inputFormat: duplicate.header.format,
        width: duplicate.header.width,
        height: duplicate.header.height,
        ...(duplicate.header.hasAlpha !== undefined
          ? { hasAlpha: duplicate.header.hasAlpha }
          : {}),
      },
    ]);
    setDuplicates((current) => current.filter((entry) => entry !== duplicate));
    setAnnouncement(`Added ${duplicate.fileName} anyway.`);
  };

  return (
    <section aria-labelledby="drop-zone-heading" className="flex flex-col gap-3">
      <ClientReady />
      <h2 id="drop-zone-heading" className="text-lg font-medium">
        Add images
      </h2>
      <div
        data-testid="drop-zone"
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors motion-reduce:transition-none ${
          dragActive ? "border-primary bg-accent" : "border-border bg-card"
        }`}
      >
        <Upload aria-hidden="true" className="size-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Drag and drop images here, or</p>
        <input
          ref={inputRef}
          data-testid="file-input"
          className="hidden"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif"
          onChange={onInputChange}
          tabIndex={-1}
          aria-hidden="true"
        />
        <Button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
        >
          <ImagePlus aria-hidden="true" />
          {busy ? "Adding..." : "Add images"}
        </Button>
        <p className="text-xs text-muted-foreground">
          JPEG, PNG, WebP, or still AVIF. Up to {limitMp} MP per image. Files stay on your device.
        </p>
      </div>

      <p
        role="status"
        aria-live="polite"
        className="text-sm text-muted-foreground"
        data-testid="intake-status"
      >
        {announcement}
      </p>

      {rejections.length > 0 ? (
        <div
          role="alert"
          data-testid="intake-rejections"
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
        >
          <p className="flex items-center gap-2 font-medium text-destructive">
            <CircleAlert aria-hidden="true" className="size-4" />
            Some files weren&apos;t added
          </p>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-6">
            {rejections.map((rejection, index) => (
              <li key={`${rejection.fileName}-${index}`} data-testid="intake-rejection">
                <span className="font-medium">{rejection.fileName}:</span> {rejection.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {duplicates.length > 0 ? (
        <div
          data-testid="intake-duplicates"
          className="rounded-lg border border-border bg-card p-3 text-sm"
        >
          <p className="font-medium">Already in the queue</p>
          <ul className="mt-2 flex flex-col gap-2">
            {duplicates.map((duplicate, index) => (
              <li
                key={`${duplicate.fileName}-${index}`}
                className="flex flex-wrap items-center justify-between gap-2"
                data-testid="intake-duplicate"
              >
                <span>
                  <span className="font-medium">{duplicate.fileName}</span> has the same content
                  as {duplicate.duplicateOfName}.
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addDuplicateAnyway(duplicate)}
                >
                  Add anyway
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
