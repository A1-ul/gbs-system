import dns from 'dns/promises';
import net from 'net';
import { AppError } from '../errors/AppError';
import { getEnv } from '../../config/env';

const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
  '0.0.0.0',
  '::',
  'instance-data'
]);

function isPrivateOrMetadataIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Cloud metadata / link-local
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
  return false;
}

/**
 * SSRF-safe external endpoint validation for registered GBS operational systems.
 * Blocks cloud metadata endpoints, RFC1918 private IPs, embedded credentials, and non-HTTP(S) schemes.
 */
export function assertSafeSystemEndpointUrl(rawUrl: string, fieldName: string, options?: { allowLoopbackInDev?: boolean }): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError(400, 'INVALID_ENDPOINT_URL', `${fieldName} is not a valid URL.`);
  }

  const env = getEnv();
  const isProdOrStaging = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';

  if (parsed.username || parsed.password) {
    throw new AppError(400, 'SSRF_BLOCKED_EMBEDDED_CREDENTIALS', `${fieldName} must not include embedded credentials.`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError(400, 'SSRF_BLOCKED_PROTOCOL', `${fieldName} must use HTTPS.`);
  }
  if (isProdOrStaging && parsed.protocol !== 'https:') {
    throw new AppError(400, 'HTTPS_REQUIRED_IN_PRODUCTION', `${fieldName} must strictly use HTTPS in staging/production.`);
  }

  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.internal') || host.endsWith('.local')) {
    throw new AppError(400, 'SSRF_BLOCKED_HOST', `${fieldName} targets a prohibited internal or metadata hostname.`);
  }

  const allowLoopback = Boolean(options?.allowLoopbackInDev) && !isProdOrStaging;
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  if (isLoopback && !allowLoopback) {
    throw new AppError(400, 'SSRF_BLOCKED_LOOPBACK', `${fieldName} cannot target loopback addresses.`);
  }

  if (net.isIP(host.replace(/^\[|\]$/g, '')) && !isLoopback && isPrivateOrMetadataIp(host)) {
    throw new AppError(400, 'SSRF_BLOCKED_PRIVATE_IP', `${fieldName} cannot target private or link-local IP ranges.`);
  }

  return parsed.toString().replace(/\/$/, '');
}

/**
 * DNS-rebinding-safe validation invoked immediately before Layer A performs an outbound HTTP dispatch.
 * Resolves all DNS A/AAAA records and rejects any target resolving to private, link-local, or metadata IPs.
 */
export async function assertResolvedHostSafeForOutboundDispatch(
  rawUrl: string,
  fieldName: string,
  options?: { allowLoopbackInDev?: boolean }
): Promise<string> {
  const safeUrl = assertSafeSystemEndpointUrl(rawUrl, fieldName, options);
  const parsed = new URL(safeUrl);
  const env = getEnv();
  const isProdOrStaging = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
  const allowLoopback = Boolean(options?.allowLoopbackInDev) && !isProdOrStaging;
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();

  // IP literal already verified by assertSafeSystemEndpointUrl
  if (net.isIP(host)) {
    return safeUrl;
  }

  if ((host === 'localhost' || host === '127.0.0.1') && allowLoopback) {
    return safeUrl;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new AppError(502, 'TARGET_HOST_DNS_UNRESOLVABLE', `Unable to resolve target endpoint host '${host}'.`);
  }

  if (!addresses || addresses.length === 0) {
    throw new AppError(502, 'TARGET_HOST_DNS_UNRESOLVABLE', `No DNS records found for target endpoint host '${host}'.`);
  }

  for (const record of addresses) {
    const ip = record.address.toLowerCase();
    const isResolvedLoopback = ip === '127.0.0.1' || ip === '::1';
    if (isResolvedLoopback && allowLoopback) continue;
    if (isPrivateOrMetadataIp(ip)) {
      throw new AppError(
        403,
        'SSRF_DNS_REBINDING_BLOCKED',
        `Target host '${host}' resolved to prohibited private/metadata IP '${ip}'. Outbound dispatch blocked.`
      );
    }
  }

  return safeUrl;
}
