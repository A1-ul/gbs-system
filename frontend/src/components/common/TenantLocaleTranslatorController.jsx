import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import {
  applyDocumentLocale,
  getPreferredCountryCode,
  getPreferredLanguageCode,
  syncTenantLocaleFromServer
} from "../../utils/i18nCountryEngine";

/**
 * Global Route-Aware System Language & Full-DOM Translation Coordinator
 * - Translates ALL written UI text across EVERY portal (Institutional Dashboards,
 *   Public Pages, Dedicated Module Pages, AND the Developer Control Center)
 *   according to the active user's or institution's preferred language.
 * - Developer language preference remains isolated from school tenants.
 */
export default function TenantLocaleTranslatorController() {
  const location = useLocation();

  useEffect(() => {
    const pathname = String(location.pathname || "").toLowerCase();

    // Apply active language cleanly immediately on every route navigation
    applyDocumentLocale(getPreferredLanguageCode(), getPreferredCountryCode());

    const isPublicAuthRoute =
      pathname === "/login" ||
      pathname.startsWith("/login/") ||
      pathname === "/signup" ||
      pathname.startsWith("/signup/") ||
      pathname === "/developer/login" ||
      pathname === "/developer-control-center/login";

    let pollTimer = null;
    if (!isPublicAuthRoute) {
      syncTenantLocaleFromServer();
      pollTimer = setInterval(() => {
        if (document.visibilityState !== "hidden") {
          syncTenantLocaleFromServer();
        }
      }, 15000);

      const handleFocus = () => syncTenantLocaleFromServer();
      window.addEventListener("focus", handleFocus);

      return () => {
        if (pollTimer) clearInterval(pollTimer);
        window.removeEventListener("focus", handleFocus);
      };
    }

    return undefined;
  }, [location.pathname]);

  useEffect(() => {
    const onLocaleChanged = () => {
      applyDocumentLocale(getPreferredLanguageCode(), getPreferredCountryCode());
    };

    const onStorage = (e) => {
      if (e?.key && e.key.startsWith("gbs_preferred_")) {
        onLocaleChanged();
      }
    };

    window.addEventListener("gbs_locale_changed", onLocaleChanged);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("gbs_locale_changed", onLocaleChanged);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
