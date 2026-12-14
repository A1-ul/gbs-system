import crypto from 'crypto';

export interface GbsServiceClientConfig {
  controlPlaneBaseUrl: string;
  systemCode: string;
  keyId: string;
  signingSecret: string;
  timeoutMs?: number;
}

export interface SignedRequestHeaders {
  'X-GBS-System-Code': string;
  'X-GBS-Key-Id': string;
  'X-GBS-Timestamp': string;
  'X-GBS-Nonce': string;
  'X-GBS-Signature': string;
}

export interface GbsControlPlaneResponse<T = unknown> {
  httpStatus: number;
  ok: boolean;
  body: T | null;
}

/**
 * Computes the exact Layer B -> Layer A canonical request string expected by authenticateSystem.ts.
 */
export function buildServiceRequestCanonicalString(params: {
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  bodyRaw: string;
}): string {
  const bodyHash = crypto.createHash('sha256').update(params.bodyRaw, 'utf8').digest('hex');
  return `${params.method.toUpperCase()}\n${params.path}\n${params.timestamp}\n${params.nonce}\n${bodyHash}`;
}

/**
 * Reusable zero-trust signed HTTP client for GBS operational products connecting to Layer A Control Plane.
 * Signs every request with HMAC-SHA256 over method, path, timestamp, single-use nonce, and body digest.
 */
export class GbsCentralServiceClient {
  private readonly baseUrl: string;
  private readonly systemCode: string;
  private readonly keyId: string;
  private readonly signingSecret: string;
  private readonly timeoutMs: number;

  constructor(config: GbsServiceClientConfig) {
    if (!config.controlPlaneBaseUrl || !config.systemCode || !config.keyId || !config.signingSecret) {
      throw new Error('GbsCentralServiceClient requires controlPlaneBaseUrl, systemCode, keyId, and signingSecret.');
    }
    this.baseUrl = config.controlPlaneBaseUrl.replace(/\/+$/, '');
    this.systemCode = config.systemCode.trim().toUpperCase();
    this.keyId = config.keyId.trim();
    this.signingSecret = config.signingSecret;
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  public buildSignedHeaders(params: {
    method: string;
    path: string;
    bodyRaw?: string;
    timestamp?: string;
    nonce?: string;
  }): SignedRequestHeaders {
    const timestamp = params.timestamp ?? String(Date.now());
    const nonce = params.nonce ?? crypto.randomBytes(16).toString('hex');
    const cleanPath = params.path.split('?')[0];
    const canonical = buildServiceRequestCanonicalString({
      method: params.method,
      path: cleanPath,
      timestamp,
      nonce,
      bodyRaw: params.bodyRaw ?? ''
    });
    const signature = crypto
      .createHmac('sha256', this.signingSecret)
      .update(canonical, 'utf8')
      .digest('hex');

    return {
      'X-GBS-System-Code': this.systemCode,
      'X-GBS-Key-Id': this.keyId,
      'X-GBS-Timestamp': timestamp,
      'X-GBS-Nonce': nonce,
      'X-GBS-Signature': signature
    };
  }

  public async requestSigned<T = Record<string, unknown>>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    apiPath: string,
    body?: Record<string, unknown>,
    override?: { timestamp?: string; nonce?: string; signatureOverride?: string }
  ): Promise<GbsControlPlaneResponse<T>> {
    const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
    const hasBody = body !== undefined && body !== null && Object.keys(body).length > 0;
    const bodyRaw = hasBody ? JSON.stringify(body) : '';

    const headers = this.buildSignedHeaders({
      method,
      path: normalizedPath,
      bodyRaw,
      timestamp: override?.timestamp,
      nonce: override?.nonce
    });
    if (override?.signatureOverride) {
      headers['X-GBS-Signature'] = override.signatureOverride;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const resp = await fetch(`${this.baseUrl}${normalizedPath}`, {
        method,
        headers: {
          ...headers,
          ...(hasBody ? { 'Content-Type': 'application/json' } : {})
        },
        ...(hasBody ? { body: bodyRaw } : {}),
        signal: controller.signal
      });
      const text = await resp.text();
      let parsed: T | null = null;
      try {
        parsed = text ? (JSON.parse(text) as T) : null;
      } catch {
        parsed = null;
      }
      return {
        httpStatus: resp.status,
        ok: resp.ok,
        body: parsed
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public sendSignedHandshake(metadata?: Record<string, unknown>) {
    return this.requestSigned('POST', '/api/v1/systems/handshake/ping', metadata);
  }

  public checkTenantEntitlement(query: {
    tenantCode?: string;
    externalTenantId?: string;
    tenantUid?: string;
  }) {
    return this.requestSigned('POST', '/api/v1/tenants/system-check', query as Record<string, unknown>);
  }

  public syncTenantMapping(payload: {
    tenantUid: string;
    externalTenantId: string;
    activeUserCount?: number;
  }) {
    return this.requestSigned('POST', '/api/v1/tenants/system-sync', payload as Record<string, unknown>);
  }

  public verifyLicenseOnline(envelope: Record<string, unknown>) {
    return this.requestSigned('POST', '/api/v1/licensing/verify', { envelope });
  }

  public fetchLicenseRevocationList() {
    return this.requestSigned('GET', '/api/v1/licensing/revocation-list');
  }

  public reportHealthTelemetry(payload: {
    status: 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY';
    version: string;
    databaseStatus: string;
    activeTenantCount: number;
    latencyMs?: number;
    details?: Record<string, unknown>;
  }) {
    return this.requestSigned('POST', '/api/v1/health-telemetry/report', payload as unknown as Record<string, unknown>);
  }

  public reportSecurityEvent(payload: {
    eventType: string;
    severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    tenantId?: string;
    tenantUid?: string;
    protectedAccountRef?: string;
    sourceIp?: string;
    deviceSummary?: string;
    approxNetworkLocation?: {
      countryCode?: string;
      city?: string;
      lat?: number;
      lon?: number;
    };
    summary: string;
    metadata?: Record<string, unknown>;
  }) {
    return this.requestSigned('POST', '/api/v1/soc/events/ingest', payload as unknown as Record<string, unknown>);
  }
}
