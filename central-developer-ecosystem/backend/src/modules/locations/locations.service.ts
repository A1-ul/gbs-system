import type { DeveloperRole, Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/AppError';
import { resolveRuntimeSecretForInternalService } from '../permissions/secretsVault.service';

const COVERT_TRACKING_KEY_PATTERN =
  /workerid|employeegps|studentgps|covertlocation|backgroundtrack|livetrack|ipgeolocation/i;

export function assertNoCovertTrackingFields(payload: unknown): void {
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (COVERT_TRACKING_KEY_PATTERN.test(k)) {
        throw new AppError(
          400,
          'COVERT_TRACKING_PROHIBITED',
          `Prohibited covert tracking field '${k}': GBS only registers official institutional locations with explicit consent or manual entry.`
        );
      }
      walk(v);
    }
  };
  walk(payload);
}

/**
 * Reports Google Maps Platform server-side configuration status WITHOUT ever leaking raw API keys.
 */
export async function getMapsProviderStatus() {
  const key = await resolveRuntimeSecretForInternalService('GOOGLE_MAPS_SERVER_API_KEY');
  return {
    provider: 'GOOGLE_MAPS_PLATFORM',
    configured: Boolean(key),
    credentialsStoredServerSideOnly: true,
    manualAddressFallbackAlwaysAvailable: true,
    privacyNotice:
      'Location registration applies strictly to verified organisational premises with explicit consent or manual address entry. Covert user/worker tracking and IP-as-physical-location assumptions are prohibited.'
  };
}

/**
 * Backend-proxied Google Maps Geocoding API lookup.
 * Keeps GOOGLE_MAPS_SERVER_API_KEY strictly on the backend inside Managed Secrets Vault.
 * Honestly returns 503 MAPS_PROVIDER_NOT_CONFIGURED when key is unset — never fabricates coordinates!
 */
