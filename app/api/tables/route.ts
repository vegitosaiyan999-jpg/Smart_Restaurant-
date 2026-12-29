import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { encryptPin, generatePin, hashPin } from "@/lib/crypto";
import { db } from "@/lib/db";
import { serializeTable } from "@/lib/serializers";
import { listTablesForStaff } from "@/lib/tables";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER", "CASHIER"]);
    return NextResponse.json({ tables: await listTablesForStaff(staff.restaurantId) });
  } catch (error) {
    return handleRouteError(error);
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  capacity: z.coerce.number().int().min(1).max(50).optional().default(4),
});

export async function POST(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    const body = await parseJson(request, createSchema);
    const existing = await db.diningTable.findFirst({
      where: { restaurantId: staff.restaurantId, name: body.name },
    });
    if (existing) {
      return NextResponse.json(
        { error: "A table with that name already exists", code: "TABLE_EXISTS" },
        { status: 409 },
      );
    }
    const last = await db.diningTable.findFirst({
      where: { restaurantId: staff.restaurantId },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const pin = generatePin();
    const table = await db.diningTable.create({
      data: {
        restaurantId: staff.restaurantId,
        name: body.name,
        capacity: body.capacity,
        pinEncrypted: encryptPin(pin),
        pinHash: hashPin(pin, staff.restaurantId, 1),
        pinVersion: 1,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
    });
    return NextResponse.json({ table: serializeTable(table) }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
