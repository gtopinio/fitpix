// Result naming and single-file downloads.
import { assignOutputNames } from "@/core/naming";
import type { QueueItem, QueueStatus } from "@/core/types";

type DoneStatus = Extract<QueueStatus, { state: "done" }>;

export type NamedResult = {
  item: QueueItem;
  status: DoneStatus;
  name: string;
  blob: Blob;
};

/**
 * Names for all finished results in queue order, so single downloads and ZIP
 * downloads always agree on names.
 */
export function namedDoneResults(items: readonly QueueItem[]): NamedResult[] {
  const done: { item: QueueItem; status: DoneStatus }[] = [];
  for (const item of items) {
    if (item.status.state === "done") {
      done.push({ item, status: item.status });
    }
  }
  const names = assignOutputNames(
    done.map(({ item, status }) => ({
      originalName: item.file.name,
      keptOriginal: status.keptOriginal,
      outputFormat: status.format,
    })),
  );
  return done.map(({ item, status }, index) => ({
    item,
    status,
    name: names[index] ?? item.file.name,
    blob: status.blob,
  }));
}

export function downloadBlob(blob: Blob, name: string): void {
  // Firefox does not start a save for blob URLs typed image/webp with a .webp
  // download name; a neutral type keeps the filename and bytes intact.
  const payload = name.toLowerCase().endsWith(".webp")
    ? new Blob([blob], { type: "text/plain" })
    : blob;
  const url = URL.createObjectURL(payload);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1_000);
}
