export type DeveloperRole =
  | 'DEVELOPER_OWNER'
  | 'SECURITY_ADMIN'
  | 'SYSTEM_ADMIN'
  | 'BILLING_ADMIN'
  | 'AUDITOR';

export interface DeveloperProfile {
  id: string;
  email: string;
  fullName: string;
  role: DeveloperRole;
  status: string;
  sessionScope?: 'FULL_CONTROL' | 'ENROLLMENT_ONLY';
}

export interface ApiResult<T = unknown> {
  ok: boolean;
  status: number;
  code?: string;
  message?: string;
  data?: T;
}

class CentralApiClient {
  private accessToken: string | null = null;

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  private getCsrfToken(): string | null {
    if (typeof document === 'undefined') return null;
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        if (k === 'gbs_central_csrf') {
          return decodeURIComponent(part.slice(idx + 1).trim());
        }
      }
    }
    return null;
  }

  async request<T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
    retryOnUnauthorized = true
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(extraHeaders || {})
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.accessToken && !headers.Authorization) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    const upperMethod = method.toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(upperMethod)) {
      const csrf = this.getCsrfToken();
      if (csrf && !headers['X-CSRF-Token']) {
        headers['X-CSRF-Token'] = csrf;
      }
    }

    try {
      const res = await fetch(path, {
        method: upperMethod,
        headers,
        credentials: 'include',
        body: body !== undefined ? JSON.stringify(body) : undefined
      });

      let parsed: Record<string, unknown> | null = null;
      const text = await res.text();
      if (text) {
        try {
          parsed = JSON.parse(text) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      // Automatic single refresh attempt on expired short-lived JWT (excluding auth endpoints)
      if (
        res.status === 401 &&
        retryOnUnauthorized &&
        this.accessToken &&
        !path.startsWith('/api/v1/identity/login') &&
        !path.startsWith('/api/v1/identity/session/refresh')
      ) {
        const refreshed = await this.refreshSession();
        if (refreshed) {
          return this.request<T>(method, path, body, extraHeaders, false);
        }
      }

      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          data: (parsed?.data !== undefined ? parsed.data : parsed) as T,
          message: typeof parsed?.message === 'string' ? parsed.message : undefined
        };
      }

      return {
        ok: false,
        status: res.status,
        code: typeof parsed?.code === 'string' ? parsed.code : `HTTP_${res.status}`,
        message:
          typeof parsed?.message === 'string'
            ? parsed.message
            : `Server responded with HTTP ${res.status}.`,
        data: parsed?.data as T | undefined
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        code: 'NETWORK_UNREACHABLE',
        message:
          err instanceof Error
            ? `Cannot reach Central Control Plane API: ${err.message}`
            : 'Cannot reach Central Control Plane API.'
      };
    }
  }

  async refreshSession(): Promise<boolean> {
    const csrf = this.getCsrfToken();
    // Skip network refresh probe when no active session CSRF cookie exists (prevents unauthenticated 403 console noise)
    if (!csrf) {
      this.accessToken = null;
      return false;
    }
    const res = await this.request<{ accessToken: string }>(
      'POST',
      '/api/v1/identity/session/refresh',
      {},
      { 'X-CSRF-Token': csrf },
      false
    );
    if (res.ok && res.data?.accessToken) {
      this.accessToken = res.data.accessToken;
      return true;
    }
    this.accessToken = null;
    return false;
  }

  get<T = Record<string, unknown>>(path: string) {
    return this.request<T>('GET', path);
  }

  post<T = Record<string, unknown>>(path: string, body?: unknown, headers?: Record<string, string>) {
    return this.request<T>('POST', path, body, headers);
  }

  patch<T = Record<string, unknown>>(path: string, body?: unknown, headers?: Record<string, string>) {
    return this.request<T>('PATCH', path, body, headers);
  }

  del<T = Record<string, unknown>>(path: string, body?: unknown, headers?: Record<string, string>) {
    return this.request<T>('DELETE', path, body, headers);
  }
}

export const centralApi = new CentralApiClient();

export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

export function randomIdempotencyKey(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${Date.now()}-${hex}`;
}
