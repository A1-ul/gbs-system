import React, { useState, useEffect } from "react";
import {
  GLOBAL_COUNTRIES,
  GLOBAL_LANGUAGES,
  HEADMASTER_ROLES,
  isDeveloperPortalContext,
  resolveCurrentUserRole,
  getPreferredCountryCode,
  getPreferredLanguageCode,
  getCountryProfile,
  getLanguageProfile,
  setGlobalLocalePreferences,
  applyDocumentLocale
} from "../../utils/i18nCountryEngine";

/**
 * Global Multi-Language & Country Norms Switcher
 * - Available on EVERY dashboard across the entire system (Headmaster, Teacher, Student, Parent,
 *   Accountant, Staff, HR, Secretary, Clinic, Alumni, Position Office, AND Developer Control Center).
 * - Translates the entire visible system into the user's preferred language (32 languages + RTL support).
 * - Developer's language selection stays isolated to the Developer Dashboard without modifying school tenants.
 */
export default function GlobalLocaleSelector({
  compact = true,
  variant = "full", // "full" (Country + Language) | "topbar" (Compact Dashboard Language Multi-Switcher)
  showCountry = true
}) {
  const isDevCtx = isDeveloperPortalContext();
  const [countryCode, setCountryCode] = useState(() => getPreferredCountryCode());
  const [languageCode, setLanguageCode] = useState(() => getPreferredLanguageCode());

  useEffect(() => {
    const latestLang = getPreferredLanguageCode();
    const latestCountry = getPreferredCountryCode();
    if (latestLang !== languageCode) setLanguageCode(latestLang);
    if (latestCountry !== countryCode) setCountryCode(latestCountry);
    applyDocumentLocale(latestLang, latestCountry);

    const onLocaleEvent = (e) => {
      if (e?.detail?.country?.code) setCountryCode(e.detail.country.code);
      if (e?.detail?.language?.code) setLanguageCode(e.detail.language.code);
    };
    window.addEventListener("gbs_locale_changed", onLocaleEvent);
    return () => window.removeEventListener("gbs_locale_changed", onLocaleEvent);
  }, [isDevCtx]);

  const role = resolveCurrentUserRole();
  const isHeadmaster = !isDevCtx && HEADMASTER_ROLES.has(role);

  const handleCountryChange = async (e) => {
    const nextCountryCode = e.target.value;
    const nextCountry = getCountryProfile(nextCountryCode);
    setCountryCode(nextCountry.code);
    await setGlobalLocalePreferences({ countryCode: nextCountry.code });
    if (window.showGBSOpenNotice) {
      window.showGBSOpenNotice(
        `${nextCountry.flag} ${nextCountry.name} norms active — Currency: ${nextCountry.currencyCode} (${nextCountry.currencySymbol.trim()}), Dial: ${nextCountry.dialCode}, Academic: ${nextCountry.termSystem}, Grading: ${nextCountry.gradingNorm}.`,
        "success",
        "COUNTRY NORMS UPDATED"
      );
    }
  };

  const handleLanguageChange = async (e) => {
    const nextLangCode = e.target.value;
    const nextLang = getLanguageProfile(nextLangCode);
    setLanguageCode(nextLang.code);
    await setGlobalLocalePreferences({
      languageCode: nextLang.code,
      scope: isDevCtx ? "DEVELOPER" : (isHeadmaster ? "TENANT" : "USER")
    });
    if (window.showGBSOpenNotice) {
      window.showGBSOpenNotice(
        isDevCtx
          ? `🌐 Developer Control Center language updated to ${nextLang.label} (${nextLang.rtl ? "RTL layout enabled" : "LTR layout active"}).`
          : isHeadmaster
            ? `🌐 Institution-wide system language updated to ${nextLang.label} (${nextLang.rtl ? "RTL layout enabled" : "LTR layout active"}). All staff, teachers, students, parents, accountant & HR dashboards for this school now follow this language.`
            : `🌐 Entire system display language updated to ${nextLang.label} (${nextLang.rtl ? "RTL layout enabled" : "LTR layout active"}).`,
        "success",
        isDevCtx ? "DEVELOPER LANGUAGE UPDATED" : (isHeadmaster ? "INSTITUTION LANGUAGE UPDATED" : "SYSTEM LANGUAGE UPDATED")
      );
    }
  };

  const isTopbar = variant === "topbar";
  const selectStyle = isTopbar
    ? {
        background: "#4A0404",
        color: "#FEF3C7",
        border: "1.5px solid #D4AF37",
        borderRadius: "9px",
        padding: "6px 10px",
        fontSize: "0.78rem",
        fontWeight: 800,
        cursor: "pointer",
        maxWidth: "178px",
        lineHeight: 1.2
      }
    : {
        background: "#081833",
        color: "#f5d061",
        border: "1px solid rgba(212, 175, 55, 0.65)",
        borderRadius: "10px",
        padding: compact ? "4px 8px" : "6px 12px",
        fontSize: compact ? "0.73rem" : "0.8rem",
        fontWeight: 800,
        cursor: "pointer",
        maxWidth: compact ? "165px" : "220px"
      };

  const renderCountryDropdown = showCountry && !isTopbar;

  return (
    <div
      data-gbs-no-translate="true"
      data-testid={isTopbar ? "dashboard-language-switcher" : "global-locale-selector"}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        flexWrap: "wrap",
        justifyContent: "center"
      }}
    >
      {renderCountryDropdown && (
        <select
          id="gbs-country-norms-select"
          name="gbsCountryNorms"
          aria-label="Select Country and Educational Norms"
          data-testid="country-norms-select"
          value={countryCode}
          onChange={handleCountryChange}
          style={selectStyle}
        >
          {GLOBAL_COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.flag} {c.name} ({c.currencySymbol.trim()})
            </option>
          ))}
        </select>
      )}

      <select
        id={isTopbar ? "gbs-dashboard-language-select" : "gbs-system-language-select"}
        name="gbsPreferredLanguage"
        aria-label="Select Preferred System Language"
        data-testid={isTopbar ? "dashboard-language-select" : "footer-language-select"}
        value={languageCode}
        onChange={handleLanguageChange}
        style={selectStyle}
      >
        {GLOBAL_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            🌐 {l.label}
          </option>
        ))}
      </select>
    </div>
  );
}
