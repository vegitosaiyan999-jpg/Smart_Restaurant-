import { SignJWT, jwtVerify } from "jose";

export type StaffRole = "OWNER" | "MANAGER" | "CASHIER" | "KITCHEN";

export type StaffTokenPayload = {
  sub: string;
  type: "staff";
  role: StaffRole;
  restaurantId: string;
  name: string;
  email: string;
  ver?: number;
};

export type VerifyTokenPayload = {
  sub: "customer";
  type: "verify";
  rid: string;
  tid?: string;
  scope: "location" | "pin";
  ver?: number;
};

export type TrackTokenPayload = {
  sub: "customer";
  type: "track";
  oid: string;
};

export type SuperAdminTokenPayload = {
  sub: string;
  type: "superadmin";
  name: string;
  email: string;
  ver?: number;
};

export type AnyTokenPayload =
  | StaffTokenPayload
  | VerifyTokenPayload
  | TrackTokenPayload
  | SuperAdminTokenPayload;

function secretKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 24) {
    throw new Error("JWT_SECRET must be set to at least 24 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function signStaffToken(staff: {
  id: string;
  role: StaffRole | string;
  restaurantId: string;
  name: string;
  email: string;
  tokenVersion?: number;
}): Promise<string> {
  return signStaffJwt(staff);
}

export async function verifyToken<T extends AnyTokenPayload = AnyTokenPayload>(
  token: string | undefined | null,
): Promise<T | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: ["HS256"],
    });
    return payload as unknown as T;
  } catch {
    return null;
  }
}

export async function signStaffJwt(staff: {
  id: string;
  role: StaffRole | string;
  restaurantId: string;
  name: string;
  email: string;
  tokenVersion?: number;
}): Promise<string> {
  return new SignJWT({
    type: "staff",
    role: staff.role,
    restaurantId: staff.restaurantId,
    name: staff.name,
    email: staff.email,
    ver: staff.tokenVersion ?? 0,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(staff.id)
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secretKey());
}

export async function signSuperAdminToken(admin: {
  id: string;
  name: string;
  email: string;
  tokenVersion?: number;
}): Promise<string> {
  return new SignJWT({
    type: "superadmin",
    name: admin.name,
    email: admin.email,
    ver: admin.tokenVersion ?? 0,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(admin.id)
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secretKey());
}

export async function signVerifyToken(input: {
  restaurantId: string;
  scope: "location" | "pin";
  tableId?: string;
  pinVersion?: number;
}): Promise<string> {
  return new SignJWT({
    type: "verify",
    rid: input.restaurantId,
    tid: input.tableId,
    scope: input.scope,
    ver: input.pinVersion,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject("customer")
    .setIssuedAt()
    .setExpirationTime(input.scope === "location" ? "30m" : "4h")
    .sign(secretKey());
}

export async function signTrackToken(orderId: string): Promise<string> {
  return new SignJWT({ type: "track", oid: orderId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject("customer")
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secretKey());
}
