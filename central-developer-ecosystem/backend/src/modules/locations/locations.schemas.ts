import { z } from 'zod';

export const upsertTenantLocationSchema = z
  .object({
    registeredAddress: z.string().trim().min(5).max(300),
    city: z.string().trim().min(2).max(100),
    region: z.string().trim().min(2).max(100),
    countryCode: z
      .string()
      .trim()
      .length(2)
      .regex(/^[A-Za-z]{2}$/),
    postalCode: z.string().trim().max(32).nullable().optional(),
    source: z.enum(['EXPLICIT_GEOLOCATION', 'MANUAL_ADDRESS', 'GOOGLE_PLACES_VERIFIED']),
    consentGranted: z.boolean().default(false),
    consentNoticeText: z.string().trim().min(10).max(300).optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    googlePlaceId: z.string().trim().min(4).max(200).nullable().optional(),
    formattedPlaceAddress: z.string().trim().max(300).nullable().optional(),
    updateReason: z.string().trim().min(5).max(300)
  })
  .strict();

export const verifyLocationSchema = z
  .object({
    decision: z.enum(['VERIFIED', 'DISPUTED']),
    verificationNotes: z.string().trim().min(6).max(500)
  })
  .strict();

export const mapDirectoryQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  systemCode: z.string().trim().max(48).optional(),
  countryCode: z.string().trim().length(2).optional(),
  region: z.string().trim().max(100).optional(),
  lifecycleStatus: z.string().trim().max(48).optional(),
  verificationStatus: z.enum(['UNVERIFIED', 'VERIFIED', 'DISPUTED']).optional(),
  minLat: z.coerce.number().min(-90).max(90).optional(),
  maxLat: z.coerce.number().min(-90).max(90).optional(),
  minLng: z.coerce.number().min(-180).max(180).optional(),
  maxLng: z.coerce.number().min(-180).max(180).optional(),
  clusterPrecision: z.coerce.number().min(0.05).max(10).default(0.5),
  includeContacts: z
    .string()
    .optional()
    .transform((v) => v !== 'false')
});

export const geocodeProxySchema = z
  .object({
    address: z.string().trim().min(4).max(300),
    countryCode: z.string().trim().length(2).optional()
  })
  .strict();
