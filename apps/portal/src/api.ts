/**
 * The API client for the dietitian website, generated from the OpenAPI schema (packages/api-client).
 * Tokens stay in sessionStorage: they end when the tab closes, and nothing is kept on the computer after that.
 */
import { createApiClient, type ApiErrorBody } from '@humantwin/api-client';

export const apiBaseUrl: string =
  (import.meta.env.VITE_API_URL as string | undefined) ?? `${location.protocol}//${location.hostname}:8000`;

type Tokens = { access: string; refresh: string };
const KEY = 'humantwin.portal.tokens';
let signedOut: () => void = () => {};

export const tokens = {
  get(): Tokens | null {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  },
  set(t: Tokens | null) {
    if (t) sessionStorage.setItem(KEY, JSON.stringify(t));
    else sessionStorage.removeItem(KEY);
  },
  onSignedOut(fn: () => void) {
    signedOut = fn;
  },
};

let refreshing: Promise<boolean> | null = null;

async function refresh(fetchImpl: typeof fetch): Promise<boolean> {
  const t = tokens.get();
  if (!t) return false;
  const r = await fetchImpl(`${apiBaseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: t.refresh }),
  }).catch(() => null);
  if (!r?.ok) {
    if (r?.status === 401) {
      tokens.set(null);
      signedOut();
    }
    return false;
  }
  const body = (await r.json()) as { access_token: string; refresh_token: string };
  tokens.set({ access: body.access_token, refresh: body.refresh_token });
  return true;
}

/** fetch with the access token; one refresh and one retry on a 401. */
export function authFetch(fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const withToken = (req: Request) => {
    const t = tokens.get();
    const headers = new Headers(req.headers);
    if (t) headers.set('Authorization', `Bearer ${t.access}`);
    return new Request(req, { headers });
  };
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const copy = req.clone();
    const res = await fetchImpl(withToken(req));
    if (res.status !== 401 || !tokens.get() || req.url.includes('/api/v1/auth/')) return res;
    refreshing ??= refresh(fetchImpl).finally(() => (refreshing = null));
    return (await refreshing) ? fetchImpl(withToken(copy)) : res;
  };
}

export const api = createApiClient(apiBaseUrl, authFetch());

export type Failure = Error & { status?: number; code?: string };

export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error !== undefined || result.data === undefined) {
    const body = result.error as ApiErrorBody | undefined;
    const err: Failure = new Error(
      typeof body?.message === 'string' ? body.message : 'Something went wrong. Try again.',
    );
    err.status = result.response.status;
    err.code = body?.code ?? undefined;
    throw err;
  }
  return result.data;
}

/** A random Idempotency-Key (CI02): the same one for every retry of one form. */
export function newKey(): string {
  return crypto.randomUUID().replace(/-/g, '');
}
