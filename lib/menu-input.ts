import { z } from "zod";
import { ApiError } from "./api";
import { optimizeMenuImage, ImageProcessingError, type OptimizedImage } from "./image";
import { cloudinaryConfigured, uploadToCloudinary } from "./cloudinary";

/** Converts a Node Buffer to the plain Uint8Array type Prisma 6 expects for Bytes. */
export function toDbBytes(buffer: Buffer): Uint8Array<ArrayBuffer> {
  const copy = new ArrayBuffer(buffer.byteLength);
  const view = new Uint8Array(copy);
  view.set(buffer);
  return view;
}

const optionalInt = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v),
  z.coerce.number().int().min(0).max(1_000_000).optional(),
);

const bodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  categoryId: z.string().min(1),
  description: z.string().trim().max(1000).optional().default(""),
  price: z.coerce.number().positive().max(1_000_000),
  isVegetarian: z.boolean().optional().default(true),
  tags: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((value) => {
      if (value === undefined) return [];
      const list = Array.isArray(value) ? value : value.split(",");
      return list
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 12);
    }),
  isAvailable: z.boolean().optional().default(true),
  stockCount: z.coerce.number().int().min(0).max(1_000_000).optional().default(0),
  lowStockThreshold: optionalInt,
  sortOrder: z.coerce.number().int().min(0).max(100_000).optional().default(0),
});

function booleanFromForm(value: FormDataEntryValue | null): boolean | undefined {
  if (value === null) return undefined;
  if (typeof value === "boolean") return value;
  const text = String(value).toLowerCase();
  if (text === "true" || text === "1" || text === "on") return true;
  if (text === "false" || text === "0") return false;
  return undefined;
}

/**
 * Accepts either JSON (existing items/quick edits) or multipart/form-data
 * (the owner upload form). Booleans arrive as strings in multipart, so they're
 * normalized before validation.
 */
export async function parseMenuInput(
  request: Request,
  partial: boolean,
): Promise<{
  fields: Partial<z.infer<typeof bodySchema>>;
  imageFile: { buffer: Buffer; mime: string } | null;
  removeImage: boolean;
}> {
  const contentType = request.headers.get("content-type") ?? "";
  let raw: Record<string, unknown>;
  let imageFile: { buffer: Buffer; mime: string } | null = null;
  let removeImage = false;

  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new ApiError(400, "Could not read the upload form", "BAD_FORM");
    }
    raw = {};
    for (const [key, value] of form.entries()) {
      if (key === "image" || key === "removeImage") continue;
      raw[key] = value;
    }
    const isVeg = booleanFromForm(form.get("isVegetarian"));
    const isAvailable = booleanFromForm(form.get("isAvailable"));
    if (isVeg !== undefined) raw.isVegetarian = isVeg;
    if (isAvailable !== undefined) raw.isAvailable = isAvailable;
    removeImage = booleanFromForm(form.get("removeImage")) === true;

    const file = form.get("image");
    if (file && typeof file === "object" && "arrayBuffer" in file) {
      const blob = file as File;
      if (blob.size > 0) {
        imageFile = {
          buffer: Buffer.from(await blob.arrayBuffer()),
          mime: blob.type || "application/octet-stream",
        };
      }
    }
  } else {
    try {
      raw = (await request.json()) as Record<string, unknown>;
    } catch {
      throw new ApiError(400, "Request body must be valid JSON", "BAD_JSON");
    }
    removeImage = raw.removeImage === true;
  }

  const fields = partial ? bodySchema.partial().parse(raw) : bodySchema.parse(raw);
  return { fields, imageFile, removeImage };
}

/**
 * Runs the mandatory WebP pipeline and returns columns ready to persist.
 * Cloudinary is used when configured; otherwise the optimized bytes go to PostgreSQL.
 */
export async function optimizeAndStoreImage(image: {
  buffer: Buffer;
  mime: string;
}): Promise<{
  imageUrl: string | null;
  imageData: Buffer | null;
  imageMime: string;
  imageWidth: number;
  imageHeight: number;
  imageSize: number;
  optimized: OptimizedImage;
  storage: "cloudinary" | "database";
}> {
  let optimized: OptimizedImage;
  try {
    optimized = await optimizeMenuImage(image);
  } catch (error) {
    if (error instanceof ImageProcessingError) {
      throw new ApiError(422, error.message, "INVALID_IMAGE");
    }
    throw error;
  }

  if (cloudinaryConfigured()) {
    try {
      const imageUrl = await uploadToCloudinary(
        optimized.buffer,
        `menu-${Date.now()}.webp`,
      );
      return {
        imageUrl,
        imageData: null,
        imageMime: optimized.mime,
        imageWidth: optimized.width,
        imageHeight: optimized.height,
        imageSize: optimized.size,
        optimized,
        storage: "cloudinary",
      };
    } catch (error) {
      console.warn("[image] Cloudinary upload failed; storing WebP in PostgreSQL", error);
    }
  }

  return {
    imageUrl: null,
    imageData: optimized.buffer,
    imageMime: optimized.mime,
    imageWidth: optimized.width,
    imageHeight: optimized.height,
    imageSize: optimized.size,
    optimized,
    storage: "database",
  };
}
