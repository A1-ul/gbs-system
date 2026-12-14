import { useState, useEffect, useRef, useCallback } from "react";
import { getServerBaseUrl } from "../api/client/apiConfig";

const DEFAULT_DEBOUNCE_MS = 260;

/**
 * Universal Dynamic Personalised Login Background Hook (HD-First, Race-Safe, Account-Isolated)
 *
 * - Initially displays the crisp HD real-life GBS fallback image (`fallbackImage`).
 * - When a user enters an account identifier (email, username, or staff/admission ID),
 *   securely queries `POST /api/v1/auth/login-background/resolve` within `(productId, tenant)`.
 * - Cancels any stale in-flight requests via `AbortController` + sequence IDs so fast typing
 *   or switching accounts NEVER leaks a previous user's photograph.
 * - Preloads the resolved HD image before swapping so there is zero broken flicker,
 *   and always degrades silently to `fallbackImage` if unavailable (never blocking auth).
 */
export function useDynamicLoginBackground({
  identifier = "",
  fallbackImage = "/assets/gbs-login-hero-campus.jpg",
  productId = "GBS_SCHOOL",
  tenantId = null,
  tenantCode = null,
  enabled = true,
  debounceMs = DEFAULT_DEBOUNCE_MS
} = {}) {
  const [resolvedUrl, setResolvedUrl] = useState(null);
  const [isPersonalised, setIsPersonalised] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [requiresTenantContext, setRequiresTenantContext] = useState(false);
  const [imageMeta, setImageMeta] = useState(null);

  const reqSeqRef = useRef(0);
  const abortRef = useRef(null);
  const lastKeyRef = useRef("");

  const clearPersonalisedBackground = useCallback(() => {
    reqSeqRef.current += 1;
    if (abortRef.current) {
      try { abortRef.current.abort(); } catch { }
      abortRef.current = null;
    }
    lastKeyRef.current = "";
    setResolvedUrl(null);
    setIsPersonalised(false);
    setIsResolving(false);
    setRequiresTenantContext(false);
    setImageMeta(null);
  }, []);

  const performResolve = useCallback(
    async (rawIdentifier, rawTenantId, rawTenantCode) => {
      const cleanId = String(rawIdentifier || "").trim();
      const cleanTenantCode = String(rawTenantCode || "").trim();
      const cleanTenantId = rawTenantId !== null && rawTenantId !== undefined && String(rawTenantId).trim() !== ""
        ? String(rawTenantId).trim()
        : null;

      if (!enabled || cleanId.length < 3) {
        clearPersonalisedBackground();
        return;
      }

      const lookupKey = `${productId}::${cleanTenantId || ""}::${cleanTenantCode.toUpperCase()}::${cleanId.toLowerCase()}`;
      if (lookupKey === lastKeyRef.current) {
        return;
      }
      lastKeyRef.current = lookupKey;

      const seq = ++reqSeqRef.current;
      if (abortRef.current) {
        try { abortRef.current.abort(); } catch { }
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setIsResolving(true);

      try {
        const base = getServerBaseUrl();
        const res = await fetch(`${base}/api/v1/auth/login-background/resolve`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({
            identifier: cleanId,
            productId,
            ...(cleanTenantId ? { tenantId: cleanTenantId } : {}),
            ...(cleanTenantCode ? { tenantCode: cleanTenantCode } : {})
          })
        });

        if (seq !== reqSeqRef.current) return;

        if (!res.ok) {
          setResolvedUrl(null);
          setIsPersonalised(false);
          setRequiresTenantContext(false);
          setImageMeta(null);
          setIsResolving(false);
          return;
        }

        const json = await res.json();
        if (seq !== reqSeqRef.current) return;

        const data = json?.data || {};
        setRequiresTenantContext(Boolean(data.requiresTenantContext));

        if (data.mode !== "PERSONALISED" || !data.mediaUrl) {
          setResolvedUrl(null);
          setIsPersonalised(false);
          setImageMeta(null);
          setIsResolving(false);
          return;
        }

        const absoluteMediaUrl = data.mediaUrl.startsWith("http")
          ? data.mediaUrl
          : `${base}${data.mediaUrl}`;

        // Preload & decode HD image off-screen before transitioning so the UI never flickers or breaks
        const preload = new Image();
        preload.decoding = "async";
        preload.crossOrigin = "anonymous";

        const loadedOk = await new Promise((resolve) => {
          const timer = setTimeout(() => resolve(false), 7000);
          preload.onload = () => {
            clearTimeout(timer);
            resolve(preload.naturalWidth > 0 && preload.naturalHeight > 0);
          };
          preload.onerror = () => {
            clearTimeout(timer);
            resolve(false);
          };
          preload.src = absoluteMediaUrl;
        });

        if (seq !== reqSeqRef.current) return;

        if (loadedOk) {
          setResolvedUrl(absoluteMediaUrl);
          setIsPersonalised(true);
          setImageMeta({
            width: Number(data.width) || preload.naturalWidth || 0,
            height: Number(data.height) || preload.naturalHeight || 0,
            imageVersion: Number(data.imageVersion) || 1,
            mimeType: data.mimeType || "image/jpeg"
          });
        } else {
          setResolvedUrl(null);
          setIsPersonalised(false);
          setImageMeta(null);
        }
      } catch (err) {
        if (err?.name === "AbortError" || seq !== reqSeqRef.current) return;
        setResolvedUrl(null);
        setIsPersonalised(false);
        setRequiresTenantContext(false);
        setImageMeta(null);
      } finally {
        if (seq === reqSeqRef.current) {
          setIsResolving(false);
        }
      }
    },
    [enabled, productId, clearPersonalisedBackground]
  );

  // Debounced auto-resolve whenever identifier or tenant context changes
  useEffect(() => {
    const cleanId = String(identifier || "").trim();
    if (!enabled || cleanId.length < 3) {
      clearPersonalisedBackground();
      return undefined;
    }

    const timer = setTimeout(() => {
      performResolve(cleanId, tenantId, tenantCode);
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [identifier, tenantId, tenantCode, enabled, debounceMs, performResolve, clearPersonalisedBackground]);

  // Clear immediately on logout / account switch / unmount so prior user photos never linger
  useEffect(() => {
    const onReset = () => clearPersonalisedBackground();
    window.addEventListener("gbs_login_background_reset", onReset);
    window.addEventListener("gbs_auth_session_cleared", onReset);
    window.addEventListener("gbs_presence_signout", onReset);
    return () => {
      window.removeEventListener("gbs_login_background_reset", onReset);
      window.removeEventListener("gbs_auth_session_cleared", onReset);
      window.removeEventListener("gbs_presence_signout", onReset);
      if (abortRef.current) {
        try { abortRef.current.abort(); } catch { }
      }
    };
  }, [clearPersonalisedBackground]);

  const resolveNow = useCallback(() => {
    lastKeyRef.current = "";
    performResolve(identifier, tenantId, tenantCode);
  }, [identifier, tenantId, tenantCode, performResolve]);

  return {
    backgroundSrc: isPersonalised && resolvedUrl ? resolvedUrl : fallbackImage,
    fallbackImage,
    isPersonalised,
    isResolving,
    requiresTenantContext,
    imageMeta,
    clearPersonalisedBackground,
    resolveNow
  };
}

export default useDynamicLoginBackground;
