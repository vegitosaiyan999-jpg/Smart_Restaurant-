import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";

/** Serves DB-backed WebP uploads when object storage (Cloudinary) is not configured. */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const item = await db.menuItem.findUnique({
    where: { id },
    select: { imageData: true, imageMime: true },
  });
  if (!item?.imageData) {
    return NextResponse.json({ error: "Image not found" }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(item.imageData), {
    status: 200,
    headers: {
      "Content-Type": item.imageMime ?? "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
