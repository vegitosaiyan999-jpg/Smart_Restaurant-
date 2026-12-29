import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { encryptPin, generatePin, hashPin } from "@/lib/crypto";
import { db } from "@/lib/db";
import { emitRealtime, REALTIME } from "@/lib/realtime";
import { serializeTable } from "@/lib/serializers";

export const runtime = "nodejs";

/**
 * Starts a shift: every table becomes available and receives a fresh PIN.
 * Incrementing pinVersion also invalidates all previously issued PIN sessions.
 */
export async function PATCH(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    const tables = await db.$transaction(async (tx) => {
      const existing = await tx.diningTable.findMany({
        where: { restaurantId: staff.restaurantId },
        orderBy: { sortOrder: "asc" },
      });
      const updated = [];
      for (const table of existing) {
        const pin = generatePin();
        const pinVersion = table.pinVersion + 1;
        updated.push(
          await tx.diningTable.update({
            where: { id: table.id },
            data: {
              pinEncrypted: encryptPin(pin),
              pinHash: hashPin(pin, staff.restaurantId, pinVersion),
              pinVersion,
              status: "AVAILABLE",
            },
          }),
        );
      }
      return updated;
    });

    const serialized = tables.map((table) => serializeTable(table));
    void emitRealtime(REALTIME.staff(staff.restaurantId), "shift:started", { at: new Date().toISOString() });
    return NextResponse.json({
      tables: serialized,
      message: `${serialized.length} tables activated with new PINs`,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
