import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

function pinKey(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is required");
  return createHash("sha256")
    .update(`pin-encryption:v1:${secret}`)
    .digest();
}

/** Generates a uniformly random 4-digit PIN, keeping leading zeroes. */
export function generatePin(): string {
  return randomInt(0, 10_000).toString().padStart(4, "0");
}

/** Prevents an attacker with a database dump from brute-forcing 4-digit PINs offline. */
export function hashPin(
  pin: string,
  restaurantId: string,
  pinVersion: number,
): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is required");
  return createHmac("sha256", secret)
    .update(`table-pin:v1:${restaurantId}:${pinVersion}:${pin}`)
    .digest("hex");
}

export function verifyPin(input: {
  pin: string;
  restaurantId: string;
  pinVersion: number;
  expectedHash: string;
}): boolean {
  try {
    const actual = Buffer.from(
      hashPin(input.pin, input.restaurantId, input.pinVersion),
      "hex",
    );
    const expected = Buffer.from(input.expectedHash, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Manager dashboards need to display PINs, so encrypt at rest instead of storing plaintext. */
export function encryptPin(pin: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", pinKey(), iv);
  const encrypted = Buffer.concat([cipher.update(pin, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((b) => b.toString("base64url")).join(".");
}

export function decryptPin(payload: string): string | null {
  try {
    const [ivB64, tagB64, dataB64] = payload.split(".");
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      pinKey(),
      Buffer.from(ivB64, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

/** Hashes client IPs before persisting them for PIN brute-force protection. */
export function hashIp(ip: string): string {
  return createHash("sha256")
    .update(`ip:v1:${process.env.JWT_SECRET ?? "dev"}:${ip}`)
    .digest("hex");
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}