export async function geocodeAddressViaBackendProxy(input: { address: string; countryCode?: string }) {
  const key = await resolveRuntimeSecretForInternalService('GOOGLE_MAPS_SERVER_API_KEY');
  if (!key) {
    throw new AppError(
      503,
      'MAPS_PROVIDER_NOT_CONFIGURED',
      'GOOGLE_MAPS_SERVER_API_KEY is not configured in Managed Secrets Vault. Use manual address registration or provision a Google Maps server API key.',
      { manualFallbackSupported: true }
    );
  }

  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', input.address);
  if (input.countryCode) {
    url.searchParams.set('components', `country:${input.countryCode.trim().toUpperCase()}`);
  }
  url.searchParams.set('key', key.value);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(url.toString(), { signal: controller.signal });
    if (!resp.ok) {
      throw new AppError(502, 'MAPS_PROVIDER_UPSTREAM_ERROR', `Google Maps Geocoding API returned HTTP ${resp.status}.`);
    }
    const json = (await resp.json()) as {
      status?: string;
      results?: Array<{
        place_id?: string;
        formatted_address?: string;
        geometry?: { location?: { lat?: number; lng?: number } };
      }>;
    };
    if (json.status !== 'OK' || !json.results || json.results.length === 0) {
      throw new AppError(404, 'ADDRESS_NOT_FOUND', `Geocoding provider returned status '${json.status || 'UNKNOWN'}'.`);
    }
    const top = json.results[0];
    return {
      provider: 'GOOGLE_MAPS_PLATFORM',
      placeId: top.place_id || null,
      formattedAddress: top.formatted_address || input.address,
      latitude: top.geometry?.location?.lat ?? null,
      longitude: top.geometry?.location?.lng ?? null
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(502, 'MAPS_PROVIDER_UNREACHABLE', 'Unable to reach Google Maps Platform geocoding service.');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Registers or updates a tenant's official organisational location with explicit consent or manual address fallback.
 * Appends immutable entry to locationHistoryJson and syncs cleanly with GlobalTenant.
 */
export async function upsertTenantRegisteredLocation(params: {
  tenantId: string;
  actorId: string;
  registeredAddress: string;
  city: string;
  region: string;
  countryCode: string;
  postalCode?: string | null;
  source: 'EXPLICIT_GEOLOCATION' | 'MANUAL_ADDRESS' | 'GOOGLE_PLACES_VERIFIED';
  consentGranted: boolean;
  consentNoticeText?: string;
  latitude?: number | null;
  longitude?: number | null;
  googlePlaceId?: string | null;
  formattedPlaceAddress?: string | null;
  updateReason: string;
}) {
  const hasLat = params.latitude !== undefined && params.latitude !== null;
  const hasLng = params.longitude !== undefined && params.longitude !== null;
  if (hasLat !== hasLng) {
    throw new AppError(400, 'INCOMPLETE_COORDINATES', 'Provide both latitude and longitude together.');
  }

  if (params.source === 'EXPLICIT_GEOLOCATION') {
    if (!params.consentGranted || !params.consentNoticeText) {
      throw new AppError(
        400,
        'EXPLICIT_LOCATION_CONSENT_REQUIRED',
        'EXPLICIT_GEOLOCATION requires consentGranted=true and an explicit consentNoticeText.'
      );
    }
    if (!hasLat || !hasLng) {
      throw new AppError(400, 'COORDINATES_REQUIRED_FOR_GEOLOCATION', 'EXPLICIT_GEOLOCATION requires valid latitude and longitude.');
    }
  } else if (hasLat && hasLng && !params.consentGranted) {
    throw new AppError(
      400,
      'COORDINATES_REQUIRE_CONSENT',
      'Storing exact coordinates requires consentGranted=true; omit coordinates to register a manual address without GPS.'
    );
  }

  const prisma = getPrisma();
  const tenant = await prisma.globalTenant.findUnique({ where: { id: params.tenantId } });
  if (!tenant) throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');

  const existing = await prisma.tenantLocation.findUnique({ where: { tenantId: tenant.id } });
  const prevHistory = Array.isArray(existing?.locationHistoryJson) ? (existing!.locationHistoryJson as unknown[]) : [];
  const now = new Date();
  const nextHistory = [
    ...prevHistory,
    {
      event: existing ? 'LOCATION_UPDATED' : 'LOCATION_REGISTERED',
      actorId: params.actorId,
      source: params.source,
      consentGranted: params.consentGranted,
      registeredAddress: params.registeredAddress,
      city: params.city,
      region: params.region,
      countryCode: params.countryCode.toUpperCase(),
      latitude: hasLat ? params.latitude : null,
      longitude: hasLng ? params.longitude : null,
      reason: params.updateReason,
      at: now.toISOString()
    }
  ];

  const countryUpper = params.countryCode.trim().toUpperCase();

  const updated = await prisma.$transaction(async (tx) => {
    const loc = await tx.tenantLocation.upsert({
      where: { tenantId: tenant.id },
      create: {
        tenantId: tenant.id,
        registeredAddress: params.registeredAddress,
        city: params.city,
        region: params.region,
        countryCode: countryUpper,
        postalCode: params.postalCode || null,
        latitude: hasLat ? params.latitude : null,
        longitude: hasLng ? params.longitude : null,
        source: params.source,
        consentGranted: params.consentGranted,
        consentNoticeText: params.consentNoticeText || null,
        googlePlaceId: params.googlePlaceId || null,
        formattedPlaceAddress: params.formattedPlaceAddress || null,
        verificationStatus: 'UNVERIFIED',
        lastUpdatedById: params.actorId,
        locationHistoryJson: nextHistory as Prisma.InputJsonValue
      },
      update: {
        registeredAddress: params.registeredAddress,
        city: params.city,
        region: params.region,
        countryCode: countryUpper,
        postalCode: params.postalCode || null,
        latitude: hasLat ? params.latitude : null,
        longitude: hasLng ? params.longitude : null,
        source: params.source,
        consentGranted: params.consentGranted,
        consentNoticeText: params.consentNoticeText || null,
        googlePlaceId: params.googlePlaceId || null,
        formattedPlaceAddress: params.formattedPlaceAddress || null,
        verificationStatus: 'UNVERIFIED',
        verifiedById: null,
        verifiedAt: null,
        lastUpdatedById: params.actorId,
        locationHistoryJson: nextHistory as Prisma.InputJsonValue
      }
    });

    await tx.globalTenant.update({
      where: { id: tenant.id },
      data: {
        registeredAddress: params.registeredAddress,
        city: params.city,
        region: params.region,
        countryCode: countryUpper,
        latitude: hasLat ? params.latitude : null,
        longitude: hasLng ? params.longitude : null,
        locationSource: params.source,
        locationConsentGranted: params.consentGranted
      }
    });

    return loc;
  });

  return {
    location: {
      ...updated,
      latitude: updated.latitude !== null ? Number(updated.latitude) : null,
      longitude: updated.longitude !== null ? Number(updated.longitude) : null
    }
  };
}

/**
 * Developer verification of a registered tenant physical premises location.
 */
export async function verifyTenantLocation(params: {
  tenantId: string;
  actorId: string;
  decision: 'VERIFIED' | 'DISPUTED';
  verificationNotes: string;
}) {
  const prisma = getPrisma();
  const loc = await prisma.tenantLocation.findUnique({ where: { tenantId: params.tenantId } });
  if (!loc) {
    throw new AppError(404, 'TENANT_LOCATION_NOT_FOUND', 'No registered location record exists for this tenant.');
  }
  const now = new Date();
  const history = Array.isArray(loc.locationHistoryJson) ? (loc.locationHistoryJson as unknown[]) : [];
  const nextHistory = [
    ...history,
    {
      event: `LOCATION_${params.decision}`,
      verifiedById: params.actorId,
      verificationNotes: params.verificationNotes,
      at: now.toISOString()
    }
  ];

  const updated = await prisma.tenantLocation.update({
    where: { id: loc.id },
    data: {
      verificationStatus: params.decision,
      verifiedById: params.actorId,
      verifiedAt: now,
      verificationNotes: params.verificationNotes,
      locationHistoryJson: nextHistory as Prisma.InputJsonValue
    }
  });

  return {
    location: {
      ...updated,
      latitude: updated.latitude !== null ? Number(updated.latitude) : null,
      longitude: updated.longitude !== null ? Number(updated.longitude) : null
    }
  };
}

const CONTACT_PERMITTED_ROLES = new Set<DeveloperRole>(['DEVELOPER_OWNER', 'SYSTEM_ADMIN', 'SECURITY_ADMIN', 'BILLING_ADMIN']);

/**
 * Global Multi-Product Tenant Location Map Directory with Search, Filters, Bounding-Box & Geographic Grid Clustering.
 */
export async function getGlobalTenantMapDirectory(
  actorRole: DeveloperRole,
  query: {
    q?: string;
    systemCode?: string;
    countryCode?: string;
    region?: string;
    lifecycleStatus?: string;
    verificationStatus?: 'UNVERIFIED' | 'VERIFIED' | 'DISPUTED';
    minLat?: number;
    maxLat?: number;
    minLng?: number;
    maxLng?: number;
    clusterPrecision: number;
    includeContacts: boolean;
  }
) {
  const prisma = getPrisma();
  const where: Prisma.GlobalTenantWhereInput = {};
  if (query.systemCode) where.system = { systemCode: query.systemCode.trim().toUpperCase() };
  if (query.countryCode) where.countryCode = query.countryCode.trim().toUpperCase();
  if (query.region) where.region = { contains: query.region.trim(), mode: 'insensitive' };
  if (query.lifecycleStatus) where.lifecycleStatus = query.lifecycleStatus.trim().toUpperCase();
  if (query.q) {
    where.OR = [
      { officialName: { contains: query.q, mode: 'insensitive' } },
      { tenantUid: { contains: query.q, mode: 'insensitive' } },
      { city: { contains: query.q, mode: 'insensitive' } },
      { registeredAddress: { contains: query.q, mode: 'insensitive' } }
    ];
  }

  const tenants = await prisma.globalTenant.findMany({
    where,
    orderBy: { officialName: 'asc' },
    include: {
      system: { select: { systemCode: true, displayName: true, productCategory: true } },
      registeredLocation: true,
      licenses: { orderBy: { issuedAt: 'desc' }, take: 1, select: { licenseUid: true, status: true, expiresAt: true } },
      subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, select: { subscriptionRef: true, status: true, currentPeriodEnd: true } }
    }
  });

  const canSeeContacts = query.includeContacts && CONTACT_PERMITTED_ROLES.has(actorRole);

  const items = tenants
    .map((t) => {
      const loc = t.registeredLocation;
      const lat = loc?.latitude !== null && loc?.latitude !== undefined
        ? Number(loc.latitude)
        : t.latitude !== null
          ? Number(t.latitude)
          : null;
      const lng = loc?.longitude !== null && loc?.longitude !== undefined
        ? Number(loc.longitude)
        : t.longitude !== null
          ? Number(t.longitude)
          : null;
      const verStatus = loc?.verificationStatus || 'UNVERIFIED';

      return {
        tenantId: t.id,
        tenantUid: t.tenantUid,
        tenantName: t.officialName,
        systemCode: t.system.systemCode,
        systemName: t.system.displayName,
        productCategory: t.system.productCategory,
        countryCode: loc?.countryCode || t.countryCode,
        region: loc?.region || t.region,
        city: loc?.city || t.city,
        registeredAddress: loc?.registeredAddress || t.registeredAddress,
        coordinates: lat !== null && lng !== null ? { latitude: lat, longitude: lng } : null,
        locationSource: loc?.source || t.locationSource,
        verificationStatus: verStatus,
        lastAuthorisedLocationUpdate: (loc?.updatedAt || t.updatedAt).toISOString(),
        lifecycleStatus: t.lifecycleStatus,
        licenseStatus: t.licenses[0]?.status || 'NONE',
        licenseUid: t.licenses[0]?.licenseUid || null,
        subscriptionStatus: t.subscriptions[0]?.status || 'NONE',
        subscriptionRef: t.subscriptions[0]?.subscriptionRef || null,
        contacts: canSeeContacts
          ? { adminName: t.adminName, adminEmail: t.adminEmail, adminPhone: t.adminPhone }
          : null
      };
    })
    .filter((item) => {
      if (query.verificationStatus && item.verificationStatus !== query.verificationStatus) return false;
      if (
        query.minLat !== undefined ||
        query.maxLat !== undefined ||
        query.minLng !== undefined ||
        query.maxLng !== undefined
      ) {
        if (!item.coordinates) return false;
        if (query.minLat !== undefined && item.coordinates.latitude < query.minLat) return false;
        if (query.maxLat !== undefined && item.coordinates.latitude > query.maxLat) return false;
        if (query.minLng !== undefined && item.coordinates.longitude < query.minLng) return false;
        if (query.maxLng !== undefined && item.coordinates.longitude > query.maxLng) return false;
      }
      return true;
    });

  // Geographic Grid Clustering over all pinned coordinates
  const cellSize = query.clusterPrecision;
  const clusterMap = new Map<
    string,
    {
      sumLat: number;
      sumLng: number;
      count: number;
      systemBreakdown: Record<string, number>;
      tenantUids: string[];
    }
  >();

  let unpinnedManualCount = 0;
  for (const item of items) {
    if (!item.coordinates) {
      unpinnedManualCount += 1;
      continue;
    }
    const gx = Math.floor(item.coordinates.latitude / cellSize);
    const gy = Math.floor(item.coordinates.longitude / cellSize);
    const cellKey = `${gx}:${gy}`;
    let cell = clusterMap.get(cellKey);
    if (!cell) {
      cell = { sumLat: 0, sumLng: 0, count: 0, systemBreakdown: {}, tenantUids: [] };
      clusterMap.set(cellKey, cell);
    }
    cell.sumLat += item.coordinates.latitude;
    cell.sumLng += item.coordinates.longitude;
    cell.count += 1;
    cell.systemBreakdown[item.systemCode] = (cell.systemBreakdown[item.systemCode] || 0) + 1;
    cell.tenantUids.push(item.tenantUid);
  }

  const clusters = Array.from(clusterMap.entries()).map(([cellKey, c]) => ({
    clusterId: `CLU-${cellKey}`,
    centerLat: Number((c.sumLat / c.count).toFixed(6)),
    centerLng: Number((c.sumLng / c.count).toFixed(6)),
    tenantCount: c.count,
    systemBreakdown: c.systemBreakdown,
    tenantUids: c.tenantUids
  }));

  return {
    totalTenants: items.length,
    pinnedCount: items.length - unpinnedManualCount,
    unpinnedManualCount,
    clusterPrecisionDegrees: cellSize,
    clusters,
    pins: items
  };
}
