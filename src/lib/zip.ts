// ZIP downloads (D9): store-only client-zip archives, streamed to disk when
// showSaveFilePicker is available, otherwise built as Blobs and split into
// numbered parts when the results exceed the device's part limit.
import { downloadZip } from "client-zip";
import { ZIP_SPLIT_BYTES_DESKTOP, ZIP_SPLIT_BYTES_MOBILE } from "@/core/config";
import type { DeviceProfile } from "@/core/scheduler";
import type { NamedResult } from "./downloads";

export type ZipEntry = {
  name: string;
  blob: Blob;
  bytes: number;
};

export type ZipPartPlan = {
  index: number;
  name: string;
  entries: ZipEntry[];
  bytes: number;
};

export type ZipInput = {
  name: string;
  input: Blob;
};

export type SaveFilePickerOptions = {
  suggestedName?: string;
  types?: { description?: string; accept: Record<string, string[]> }[];
};

export type ZipWritable = WritableStream<Uint8Array>;

export type ZipFileHandle = {
  createWritable: () => Promise<ZipWritable>;
};

export type SaveFilePicker = (options: SaveFilePickerOptions) => Promise<ZipFileHandle>;

export function zipBaseName(date: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `compressed-images_${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}.zip`;
}

export function zipSplitLimitBytes(device: DeviceProfile): number {
  return device === "mobile" ? ZIP_SPLIT_BYTES_MOBILE : ZIP_SPLIT_BYTES_DESKTOP;
}

export function zipEntriesFromResults(results: readonly NamedResult[]): ZipEntry[] {
  return results.map((result) => ({
    name: result.name,
    blob: result.blob,
    bytes: result.status.bytes,
  }));
}

/**
 * Packs entries into parts whose combined result bytes stay within the limit.
 * A single result larger than the limit gets a part of its own. With one part
 * the base ZIP name is kept; multiple parts are suffixed _part-1.zip, _part-2.zip.
 */
export function planZipParts(
  baseName: string,
  entries: readonly ZipEntry[],
  maxPartBytes: number,
): ZipPartPlan[] {
  if (entries.length === 0) {
    return [];
  }
  const groups: ZipEntry[][] = [];
  let current: ZipEntry[] = [];
  let currentBytes = 0;

  for (const entry of entries) {
    if (current.length > 0 && currentBytes + entry.bytes > maxPartBytes) {
      groups.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(entry);
    currentBytes += entry.bytes;
    if (currentBytes >= maxPartBytes) {
      groups.push(current);
      current = [];
      currentBytes = 0;
    }
  }
  if (current.length > 0) {
    groups.push(current);
  }

  const stem = baseName.replace(/\.zip$/i, "");
  return groups.map((group, index) => ({
    index: index + 1,
    name: groups.length === 1 ? baseName : `${stem}_part-${index + 1}.zip`,
    entries: group,
    bytes: group.reduce((sum, entry) => sum + entry.bytes, 0),
  }));
}

export async function* zipInputs(entries: readonly ZipEntry[]): AsyncGenerator<ZipInput> {
  for (const entry of entries) {
    yield { name: entry.name, input: entry.blob };
  }
}

export async function createZipBlob(entries: readonly ZipEntry[]): Promise<Blob> {
  const response = downloadZip(zipInputs(entries));
  const buffer = await response.arrayBuffer();
  return new Blob([buffer], { type: "application/zip" });
}

export function getSaveFilePicker(): SaveFilePicker | null {
  if (typeof window === "undefined") {
    return null;
  }
  const candidate = (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  return typeof candidate === "function" ? (candidate as SaveFilePicker) : null;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

export async function saveZipWithPicker(
  entries: readonly ZipEntry[],
  suggestedName: string,
  picker: SaveFilePicker,
): Promise<"saved" | "cancelled"> {
  let handle: ZipFileHandle;
  try {
    handle = await picker({
      suggestedName,
      types: [{ description: "ZIP archive", accept: { "application/zip": [".zip"] } }],
    });
  } catch (error: unknown) {
    if (isAbortError(error)) {
      return "cancelled";
    }
    throw error;
  }

  const writable = await handle.createWritable();
  try {
    const response = downloadZip(zipInputs(entries));
    if (response.body === null) {
      throw new Error("ZIP streaming is not available in this browser.");
    }
    await response.body.pipeTo(writable);
    return "saved";
  } catch (error: unknown) {
    if (isAbortError(error)) {
      return "cancelled";
    }
    throw error;
  }
}
