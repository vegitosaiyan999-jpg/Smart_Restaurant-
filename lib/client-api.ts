export const TOKEN_STORAGE_KEY = "sro_token";

export class ClientApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public data?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ClientApiError";
  }
}

export function readStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeToken(token: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private mode; cookie auth still works.
  }
}

export async function apiFetch<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  const isForm = typeof FormData !== "undefined" && init.body instanceof FormData;
  if (init.body && !isForm && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const token = readStoredToken();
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
    throw new ClientApiError(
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
    throw new ClientApiError(
      typeof data?.error === "string" ? data.error : `Request failed (${response.status})`,
      response.status,
      typeof data?.code === "string" ? data.code : undefined,
      data ?? undefined,
    );
  }
  return data as T;
}

/**
 * Returns a fresh staff JWT using the httpOnly session cookie and refreshes the
 * copy used for Socket.io auth. It always verifies server-side (even when a
 * token is already stored) so a revoked or inactive user cannot be restored
 * from a stale localStorage token; on 401 the stored token is cleared.
 */
export async function ensureStaffToken(_force = false): Promise<string | null> {
  const existing = readStoredToken();
  try {
    const headers = new Headers();
    if (existing) headers.set("authorization", `Bearer ${existing}`);
    const response = await fetch("/api/auth/me", {
      headers,
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) {
      storeToken(null);
      return null;
    }
    const data = (await response.json()) as { token?: string };
    if (data.token) {
      storeToken(data.token);
      return data.token;
    }
    return null;
  } catch {
    // Network error: keep the stored token; the server still gates every request.
    return existing;
  }
}
