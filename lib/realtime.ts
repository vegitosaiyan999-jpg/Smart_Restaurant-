/**
 * Next.js route handlers run on one origin and the Socket.io server on another
 * (locally :3000 and :3001; on Vercel + Railway, the same split applies).
 * Route handlers call this tiny internal endpoint to broadcast.
 */
export async function emitRealtime(
  rooms: string | string[],
  event: string,
  data: unknown,
): Promise<boolean> {
  const base = (process.env.REALTIME_INTERNAL_URL ?? "http://127.0.0.1:3001").replace(
    /\/$/,
    "",
  );
  const key = process.env.INTERNAL_API_KEY;
  if (!key) return false;
  try {
    const response = await fetch(`${base}/internal/emit`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-key": key,
      },
      body: JSON.stringify({ rooms: Array.isArray(rooms) ? rooms : [rooms], event, data }),
      cache: "no-store",
      signal: AbortSignal.timeout(1_500),
    });
    return response.ok;
  } catch {
    // Realtime is an enhancement. Pages poll and revalidate without it.
    return false;
  }
}

/**
 * Tenant-scoped Socket.IO room names. Every room is namespaced by restaurant
 * so one tenant's events never reach another tenant's sockets. The realtime
 * server (server/realtime.ts) joins sockets to these same rooms after
 * database-backed authentication.
 */
export const REALTIME = {
  staff: (restaurantId: string) => `restaurant:${restaurantId}:staff`,
  owners: (restaurantId: string) => `restaurant:${restaurantId}:owners`,
  kds: (restaurantId: string) => `restaurant:${restaurantId}:kds`,
  order: (restaurantId: string, orderId: string) =>
    `restaurant:${restaurantId}:order:${orderId}`,
  track: (restaurantId: string, orderId: string) =>
    `restaurant:${restaurantId}:track:${orderId}`,
} as const;
