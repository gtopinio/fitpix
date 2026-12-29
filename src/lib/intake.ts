// Image intake: validates files by content, rejects unsupported, animated, and
// oversized images, and skips byte-identical duplicates (with "Add anyway"
// handled by the caller keeping the returned duplicate candidates).
import { findDuplicate, type DuplicateCandidate } from "@/core/duplicates";
import { parseImageHeader, type ImageHeader } from "@/core/formats";
import { exceedsPixelLimit, maxPixelsForDevice, type DeviceProfile } from "@/core/scheduler";
import type { InputFormat, QueueItem } from "@/core/types";

export type IntakeRejection = {
  fileName: string;
  message: string;
};

export type IntakeDuplicate = {
  fileName: string;
  file: File;
  header: ImageHeader;
  duplicateOfName: string;
};

export type IntakeAccepted = {
  id: string;
  file: File;
  inputFormat: InputFormat;
  width: number;
  height: number;
  hasAlpha: boolean | undefined;
};

export type IntakeResult = {
  accepted: IntakeAccepted[];
  rejected: IntakeRejection[];
  duplicates: IntakeDuplicate[];
};

export type IntakeSession = {
  addFiles(
    files: readonly File[],
    existing: readonly QueueItem[],
    device: DeviceProfile,
  ): Promise<IntakeResult>;
};

export function createItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `item-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function megapixels(pixels: number): string {
  const value = pixels / 1_000_000;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function createIntakeSession(): IntakeSession {
  const hashCache = new Map<string, string>();

  return {
    async addFiles(
      files: readonly File[],
      existing: readonly QueueItem[],
      device: DeviceProfile,
    ): Promise<IntakeResult> {
      const result: IntakeResult = { accepted: [], rejected: [], duplicates: [] };
      const candidates: DuplicateCandidate[] = [];
      const fileById = new Map<string, File>();
      const nameById = new Map<string, string>();

      for (const item of existing) {
        const cached = hashCache.get(item.id);
        candidates.push({
          id: item.id,
          name: item.file.name,
          sizeBytes: item.file.size,
          ...(cached !== undefined ? { sha256: cached } : {}),
        });
        fileById.set(item.id, item.file);
        nameById.set(item.id, item.file.name);
      }

      const ensureHash = async (entry: DuplicateCandidate): Promise<string> => {
        const cached = hashCache.get(entry.id);
        if (cached !== undefined) {
          return cached;
        }
        const source = fileById.get(entry.id);
        if (!source) {
          throw new Error("Could not find the file to hash for duplicate detection.");
        }
        const hash = await sha256Hex(source);
        hashCache.set(entry.id, hash);
        return hash;
      };

      for (const file of files) {
        let bytes: Uint8Array;
        try {
          bytes = new Uint8Array(await file.arrayBuffer());
        } catch {
          result.rejected.push({
            fileName: file.name,
            message: "The file could not be read. Try adding it again.",
          });
          continue;
        }

        const parsed = parseImageHeader(bytes);
        if (!parsed.ok) {
          result.rejected.push({
            fileName: file.name,
            message:
              parsed.error === "unsupported-format"
                ? "Unsupported file type. FitPix accepts JPEG, PNG, WebP, and AVIF images."
                : "This file isn't a readable image. It may be corrupt or incomplete.",
          });
          continue;
        }
        const header = parsed.header;
        if (header.animated) {
          result.rejected.push({
            fileName: file.name,
            message: "Animated images are not supported. Add a still image instead.",
          });
          continue;
        }
        if (exceedsPixelLimit(device, header.width, header.height)) {
          const limit = maxPixelsForDevice(device);
          result.rejected.push({
            fileName: file.name,
            message: `This image is ${header.width} × ${header.height} (${megapixels(header.width * header.height)} MP), above the ${megapixels(limit)} MP limit for this device.`,
          });
          continue;
        }

        let computedHash: string | null = null;
        const getHash = async (): Promise<string> => {
          if (computedHash === null) {
            computedHash = await sha256Hex(file);
          }
          return computedHash;
        };

        let match: Awaited<ReturnType<typeof findDuplicate>>;
        try {
          match = await findDuplicate(
            { sizeBytes: file.size, sha256: getHash },
            candidates,
            ensureHash,
          );
        } catch {
          result.rejected.push({
            fileName: file.name,
            message: "Duplicate checking failed for this file, so it was not added. Try again.",
          });
          continue;
        }

        if (match !== null) {
          result.duplicates.push({
            fileName: file.name,
            file,
            header,
            duplicateOfName: nameById.get(match.duplicateOfId) ?? "another image in the queue",
          });
          continue;
        }

        const id = createItemId();
        if (computedHash !== null) {
          hashCache.set(id, computedHash);
        }
        candidates.push({
          id,
          name: file.name,
          sizeBytes: file.size,
          ...(computedHash !== null ? { sha256: computedHash } : {}),
        });
        fileById.set(id, file);
        nameById.set(id, file.name);
        result.accepted.push({
          id,
          file,
          inputFormat: header.format,
          width: header.width,
          height: header.height,
          hasAlpha: header.hasAlpha,
        });
      }

      return result;
    },
  };
}
