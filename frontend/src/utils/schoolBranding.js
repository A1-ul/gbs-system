import apiClient from "../api/client/apiClient";

const GENERIC_PLACEHOLDER_NAMES = new Set([
  "st. augustine international academy",
  "st. augustine science academy",
  "within de brain academy",
  "gbs international school",
  "gbs educational institution (main campus)",
  "gbs school management system",
  "gbs registered institution"
]);

export function getStoredUser() {
  try {
    const raw = localStorage.getItem("gbs_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function isDeveloperUser(userOverride = null) {
  const u = userOverride || getStoredUser();
  const role = String(u?.role || localStorage.getItem("gbs_auth_role") || "").toUpperCase();
  const path = typeof window !== "undefined" ? String(window.location?.pathname || "").toLowerCase() : "";
  if (path.includes("/developer")) return true;
  return role === "DEVELOPER";
}

function normalizeBrandingArg(optionsOrUser) {
  if (!optionsOrUser || typeof optionsOrUser !== "object") {
    return { isDeveloper: false, user: null, fallback: "GBS REGISTERED INSTITUTION" };
  }
  // Support BOTH getActiveSchoolName(currentUser) AND getActiveSchoolName({ isDeveloper, isDeveloperContext, user, fallback })
  const looksLikeOptions =
    "isDeveloper" in optionsOrUser ||
    "isDeveloperContext" in optionsOrUser ||
    "user" in optionsOrUser ||
    "fallback" in optionsOrUser;
  if (looksLikeOptions) {
    return {
      isDeveloper: Boolean(optionsOrUser.isDeveloper ?? optionsOrUser.isDeveloperContext ?? false),
      user: optionsOrUser.user || null,
      fallback: optionsOrUser.fallback || "GBS REGISTERED INSTITUTION"
    };
  }
  return {
    isDeveloper: String(optionsOrUser?.role || "").toUpperCase() === "DEVELOPER",
    user: optionsOrUser,
    fallback: "GBS REGISTERED INSTITUTION"
  };
}

/**
 * Resolves the exact registered / Headmaster-updated school name for the active tenant.
 * - On the Developer Dashboard, returns "GBS SCHOOL MANAGEMENT SYSTEM".
 * - On all Institutional Dashboards and ALL Official Documents (ID Cards, Transcripts,
 *   Report Cards, Fee Receipts, Certificates, Clinic Referrals, Lesson Plans, Seals),
 *   returns the exact school name saved by the Headmaster / Chancellor.
 */
export function getActiveSchoolName(optionsOrUser = {}) {
  const { isDeveloper, user, fallback } = normalizeBrandingArg(optionsOrUser);

  if (isDeveloper || isDeveloperUser(user)) {
    return "GBS SCHOOL MANAGEMENT SYSTEM";
  }

  const u = user || getStoredUser();
  const userTenantId = String(u?.tenantId || u?.tenant?.id || localStorage.getItem("gbs_tenant_id") || "").trim();
  const userTenantCode = String(u?.tenantCode || u?.tenant?.code || "").trim().toUpperCase();
  const userEmail = String(u?.email || "").trim().toLowerCase();

  // 1. Check tenant-specific custom school name saved by Headmaster / Chancellor (by tenantId OR tenantCode)
  if (userTenantId) {
    const byId = localStorage.getItem(`gbs_school_name_tid_${userTenantId}`);
    if (byId && byId.trim()) return byId.trim();
  }
  if (userTenantCode) {
    const byCode = localStorage.getItem(`gbs_school_name_${userTenantCode}`);
    if (byCode && byCode.trim()) return byCode.trim();
  }

  // 2. Check confirmed global gbs_report_school_name when Headmaster updated branding on this browser
  const storedReportName = localStorage.getItem("gbs_report_school_name");
  if (storedReportName && storedReportName.trim() && !GENERIC_PLACEHOLDER_NAMES.has(storedReportName.trim().toLowerCase())) {
    return storedReportName.trim();
  }

  // 3. Check explicit school name on the logged-in user object
  const fromUser =
    u?.schoolName ||
    u?.institutionName ||
    u?.tenantName ||
    u?.tenant?.name ||
    u?.institution;

  if (fromUser && String(fromUser).trim()) {
    const cleanFromUser = String(fromUser).trim();
    if (!GENERIC_PLACEHOLDER_NAMES.has(cleanFromUser.toLowerCase()) || userTenantCode === "GBS-MAIN") {
      return cleanFromUser;
    }
  }

  // 4. Look up in onboarding applications / archived tenants by user email or tenantCode
  try {
    const incoming = JSON.parse(localStorage.getItem("gbs_incoming_onboarding_applications") || "[]");
    const archived = JSON.parse(localStorage.getItem("gbs_archived_onboarded_tenants") || "[]");
    const allApps = [...incoming, ...archived];
    const matchedApp = allApps.find((app) => {
      const codeHit =
        userTenantCode &&
        (String(app.tenantCode || "").toUpperCase() === userTenantCode ||
          String(app.assignedTenantCode || "").toUpperCase() === userTenantCode);
      const emailHit =
        userEmail &&
        [app.headmasterEmail, app.adminEmail, app.officialEmail, app.repEmail]
          .filter(Boolean)
          .some((e) => String(e).trim().toLowerCase() === userEmail);
      return codeHit || emailHit;
    });
    if (matchedApp?.institutionName && String(matchedApp.institutionName).trim()) {
      return String(matchedApp.institutionName).trim();
    }
  } catch {}

  // 5. Fallback to stored report/tenant name
  if (storedReportName && storedReportName.trim()) {
    return storedReportName.trim();
  }

  const storedTenantName = localStorage.getItem("gbs_tenant_name");
  if (storedTenantName && storedTenantName.trim()) {
    return storedTenantName.trim();
  }

  if (fromUser && String(fromUser).trim()) {
    return String(fromUser).trim();
  }

  return fallback;
}

export function getActiveSchoolLogo(optionsOrUser = null) {
  const { user } = normalizeBrandingArg(optionsOrUser);
  const u = user || getStoredUser();
  const userTenantId = String(u?.tenantId || u?.tenant?.id || localStorage.getItem("gbs_tenant_id") || "").trim();
  const userTenantCode = String(u?.tenantCode || u?.tenant?.code || "").trim().toUpperCase();
  if (userTenantId) {
    const tidLogo = localStorage.getItem(`gbs_custom_school_logo_tid_${userTenantId}`);
    if (tidLogo) return tidLogo;
  }
  if (userTenantCode) {
    const tenantLogo = localStorage.getItem(`gbs_custom_school_logo_${userTenantCode}`);
    if (tenantLogo) return tenantLogo;
  }
  return (
    localStorage.getItem("gbs_custom_school_logo") ||
    u?.schoolLogo ||
    u?.institutionLogo ||
    u?.tenant?.logo ||
    u?.tenant?.logoUrl ||
    null
  );
}

export function saveActiveSchoolBranding({ schoolName, schoolLogo, userOverride = null, silent = false } = {}) {
  const u = userOverride || getStoredUser();
  const userTenantId = String(u?.tenantId || u?.tenant?.id || localStorage.getItem("gbs_tenant_id") || "").trim();
  const userTenantCode = String(u?.tenantCode || u?.tenant?.code || "").trim().toUpperCase();

  if (schoolName && String(schoolName).trim()) {
    const cleanName = String(schoolName).trim();
    localStorage.setItem("gbs_report_school_name", cleanName);
    localStorage.setItem("gbs_tenant_name", cleanName);
    if (userTenantId) {
      localStorage.setItem(`gbs_school_name_tid_${userTenantId}`, cleanName);
      localStorage.setItem(`gbs_school_name_confirmed_tid_${userTenantId}`, "true");
    }
    if (userTenantCode) {
      localStorage.setItem(`gbs_school_name_${userTenantCode}`, cleanName);
      localStorage.setItem(`gbs_school_name_confirmed_${userTenantCode}`, "true");
    }
    localStorage.setItem("gbs_school_name_confirmed", "true");

    if (u) {
      const updatedUser = {
        ...u,
        schoolName: cleanName,
        institutionName: cleanName,
        tenantName: cleanName,
        tenant: {
          ...(u.tenant || {}),
          name: cleanName
        }
      };
      localStorage.setItem("gbs_user", JSON.stringify(updatedUser));
    }

    if (!silent && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("gbs_school_name_updated", { detail: cleanName }));
      window.dispatchEvent(new CustomEvent("gbs_school_branding_updated", { detail: { schoolName: cleanName, schoolLogo } }));
    }
  }

  if (schoolLogo !== undefined) {
    if (schoolLogo) {
      localStorage.setItem("gbs_custom_school_logo", schoolLogo);
      if (userTenantId) {
        localStorage.setItem(`gbs_custom_school_logo_tid_${userTenantId}`, schoolLogo);
      }
      if (userTenantCode) {
        localStorage.setItem(`gbs_custom_school_logo_${userTenantCode}`, schoolLogo);
        localStorage.setItem(`gbs_school_logo_confirmed_${userTenantCode}`, "true");
      }
      localStorage.setItem("gbs_school_logo_confirmed", "true");
    } else {
      localStorage.removeItem("gbs_custom_school_logo");
      if (userTenantId) {
        localStorage.removeItem(`gbs_custom_school_logo_tid_${userTenantId}`);
      }
      if (userTenantCode) {
        localStorage.removeItem(`gbs_custom_school_logo_${userTenantCode}`);
      }
    }
    if (!silent && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("gbs_school_logo_updated", { detail: schoolLogo }));
      window.dispatchEvent(new CustomEvent("gbs_school_branding_updated", { detail: { schoolName, schoolLogo } }));
    }
  }
}

