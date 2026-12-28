// Thumbnail decoding and encoding inside a worker. Orientation from EXIF is
// applied by createImageBitmap; transparency is preserved as PNG.

export type ThumbnailImage = {
  blob: Blob;
  width: number;
  height: number;
};

export async function makeThumbnail(file: Blob, maxEdge: number): Promise<ThumbnailImage> {
  if (typeof OffscreenCanvas !== "function" || typeof createImageBitmap !== "function") {
    throw new Error("This browser cannot decode images in a worker.");
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const scale = longest > maxEdge ? maxEdge / longest : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Offscreen 2D canvas is not available in this worker.");
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return { blob, width, height };
  } finally {
    bitmap.close();
  }
}
