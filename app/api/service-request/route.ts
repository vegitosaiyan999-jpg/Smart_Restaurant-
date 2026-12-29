import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { verifyToken, type VerifyTokenPayload } from "@/lib/jwt";
import { emitRealtime, REALTIME } from "@/lib/realtime";
import { serializeServiceRequest } from "@/lib/serializers";

export const runtime = "nodejs";

const schema = z.object({
  slug: z.string().trim().min(1).max(120),
  tableId: z.string().min(1),
  type: z.enum(["WAITER", "BILL", "WIFI"]),
  note: z.string().trim().max(240).optional(),
  verificationToken: z.string().min(1),
});

/** Customer "call waiter / request bill / ask for WiFi" from a verified table. */
export async function POST(request: NextRequest) {
  try {
    const body = await parseJson(request, schema);
    const restaurant = await db.restaurant.findFirst({
      where: { slug: body.slug, isActive: true },
    });
    if (!restaurant) throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
    const table = await db.diningTable.findFirst({
      where: { id: body.tableId, restaurantId: restaurant.id },
    });
    if (!table) throw new ApiError(422, "That table does not belong to this restaurant", "BAD_TABLE");
    const verified = await verifyToken<VerifyTokenPayload>(body.verificationToken);
    const pinOk =
      verified?.type === "verify" &&
      verified.rid === restaurant.id &&
      verified.scope === "pin" &&
      verified.tid === table.id &&
      verified.ver === table.pinVersion;
    const locationOk =
      verified?.type === "verify" &&
      verified.rid === restaurant.id &&
      verified.scope === "location";
    if (!pinOk && !locationOk) {
      throw new ApiError(403, "Verify your table before calling a waiter.", "VERIFICATION_REQUIRED");
    }
    const created = await db.serviceRequest.create({
      data: {
        restaurantId: restaurant.id,
        tableId: table.id,
        type: body.type,
        note: body.note?.trim() || null,
      },
      include: { table: { select: { name: true } } },
    });
    const serialized = serializeServiceRequest(created);
    void emitRealtime([REALTIME.staff(restaurant.id), REALTIME.owners(restaurant.id)], "service:request", serialized);
    return NextResponse.json({ request: serialized }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER", "CASHIER"]);
    const status = request.nextUrl.searchParams.get("status") ?? "PENDING";
    const requests = await db.serviceRequest.findMany({
      where: {
        restaurantId: staff.restaurantId,
        ...(status === "ALL" ? {} : { status: status as "PENDING" | "RESOLVED" }),
      },
      include: { table: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({ requests: requests.map(serializeServiceRequest) });
  } catch (error) {
    return handleRouteError(error);
  }
}
