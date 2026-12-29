import sharp from "sharp";

export class ImageProcessingError extends Error {}

const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const TARGET_BYTES = 150 * 1024;
const ACCEPTED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

export type OptimizedImage = {
  buffer: Buffer;
  mime: "image/webp";
  width: number;
  height: number;
  size: number;
  quality: number;
};

/**
 * Mandatory upload pipeline: auto-rotate, constrain the longest edge to 800px,
 * convert to WebP, and step quality down until the file lands in the ~80–150KB
 * window (or as close as possible for highly detailed images).
 */
export async function optimizeMenuImage(input: {
  buffer: Buffer;
  mime: string;
}): Promise<OptimizedImage> {
  if (!ACCEPTED_TYPES.has(input.mime)) {
    throw new ImageProcessingError(
      "Upload a JPG, PNG, WebP, AVIF or GIF image.",
    );
  }
  if (input.buffer.length === 0) {
    throw new ImageProcessingError("The uploaded image is empty.");
  }
  if (input.buffer.length > MAX_INPUT_BYTES) {
    throw new ImageProcessingError("Image must be 10MB or smaller.");
  }

  let last: OptimizedImage | null = null;
  try {
    for (const quality of [84, 78, 72, 66, 60, 54, 48, 42, 36, 30]) {
      const { data, info } = await sharp(input.buffer, {
        failOn: "error",
        limitInputPixels: 40_000_000,
      })
        .rotate()
        .resize({
          width: 800,
          height: 800,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      last = {
        buffer: data,
        mime: "image/webp",
        width: info.width,
        height: info.height,
        size: info.size,
        quality,
      };
      if (info.size <= TARGET_BYTES) return last;
    }
  } catch {
    throw new ImageProcessingError("We could not read that image. Try another file.");
  }
  if (!last) throw new ImageProcessingError("Image conversion failed.");
  return last;
}