let brandingSyncInFlight = null;

/**
 * Fetches the authoritative tenant school name & crest from the backend and synchronizes
 * local storage + live dashboard events so EVERY role (Student, Teacher, Parent, Accountant,
 * Staff, HR, Secretary, Clinic, Alumni, Headmaster) and EVERY official document uses the exact
 * school name configured by the Headmaster / Chancellor.
 */
export async function syncSchoolBrandingFromServer() {
  if (typeof window === "undefined" || isDeveloperUser()) return null;
  const token = localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token");
  if (!token || token.startsWith("gbs_dev_token_")) return null;
  if (brandingSyncInFlight) return brandingSyncInFlight;

  brandingSyncInFlight = (async () => {
    try {
      const res = await apiClient.get("/reporting/school-branding");
      const branding = res?.data?.data?.branding || res?.data?.data || null;
      const serverName = String(branding?.preferredSchoolName || branding?.schoolName || "").trim();
      const serverLogo = branding?.schoolLogo || undefined;
      if (serverName && !GENERIC_PLACEHOLDER_NAMES.has(serverName.toLowerCase())) {
        saveActiveSchoolBranding({
          schoolName: serverName,
          ...(serverLogo !== undefined ? { schoolLogo: serverLogo } : {})
        });
      } else if (serverLogo) {
        saveActiveSchoolBranding({ schoolLogo: serverLogo });
      }
      return branding;
    } catch {
      return null;
    } finally {
      brandingSyncInFlight = null;
    }
  })();

  return brandingSyncInFlight;
}

export function getSchoolBrandingNotificationState(userOverride = null) {
  const u = userOverride || getStoredUser();
  const userTenantCode = String(u?.tenantCode || u?.tenant?.code || "").trim().toUpperCase();
  const hasLogo = Boolean(
    (userTenantCode && localStorage.getItem(`gbs_custom_school_logo_${userTenantCode}`)) ||
      localStorage.getItem("gbs_custom_school_logo")
  );
  const hasConfirmedName = Boolean(
    (userTenantCode && localStorage.getItem(`gbs_school_name_confirmed_${userTenantCode}`) === "true") ||
      localStorage.getItem("gbs_school_name_confirmed") === "true"
  );
  return {
    hasLogo,
    hasConfirmedName,
    needsSetup: !hasLogo || !hasConfirmedName
  };
}
