// In-memory Bearer token store (never persisted in localStorage/sessionStorage)
let activeBearerToken: string | null = null;

export function setAuthToken(token: string | null): void {
  activeBearerToken = token;
}

export function getAuthToken(): string | null {
  return activeBearerToken;
}

const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (activeBearerToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${activeBearerToken}`);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const maxAttempts = 3;
  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await fetch(input, {
      ...init,
      headers,
      credentials: 'include',
    });
    lastResponse = res;

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isTransientHtml =
      TRANSIENT_GATEWAY_STATUSES.has(res.status) && !contentType.includes('application/json');

    if (!isTransientHtml || attempt === maxAttempts - 1) {
      return res;
    }

    await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
  }

  return lastResponse!;
}

export async function readApiJson<T = Record<string, unknown>>(res: Response): Promise<T> {
  const rawText = await res.text();
  if (!rawText.trim()) {
    if (!res.ok) {
      throw new Error(`Server returned status HTTP ${res.status}. Please try again.`);
    }
    return {} as T;
  }

  const trimmed = rawText.trim();
  if (trimmed.startsWith('<')) {
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(
        `The PixelDebris server is temporarily starting up (HTTP ${res.status}). Please wait a moment and try again.`,
      );
    }
    if (res.status === 403) {
      throw new Error(
        'Access denied (HTTP 403). Please verify your account role or permissions and try again.',
      );
    }
    if (res.status === 401) {
      throw new Error('Authentication required. Please sign in to continue.');
    }
    throw new Error(
      `Server communication error (HTTP ${res.status}). Please refresh the page and try again.`,
    );
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      res.ok
        ? 'Received an invalid response format from the server.'
        : `Request failed with status HTTP ${res.status}. Please try again.`,
    );
  }
}
