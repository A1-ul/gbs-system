/**
 * GBS Universal Dynamic Personalised Login Background — Reusable Multi-Product Frontend SDK
 *
 * Plug-and-play client integration contract for ALL GBS Company of Management Systems:
 *   - GBS_SCHOOL            (GBS School Management System)
 *   - GBS_HOSPITAL          (GBS Hospital Management System)
 *   - GBS_POLICE            (GBS Police Management System)
 *   - GBS_EXAM              (GBS Examination System)
 *   - GBS_NETWORK_SECURITY  (GBS Network Security Monitoring System)
 *   - GBS_REAL_ESTATE       (GBS Real Estate Management System)
 *   - GBS_COMPANY           (GBS Company Management System)
 *
 * Guarantees strict (productId, tenantId, accountId) isolation, zero cross-user cache reuse,
 * HD-preserving upload encoding, and silent degradation to standard HD GBS imagery on failure.
 */

import { getServerBaseUrl } from "../api/client/apiConfig";
import { encodeHdProfilePhotoFromFile } from "./hdProfileImage";

export const GBS_PRODUCTS = Object.freeze({
  SCHOOL: "GBS_SCHOOL",
  HOSPITAL: "GBS_HOSPITAL",
  POLICE: "GBS_POLICE",
  EXAM: "GBS_EXAM",
  NETWORK_SECURITY: "GBS_NETWORK_SECURITY",
  REAL_ESTATE: "GBS_REAL_ESTATE",
  COMPANY: "GBS_COMPANY"
});

export const GBS_PRODUCT_FALLBACK_BACKGROUNDS = Object.freeze({
  GBS_SCHOOL: "/assets/gbs-login-hero-campus.jpg",
  GBS_HOSPITAL: "/assets/real/school_clinic_medical.jpg",
  GBS_POLICE: "/assets/real/staff_gate_turnstile.jpg",
  GBS_EXAM: "/assets/real/teacher_scanner.jpg",
  GBS_NETWORK_SECURITY: "/assets/real/developer_engineer.jpg",
  GBS_REAL_ESTATE: "/assets/gbs-login-hero-campus.jpg",
  GBS_COMPANY: "/assets/real/headmaster_desk.jpg"
});

export function createGbsLoginBackgroundClient({
  productId = GBS_PRODUCTS.SCHOOL,
  apiBaseUrl = null,
  defaultFallbackImage = null
} = {}) {
  const normalizedProduct = String(productId || GBS_PRODUCTS.SCHOOL).trim().toUpperCase();
  const fallbackImage =
    defaultFallbackImage ||
    GBS_PRODUCT_FALLBACK_BACKGROUNDS[normalizedProduct] ||
    GBS_PRODUCT_FALLBACK_BACKGROUNDS.GBS_SCHOOL;

  const base = () => String(apiBaseUrl || getServerBaseUrl()).replace(/\/$/, "");

  const resolveBackground = async ({ identifier, tenantId = null, tenantCode = null, signal = undefined } = {}) => {
    const cleanId = String(identifier || "").trim();
    if (cleanId.length < 2) {
      return {
        mode: "STANDARD",
        productId: normalizedProduct,
        backgroundUrl: fallbackImage,
        requiresTenantContext: false,
        imageVersion: 0
      };
    }

    try {
      const res = await fetch(`${base()}/api/v1/auth/login-background/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal,
        body: JSON.stringify({
          productId: normalizedProduct,
          identifier: cleanId,
          ...(tenantId ? { tenantId } : {}),
          ...(tenantCode ? { tenantCode } : {})
        })
      });
      if (!res.ok) {
        return { mode: "STANDARD", productId: normalizedProduct, backgroundUrl: fallbackImage, requiresTenantContext: false, imageVersion: 0 };
      }
      const json = await res.json();
      const d = json?.data || {};
      if (d.mode === "PERSONALISED" && d.mediaUrl) {
        const absUrl = d.mediaUrl.startsWith("http") ? d.mediaUrl : `${base()}${d.mediaUrl}`;
        return {
          mode: "PERSONALISED",
          productId: normalizedProduct,
          backgroundUrl: absUrl,
          imageVersion: d.imageVersion || 1,
          width: d.width || 0,
          height: d.height || 0,
          requiresTenantContext: false
        };
      }
      return {
        mode: "STANDARD",
        productId: normalizedProduct,
        backgroundUrl: fallbackImage,
        requiresTenantContext: Boolean(d.requiresTenantContext),
        imageVersion: 0
      };
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      return { mode: "STANDARD", productId: normalizedProduct, backgroundUrl: fallbackImage, requiresTenantContext: false, imageVersion: 0 };
    }
  };

  const authHeaders = (token) => ({
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  });

  const getMyStatus = async (token) => {
    const res = await fetch(`${base()}/api/v1/profile/login-background?productId=${encodeURIComponent(normalizedProduct)}`, {
      method: "GET",
      headers: authHeaders(token),
      cache: "no-store"
    });
    return res.json();
  };

  const uploadMyPhoto = async (fileOrDataUrl, token) => {
    const photoDataUrl =
      typeof fileOrDataUrl === "string"
        ? fileOrDataUrl
        : (await encodeHdProfilePhotoFromFile(fileOrDataUrl)).dataUrl;
    const res = await fetch(`${base()}/api/v1/profile/login-background/photo`, {
      method: "PUT",
      headers: authHeaders(token),
      body: JSON.stringify({ productId: normalizedProduct, photoDataUrl })
    });
    return res.json();
  };

  const removeMyPhoto = async (token) => {
    const res = await fetch(`${base()}/api/v1/profile/login-background/photo?productId=${encodeURIComponent(normalizedProduct)}`, {
      method: "DELETE",
      headers: authHeaders(token)
    });
    return res.json();
  };

  const setMyPreference = async (enabled, token) => {
    const res = await fetch(`${base()}/api/v1/profile/login-background/preference`, {
      method: "PATCH",
      headers: authHeaders(token),
      body: JSON.stringify({ productId: normalizedProduct, enabled: Boolean(enabled) })
    });
    return res.json();
  };

  return {
    productId: normalizedProduct,
    fallbackImage,
    resolveBackground,
    getMyStatus,
    uploadMyPhoto,
    removeMyPhoto,
    setMyPreference
  };
}

export default createGbsLoginBackgroundClient;
