export const SUPER_TOKEN_KEY = "sro_super_token";

export class SuperAdminApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public data?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "SuperAdminApiError";
  }
}

export function readSuperToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(SUPER_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function storeSuperToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(SUPER_TOKEN_KEY, token);
    else window.localStorage.removeItem(SUPER_TOKEN_KEY);
  } catch {
    // Storage may be unavailable (private mode); cookie auth still works.
  }
}

/** Fetch a Super Admin API route with the super-admin bearer token attached. */
export async function superAdminFetch<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const token = readSuperToken();
  if (token) headers.set("authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new SuperAdminApiError(
      "We couldn't reach the server. Check your connection and try again.",
      0,
      "NETWORK_ERROR",
    );
  }
  const text = await response.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw new SuperAdminApiError(
      typeof data?.error === "string" ? data.error : `Request failed (${response.status})`,
      response.status,
      typeof data?.code === "string" ? data.code : undefined,
      data ?? undefined,
    );
  }
  return data as T;
}

/** Refresh the in-memory super-admin token from the httpOnly session cookie. */
export async function ensureSuperAdminToken(force = false): Promise<string | null> {
  const existing = readSuperToken();
  if (existing && !force) return existing;
  try {
    const response = await fetch("/api/super-admin/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) {
      storeSuperToken(null);
      return null;
    }
    const data = (await response.json()) as { token?: string };
    if (data.token) {
      storeSuperToken(data.token);
      return data.token;
    }
    return null;
  } catch {
    return existing;
  }
}