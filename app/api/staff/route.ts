import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { serializeStaff } from "@/lib/serializers";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    const team = await db.staff.findMany({
      where: { restaurantId: staff.restaurantId },
      orderBy: [{ role: "asc" }, { name: "asc" }],
    });
    return NextResponse.json({ staff: team.map(serializeStaff) });
  } catch (error) {
    return handleRouteError(error);
  }
}

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(200),
  role: z.enum(["OWNER", "MANAGER", "CASHIER", "KITCHEN"]),
});

export async function POST(request: NextRequest) {
  try {
    const owner = await requireStaff(request, ["OWNER"]);
    const body = await parseJson(request, createSchema);
    const existing = await db.staff.findUnique({
      where: { email: body.email.toLowerCase() },
    });
    if (existing) {
      return NextResponse.json(
        { error: "A staff account with that email already exists", code: "EMAIL_EXISTS" },
        { status: 409 },
      );
    }
    const created = await db.staff.create({
      data: {
        restaurantId: owner.restaurantId,
        name: body.name,
        email: body.email.toLowerCase(),
        passwordHash: await bcrypt.hash(body.password, 10),
        role: body.role,
      },
    });
    return NextResponse.json({ staff: serializeStaff(created) }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
