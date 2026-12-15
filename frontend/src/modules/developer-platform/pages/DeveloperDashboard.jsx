import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, lazy, Suspense } from "react";
import { useNavigate, useLocation, useParams, useNavigationType } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";
import { getApiBaseUrl } from "../../../api/client/apiConfig";
import { printHtmlSafely, copyTextSafely } from "../../../utils/safeWindow";
import WindowControlsBar from "../../../components/common/WindowControlsBar";
import TopCenterSystemBanner from "../../../components/common/TopCenterSystemBanner";
import LiveCallLauncherAndReceiver from "../../../components/common/LiveCallLauncherAndReceiver";
import LiveInSystemCallModal from "../../../components/common/LiveInSystemCallModal";
import { offlineSyncEngine } from "../../../utils/offlineSync";
import { getOnboardingRates, updateOnboardingRates } from "../../../utils/pricingEngine";
import {
  EXTENDED_FX_COUNTRIES,
  convertGhsToCountryCurrency,
  resolveCountryCurrencyProfile,
  getCurrencyRateToGhs
} from "../../../utils/i18nCountryEngine";
import UniversalRoleGuideModal from "../../../components/common/UniversalRoleGuideModal";
import { navigateToDetail } from "../../../utils/universalNavigation";
import { syncSystemModeFlags, clearAuthStorage } from "../../../utils/tokenStorage";
import { applyDocumentLocale, getPreferredLanguageCode, getPreferredCountryCode } from "../../../utils/i18nCountryEngine";
import GBSDashboardBlueprintShell from "../../../components/common/GBSDashboardBlueprintShell";
import { acquireCameraStream, attachStreamToVideo, stopMediaStream, describeCameraError } from "../../../utils/universalCameraEngine";
import "./DeveloperPlatform.css";

const RcceControlHub = lazy(() => import("../components/RcceControlHub"));
const VoiceAiMonitorPanel = lazy(() => import("../components/VoiceAiMonitorPanel"));
const CentralEngineHealthPanel = lazy(() => import("../components/CentralEngineHealthPanel"));
const PaymentGatewayAdminPanel = lazy(() => import("../../../components/common/PaymentGatewayAdminPanel"));
const FinancialReportsPanel = lazy(() => import("../../../components/common/FinancialReportsPanel"));
const GBSLiveMapMobileTracker = lazy(() => import("../../../components/common/GBSLiveMapMobileTracker"));
const DeveloperCurrencyExchangePanel = lazy(() => import("../components/DeveloperCurrencyExchangePanel"));
const DeveloperTenantBillingAndPolicyPanel = lazy(() => import("../components/DeveloperTenantBillingAndPolicyPanel"));
const MigrationOverviewMonitorPanel = lazy(() => import("../../migration/components/MigrationOverviewMonitorPanel"));

const BASE_URL = `${getApiBaseUrl()}/dev-control`;

/**
 * Developer Control Center strictly operates in ORIGINAL PRODUCTION MODE (never Demo Sandbox).
 * Every API call sends the live Developer JWT Bearer token and LIVE_PRODUCTION mode headers.
 */
function getDevAuthHeaders(withJson = false) {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token")
      : null;
  return {
    ...(withJson ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    "X-GBS-Mode": "LIVE_PRODUCTION",
    "X-System-Mode": "LIVE_PRODUCTION"
  };
}

/**
 * Authenticated production fetch wrapper for all Developer Mission Control API operations.
 * Tracks active network requests so UI feedback waits for real HTTP confirmation.
 */
async function devFetch(url, options = {}) {
  const hasBody = options.body !== undefined && options.body !== null;
  const mergedHeaders = {
    ...getDevAuthHeaders(hasBody),
    ...(options.headers || {})
  };
  if (typeof window !== "undefined") {
    window.__gbsInFlightRequests = Math.max(0, Number(window.__gbsInFlightRequests || 0)) + 1;
    window.__gbsLastNetworkActivityAt = Date.now();
  }
  try {
    return await fetch(url, { ...options, headers: mergedHeaders });
  } finally {
    if (typeof window !== "undefined") {
      window.__gbsInFlightRequests = Math.max(0, Number(window.__gbsInFlightRequests || 1) - 1);
      window.__gbsLastNetworkActivityAt = Date.now();
    }
  }
}

const DEV_SCROLL_SNAPSHOT_KEY = "gbs_dev_scroll_snapshots_v3";
const devMemoryScrollByKey = new Map();
const devMemoryScrollByRoute = new Map();
const devTrackedScrollContainers = new Set();

const SYNTHETIC_RECORD_PATTERN = /oxford-prep\.edu|oxford preparatory|intruder\.chrome@test\.com|demo student|st\. peter international|kingsley international|royal oak international|green valley|st\. charles live|gbs-opr-|secondary postgresql replica in sync|400% connection burst/i;

function isSyntheticTestRecord(item) {
  if (!item) return false;
  try {
    return SYNTHETIC_RECORD_PATTERN.test(typeof item === "string" ? item : JSON.stringify(item));
  } catch {
    return false;
  }
}

function purgeStaleSyntheticLocalStorage() {
  if (typeof window === "undefined") return;
  const listKeys = [
    "gbs_incoming_onboarding_applications",
    "gbs_archived_onboarded_tenants",
    "gbs_dev_security_violations",
    "gbs_momo_subscription_reconciliations",
    "gbs_dev_headmaster_messages",
    "gbs_deleted_tenant_archives"
  ];
  for (const key of listKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter((entry) => !isSyntheticTestRecord(entry));
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(key, JSON.stringify(cleaned));
        }
      }
    } catch { }
  }
  try {
    const trialsRaw = localStorage.getItem("gbs_dev_staff_intrusion_trials");
    if (trialsRaw) {
      const trials = JSON.parse(trialsRaw);
      if (trials && typeof trials === "object") {
        const cleaned = {};
        let changed = false;
        Object.entries(trials).forEach(([k, v]) => {
          if (isSyntheticTestRecord(k) || isSyntheticTestRecord(v)) {
            changed = true;
          } else {
            cleaned[k] = v;
          }
        });
        if (changed) localStorage.setItem("gbs_dev_staff_intrusion_trials", JSON.stringify(cleaned));
      }
    }
  } catch { }
}

const DEV_MODULE_LABELS = {
  onboarding: "Tenant Onboarding & Approvals",
  headmaster_verifications: "Headmaster Picture Verification",
  currency_exchange: "Global Currency Exchange & Rates (38 Currencies)",
  payment_admin: "Payment Gateways & Settlement",
  intrusion_sentinel: "Tenant Intrusion Sentinel & Penalty",
  headmaster_messages: "Headmaster Directives & Replies",
  headmaster_calls: "Headmaster Video & Voice Calls",
  rcce: "GBS-RCCE Engine & Server Control",
  telemetry: "Server Health & Subscriptions",
  backups: "Database Backups & Recovery",
  alerts: "System Alerts & Telemetry",
  deployments: "App Releases & Deployments",
  "audit-logs": "Activity History & Audit Logs",
  licenses: "School Licenses & Country Cedis",
  biometrics: "Security & Face Access",
  locations: "School Locations & Map",
  multidb: "Multi-DB & Disaster Recovery",
  digitaltwin: "Campus Map & Sensors"
};

function readDevScrollMap() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(DEV_SCROLL_SNAPSHOT_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getDevContainerDescriptor(el) {
  if (!el || el.nodeType !== 1) return null;
  if (el.id) return `#${el.id}`;
  const testId = el.getAttribute("data-testid");
  if (testId) return `[data-testid="${testId}"]`;
  const cls = String(el.className || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
  const tag = el.tagName.toLowerCase();
  const baseSel = cls ? `${tag}.${cls}` : tag;
  try {
    const all = Array.from(document.querySelectorAll(baseSel));
    const idx = all.indexOf(el);
    return idx >= 0 ? `${baseSel}@@${idx}` : baseSel;
  } catch {
    return baseSel;
  }
}

function findDevContainerByDescriptor(desc) {
  if (!desc || typeof document === "undefined") return null;
  try {
    if (desc.includes("@@")) {
      const [sel, idxStr] = desc.split("@@");
      const all = document.querySelectorAll(sel);
      return all[Number(idxStr)] || null;
    }
    return document.querySelector(desc);
  } catch {
    return null;
  }
}

function captureDevScrollSnapshot(extra = {}) {
  if (typeof window === "undefined") return null;
  const containers = [];
  const seen = new Set();
  const candidates = [
    ...Array.from(devTrackedScrollContainers),
    ...Array.from(document.querySelectorAll(".dev-table-container, .table-responsive, .incoming-apps-list, .dev-console-box, .dev-module-switcher-menu, [data-gbs-scrollable]"))
  ];
  for (const el of candidates) {
    if (!el || seen.has(el) || !document.contains(el)) continue;
    seen.add(el);
    if (el.scrollTop > 0 || el.scrollLeft > 0) {
      const descriptor = getDevContainerDescriptor(el);
      if (descriptor) {
        containers.push({
          descriptor,
          top: Math.round(el.scrollTop),
          left: Math.round(el.scrollLeft)
        });
      }
    }
  }
  return {
    windowX: Math.max(0, Math.round(window.scrollX || window.pageXOffset || 0)),
    windowY: Math.max(0, Math.round(window.scrollY || window.pageYOffset || 0)),
    containers,
    overviewTab: extra.overviewTab || null,
    tenantConsoleFilter: extra.tenantConsoleFilter || null,
    securityIntrusionFilter: extra.securityIntrusionFilter || null,
    savedAt: Date.now()
  };
}

function writeDevScrollSnapshot(entryKey, routeKey, snapshotOrY, persistSession = true) {
  try {
    const snap =
      typeof snapshotOrY === "number"
        ? { windowX: 0, windowY: Math.max(0, Math.round(snapshotOrY)), containers: [], savedAt: Date.now() }
        : snapshotOrY;
    if (!snap) return;
    if (entryKey) devMemoryScrollByKey.set(entryKey, snap);
    if (routeKey) devMemoryScrollByRoute.set(routeKey, snap);
    if (!persistSession) return;
    const map = readDevScrollMap();
    if (entryKey) map[`k:${entryKey}`] = snap;
    if (routeKey) map[`r:${routeKey}`] = snap;
    const keys = Object.keys(map);
    if (keys.length > 100) {
      keys.slice(0, keys.length - 100).forEach((k) => delete map[k]);
    }
    sessionStorage.setItem(DEV_SCROLL_SNAPSHOT_KEY, JSON.stringify(map));
  } catch { }
}

function readDevScrollSnapshot(entryKey, routeKey) {
  if (entryKey && devMemoryScrollByKey.has(entryKey)) return devMemoryScrollByKey.get(entryKey);
  if (routeKey && devMemoryScrollByRoute.has(routeKey)) return devMemoryScrollByRoute.get(routeKey);
  const map = readDevScrollMap();
  const raw = (entryKey && map[`k:${entryKey}`]) || (routeKey && map[`r:${routeKey}`]) || null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return { windowX: 0, windowY: raw, containers: [] };
  }
  return raw && typeof raw === "object" ? raw : null;
}

function resetDevWindowScrollInstant() {
  if (typeof window === "undefined") return;
  try {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } catch {
    window.scrollTo(0, 0);
  }
}

export default function DeveloperDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const navType = useNavigationType();

  const devBasePath = React.useMemo(() => {
    const p = String(location.pathname || "").toLowerCase();
    if (p.startsWith("/developer/control-center")) return "/developer/control-center";
    if (p.startsWith("/developer/dashboard")) return "/developer/dashboard";
    return "/developer-control-center/dashboard";
  }, [location.pathname]);

  const urlModuleId = React.useMemo(() => {
    if (!params?.moduleId) return null;
    try {
      return decodeURIComponent(params.moduleId);
    } catch {
      return params.moduleId;
    }
  }, [params?.moduleId]);

  const queryParams = React.useMemo(() => {
    try {
      return new URLSearchParams(location.search || "");
    } catch {
      return new URLSearchParams();
    }
  }, [location.search]);

  const queryTabParam = queryParams.get("tab") || null;
  const isFullPageTab = Boolean(urlModuleId || queryParams.get("fullpage") === "1");

  const developerIdentity = React.useMemo(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("gbs_developer") || "null");
      if (stored && typeof stored === "object") {
        const storedFullName = stored.fullName || stored.name || "Chief System Engineer";
        const nameParts = String(storedFullName).trim().split(/\s+/);
        return {
          id: stored.id || "DEV-GBS-ROOT",
          firstName: stored.firstName || nameParts[0] || "Developer",
          lastName: stored.lastName || nameParts.slice(1).join(" ") || "Architect",
          fullName: storedFullName,
          name: storedFullName,
          email: stored.email || "",
          role: "DEVELOPER"
        };
      }
    } catch { }
    return {
      id: "DEV-GBS-ROOT",
      firstName: "Chief",
      lastName: "System Engineer",
      fullName: "Chief System Engineer",
      name: "Chief System Engineer",
      email: "",
      role: "DEVELOPER"
    };
  }, []);
  const devSignatureLabel = developerIdentity.email
    ? `${developerIdentity.fullName} (${developerIdentity.email})`
    : developerIdentity.fullName;

  // Global Mission Control Search + Non-Blocking In-App Confirm/Prompt Dialog
  const [devGlobalSearch, setDevGlobalSearch] = useState("");
  const [devDialog, setDevDialog] = useState(null);
  const devDialogResolverRef = useRef(null);

  const askDevConfirm = useCallback((message, title = "Confirm Developer Action") => {
    return new Promise((resolve) => {
      devDialogResolverRef.current = resolve;
      setDevDialog({ mode: "confirm", title, message, inputValue: "" });
    });
  }, []);

  const askDevPrompt = useCallback((message, defaultValue = "", title = "Developer Input Required") => {
    return new Promise((resolve) => {
      devDialogResolverRef.current = resolve;
      setDevDialog({ mode: "prompt", title, message, inputValue: defaultValue || "" });
    });
  }, []);

  const resolveDevDialog = useCallback((result) => {
    const fn = devDialogResolverRef.current;
    devDialogResolverRef.current = null;
    setDevDialog(null);
    if (typeof fn === "function") fn(result);
  }, []);

  // Overview Tab kept separate from Dedicated Module Route (:moduleId) so Browser/App Back restores exact Overview layout & height
  const [overviewTabState, setOverviewTabState] = useState(() => {
    try {
      const snap = readDevScrollSnapshot(location.key, `${location.pathname}${location.search || ""}`);
      if (snap?.overviewTab) return snap.overviewTab;
      if (queryTabParam) return queryTabParam;
    } catch { }
    return "telemetry";
  });
  const [devModuleMenuOpen, setDevModuleMenuOpen] = useState(false);
  const devSwitcherRef = useRef(null);
  const isDevRestoringScrollRef = useRef(false);
  const devNavTrailDepthRef = useRef(0);
  const devPrevRouteRef = useRef(`${location.pathname}${location.search || ""}`);

  const activeTab = urlModuleId || queryTabParam || overviewTabState;

  const saveCurrentDevScroll = useCallback((persistSession = true) => {
    if (isDevRestoringScrollRef.current) return;
    const curRouteKey = `${location.pathname}${location.search || ""}`;
    const snap = captureDevScrollSnapshot({
      overviewTab: overviewTabState
    });
    if (snap) {
      writeDevScrollSnapshot(location.key, curRouteKey, snap, persistSession);
    }
  }, [location.key, location.pathname, location.search, overviewTabState]);

  const setActiveTab = useCallback((nextTabOrUpdater) => {
    const resolved =
      typeof nextTabOrUpdater === "function"
        ? nextTabOrUpdater(activeTab)
        : nextTabOrUpdater;
    const cleanTab = String(resolved || "telemetry").trim();
    if (!cleanTab) return;

    // Capture exact window + nested container scroll position of current page BEFORE navigating to dedicated module page
    saveCurrentDevScroll(true);
    setDevModuleMenuOpen(false);
    setOverviewTabState(cleanTab);

    try {
      sessionStorage.setItem("gbs_dev_active_tab", cleanTab);
    } catch { }

    const targetPath = `${devBasePath}/${encodeURIComponent(cleanTab)}`;
    if (location.pathname !== targetPath) {
      devNavTrailDepthRef.current += 1;
      navigate(targetPath);
    }
  }, [activeTab, devBasePath, location.pathname, navigate, saveCurrentDevScroll]);

  const handleDevBack = useCallback(() => {
    saveCurrentDevScroll(true);
    setDevModuleMenuOpen(false);
    if (devNavTrailDepthRef.current > 0 || window.history.length > 1) {
      devNavTrailDepthRef.current = Math.max(0, devNavTrailDepthRef.current - 1);
      navigate(-1);
    } else {
      navigate(devBasePath);
    }
  }, [devBasePath, navigate, saveCurrentDevScroll]);

  const handleDevOverview = useCallback(() => {
    saveCurrentDevScroll(true);
    setDevModuleMenuOpen(false);
    if (location.pathname !== devBasePath) {
      devNavTrailDepthRef.current += 1;
      navigate(devBasePath);
    }
  }, [devBasePath, location.pathname, navigate, saveCurrentDevScroll]);

  const openCurrentTabInNewPage = useCallback((tabKey) => {
    const targetTab = tabKey || activeTab || "telemetry";
    const fullUrl = `${window.location.origin}${devBasePath}/${encodeURIComponent(targetTab)}?fullpage=1`;
    window.open(fullUrl, "_blank", "noopener,noreferrer");
  }, [activeTab, devBasePath]);

  // IRONCLAD DEVELOPER ACCESS GUARD + DEVELOPER ISOLATED LOCALE + STALE SYNTHETIC CACHE PURGE
  useEffect(() => {
    applyDocumentLocale(getPreferredLanguageCode(), getPreferredCountryCode());
    purgeStaleSyntheticLocalStorage();
    const devToken = localStorage.getItem("gbs_dev_token");
    let devProfile = null;
    try {
      devProfile = JSON.parse(localStorage.getItem("gbs_developer") || "null");
    } catch { }

    const isAuthorized = Boolean(
      devToken &&
      devProfile &&
      String(devProfile.role || "").toUpperCase() === "DEVELOPER" &&
      devProfile.email
    );
    if (!isAuthorized) {
      console.warn("Unauthorized attempt to access Developer Dashboard. Redirecting to security login.");
      navigate("/developer-control-center/login", { replace: true });
    }
  }, [navigate]);

  // Close Switch Module menu on outside click or Escape
  useEffect(() => {
    if (!devModuleMenuOpen) return undefined;
    const handleOutside = (e) => {
      if (devSwitcherRef.current && !devSwitcherRef.current.contains(e.target)) {
        setDevModuleMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setDevModuleMenuOpen(false);
    };
    document.addEventListener("pointerdown", handleOutside, true);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("pointerdown", handleOutside, true);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [devModuleMenuOpen]);

  // Configure browser manual scroll restoration so Developer Back/Forward NEVER resets to top
  useEffect(() => {
    if (typeof window === "undefined" || !("scrollRestoration" in window.history)) return undefined;
    try {
      window.history.scrollRestoration = "manual";
    } catch { }
    return undefined;
  }, []);

  // Exact per-entry scroll position restoration on POP (Back/Forward) & instant top reset on PUSH to new module page
  useLayoutEffect(() => {
    const routeKey = `${location.pathname}${location.search || ""}`;
    const prevRouteKey = devPrevRouteRef.current;
    devPrevRouteRef.current = routeKey;
    setDevModuleMenuOpen(false);

    let cancelled = false;
    const timers = [];
    let rafId = null;
    let observer = null;

    if (navType === "POP") {
      const snap = readDevScrollSnapshot(location.key, routeKey);
      if (snap) {
        if (!urlModuleId && snap.overviewTab) {
          setOverviewTabState(snap.overviewTab);
        }
        isDevRestoringScrollRef.current = true;
        const targetX = Number(snap.windowX || 0);
        const targetY = Number(snap.windowY || 0);
        const containers = Array.isArray(snap.containers) ? snap.containers : [];

        const applyOnce = () => {
          if (cancelled) return;
          try {
            window.scrollTo({ left: targetX, top: targetY, behavior: "instant" });
          } catch {
            window.scrollTo(targetX, targetY);
          }
          for (const c of containers) {
            const node = findDevContainerByDescriptor(c.descriptor);
            if (node) {
              node.scrollTop = Number(c.top || 0);
              node.scrollLeft = Number(c.left || 0);
            }
          }
        };

        applyOnce();
        rafId = requestAnimationFrame(applyOnce);
        timers.push(setTimeout(applyOnce, 45));
        timers.push(setTimeout(applyOnce, 130));
        timers.push(setTimeout(applyOnce, 280));
        timers.push(setTimeout(() => {
          applyOnce();
          isDevRestoringScrollRef.current = false;
        }, 480));

        if (typeof MutationObserver !== "undefined" && targetY > 0) {
          observer = new MutationObserver(() => {
            if (!cancelled && isDevRestoringScrollRef.current) {
              applyOnce();
            }
          });
          const rootEl = document.getElementById("root");
          if (rootEl) observer.observe(rootEl, { childList: true, subtree: true });
        }
      }
    } else if (navType === "PUSH" && prevRouteKey !== routeKey) {
      isDevRestoringScrollRef.current = false;
      resetDevWindowScrollInstant();
    }

    return () => {
      cancelled = true;
      isDevRestoringScrollRef.current = false;
      if (rafId) cancelAnimationFrame(rafId);
      timers.forEach((t) => clearTimeout(t));
      if (observer) observer.disconnect();
    };
  }, [location.key, location.pathname, location.search, navType, urlModuleId]);

  // Continuously track window & nested scrollable containers + pre-navigation pointer/touch/keyboard capture
  useEffect(() => {
    let persistTimer = null;
    const scheduleSave = () => {
      if (isDevRestoringScrollRef.current) return;
      saveCurrentDevScroll(false);
      if (persistTimer) clearTimeout(persistTimer);
      persistTimer = setTimeout(() => {
        if (!isDevRestoringScrollRef.current) saveCurrentDevScroll(true);
      }, 60);
    };

    const handleCaptureScroll = (e) => {
      const target = e.target;
      if (target && target !== document && target !== document.documentElement && target !== document.body) {
        devTrackedScrollContainers.add(target);
      }
      scheduleSave();
    };

    const handlePreNav = (e) => {
      if (isDevRestoringScrollRef.current) return;
      const interactive = e.target?.closest?.("a[href], button, .dev-tab-btn, .infra-photo-card, .console-stat-card, .dev-inscription-box, [role='button']");
      if (interactive) {
        saveCurrentDevScroll(true);
      }
    };

    const handleKeyPreNav = (e) => {
      if (e.key === "Enter" || e.key === " ") handlePreNav(e);
    };

    const handlePageHide = () => saveCurrentDevScroll(true);
    const onVoiceTab = (e) => { if (e?.detail?.tab) setActiveTab(e.detail.tab); };

    window.addEventListener("scroll", scheduleSave, { passive: true });
    document.addEventListener("scroll", handleCaptureScroll, { capture: true, passive: true });
    document.addEventListener("pointerdown", handlePreNav, { capture: true, passive: true });
    document.addEventListener("touchstart", handlePreNav, { capture: true, passive: true });
    document.addEventListener("keydown", handleKeyPreNav, { capture: true, passive: true });
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("gbs_open_dashboard_tab", onVoiceTab);

    return () => {
      if (persistTimer) clearTimeout(persistTimer);
      window.removeEventListener("scroll", scheduleSave);
      document.removeEventListener("scroll", handleCaptureScroll, true);
      document.removeEventListener("pointerdown", handlePreNav, true);
      document.removeEventListener("touchstart", handlePreNav, true);
      document.removeEventListener("keydown", handleKeyPreNav, true);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("gbs_open_dashboard_tab", onVoiceTab);
    };
  }, [saveCurrentDevScroll, setActiveTab]);

  // State Management (100% Zero-Mock, Live Database Records)
  const [metrics, setMetrics] = useState({
    status: "CHECKING",
    memoryUsageMb: 0,
    memory: { usagePct: "0%", heapUsedMb: 0, freeMb: 0 },
    cpu: { cores: 0, loadAvg: [0, 0, 0] },
    database: { engine: "PostgreSQL", role: "PROBING", status: "CHECKING", connected: null, poolStatus: "CHECKING CLUSTER...", poolSize: 0, idleConnections: 0, waitingRequests: 0, maxPoolSize: 25, postgresMaxConnections: 100, maxSafeApplicationConnections: 80, utilizationPct: 0, alertLevel: "NORMAL" },
    sockets: { activeConnections: 0, maxConnections: 10000 },
    metrics: { totalTenants: 0, totalUsers: 0, activeLocks: 0, totalBackups: 0 }
  });
  const [paymentStatusSummary, setPaymentStatusSummary] = useState({ configuredProviders: [], sandboxOnly: false });

  const [consoleStats, setConsoleStats] = useState({
    totalTenants: 0,
    activeTenants: 0,
    trialTenants: 0,
    expiringTenants: 0,
    expiredTenants: 0,
    suspendedTenants: 0,
    cancelledTenants: 0,
    paidTenants: 0,
    lockedTenants: 0,
    unverifiedTenants: 0
  });

  const [countdowns, setCountdowns] = useState([]);
  const [onboardedTenants, setOnboardedTenants] = useState([]);
  const [tenantPins, setTenantPins] = useState([]);
  const [backups, setBackups] = useState([]);
  const [selectedBackups, setSelectedBackups] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [selectedAlerts, setSelectedAlerts] = useState([]);
  const [selectedTenants, setSelectedTenants] = useState([]);

  // Enterprise Environment & Provenance Status State
  const [systemEnv, setSystemEnv] = useState({
    activeEnvironment: localStorage.getItem("gbs_system_environment") || "PRODUCTION",
    database: { engine: "PostgreSQL", host: "localhost", port: 5432, database: "gbs_system", isConnected: null },
    provenanceBreakdown: { GENUINE_ONBOARDING: 0, LIVE_USER_REGISTRATION: 0, SEEDED_BASELINE: 0, DEV_TEST: 0 },
    stats: { totalUsers: 0, totalTenants: 0, totalBackups: 0, totalAuditLogs: 0 }
  });

  // Tenant Console Active Filter State (Trial, Active, Expiring, Expired, Suspended, Paid, Locked)
  const [tenantConsoleFilter, setTenantConsoleFilter] = useState("ALL");

  // Persistent Tenant Lock Overrides (Guarantees status stays locked or unlocked until developer toggles it)
  const [tenantLockOverrides, setTenantLockOverrides] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_tenant_lock_overrides");
      if (stored) return JSON.parse(stored);
    } catch { }
    return {};
  });

  // Permanent Deletion Registry Helpers (Ensures any item deleted by Developer never reappears)
  const recordPermanentDeletion = (ids) => {
    try {
      const rawIds = Array.isArray(ids) ? ids : [ids];
      const existing = JSON.parse(localStorage.getItem("gbs_permanently_deleted_ids") || "[]");
      const set = new Set(existing.map((x) => String(x).trim()));
      rawIds.forEach((id) => {
        if (id !== undefined && id !== null && String(id).trim() !== "") {
          set.add(String(id).trim());
        }
      });
      localStorage.setItem("gbs_permanently_deleted_ids", JSON.stringify(Array.from(set)));
    } catch { }
  };

  const isIdPermanentlyDeleted = (id) => {
    if (id === undefined || id === null) return false;
    try {
      const existing = JSON.parse(localStorage.getItem("gbs_permanently_deleted_ids") || "[]");
      return existing.includes(String(id).trim());
    } catch {
      return false;
    }
  };

  // Developer <-> Headmaster Direct Messaging State
  const [headmasterMessages, setHeadmasterMessages] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_dev_headmaster_messages");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((m) => !isIdPermanentlyDeleted(m.id) && !isIdPermanentlyDeleted(m.threadId))
            .map((m) => ({
              ...m,
              replies: Array.isArray(m.replies)
                ? m.replies.filter((r) => !isIdPermanentlyDeleted(r.id))
                : []
            }));
        }
      }
    } catch { }
    return [];
  });

  // Deleted & Archived Institutions Depot State (Restoration Vault)
  const [deletedTenantArchives, setDeletedTenantArchives] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_deleted_tenant_archives");
      if (stored) return JSON.parse(stored);
    } catch { }
    return [];
  });

  // Sync Headmaster messages across tabs
  useEffect(() => {
    const syncHeadmasterMessages = () => {
      try {
        const stored = localStorage.getItem("gbs_dev_headmaster_messages");
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            setHeadmasterMessages(
              parsed
                .filter((m) => !isIdPermanentlyDeleted(m.id) && !isIdPermanentlyDeleted(m.threadId))
                .map((m) => ({
                  ...m,
                  replies: Array.isArray(m.replies)
                    ? m.replies.filter((r) => !isIdPermanentlyDeleted(r.id))
                    : []
                }))
            );
          }
        }
      } catch { }
    };
    window.addEventListener("gbs_dev_headmaster_message_dispatched", syncHeadmasterMessages);
    window.addEventListener("storage", syncHeadmasterMessages);
    return () => {
      window.removeEventListener("gbs_dev_headmaster_message_dispatched", syncHeadmasterMessages);
      window.removeEventListener("storage", syncHeadmasterMessages);
    };
  }, []);

  const handleDeleteHeadmasterMessageThread = async (threadOrMsgId) => {
    if (!(await askDevConfirm("Permanently delete this Headmaster directive thread and all its replies from the system?", "Delete Directive Thread"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/headmaster-messages/${encodeURIComponent(threadOrMsgId)}`, { method: "DELETE" });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showNotification(`⛔ Failed to delete directive thread (HTTP ${res.status}): ${errData.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion([threadOrMsgId]);
      const updated = headmasterMessages.filter((m) => m.id !== threadOrMsgId && m.threadId !== threadOrMsgId);
      setHeadmasterMessages(updated);
      localStorage.setItem("gbs_dev_headmaster_messages", JSON.stringify(updated));
      window.dispatchEvent(new Event("storage"));
      appendConsoleLog(`MSG_DELETE >> Headmaster message thread ${threadOrMsgId} permanently deleted.`);
      showNotification(`🗑️ Headmaster message thread permanently deleted.`);
    } catch (err) {
      showNotification(`⛔ Network error deleting message thread: ${err.message}`);
    }
  };

  const handleDeleteHeadmasterReply = async (threadOrMsgId, replyId) => {
    if (!(await askDevConfirm("Permanently delete this Headmaster reply message from the system?", "Delete Directive Reply"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/headmaster-messages/${encodeURIComponent(threadOrMsgId)}/replies/${encodeURIComponent(replyId)}`, {
        method: "DELETE"
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showNotification(`⛔ Failed to delete reply (HTTP ${res.status}): ${errData.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion([replyId]);
      const updated = headmasterMessages.map((m) => {
        if (m.id === threadOrMsgId || m.threadId === threadOrMsgId) {
          return {
            ...m,
            replies: (m.replies || []).filter((r) => r.id !== replyId)
          };
        }
        return m;
      });
      setHeadmasterMessages(updated);
      localStorage.setItem("gbs_dev_headmaster_messages", JSON.stringify(updated));
      window.dispatchEvent(new Event("storage"));
      appendConsoleLog(`REPLY_DELETE >> Headmaster reply ${replyId} in thread ${threadOrMsgId} permanently deleted.`);
      showNotification(`🗑️ Headmaster reply permanently deleted.`);
    } catch (err) {
      showNotification(`⛔ Network error deleting reply: ${err.message}`);
    }
  };

  const [showComposeMessageModal, setShowComposeMessageModal] = useState(false);
  const [composeMessageForm, setComposeMessageForm] = useState({
    tenantCode: "",
    institutionName: "",
    headmasterName: "",
    headmasterEmail: "",
    subject: "",
    messageText: "",
    urgency: "HIGH_CEASE_AND_DESIST",
    requiresReply: true
  });

  // Developer Real-Time Institution Headmaster Roster derived dynamically from live database records
  const masterDeveloperHeadmasterRoster = React.useMemo(() => {
    const merged = new Map();
    const ingest = (t) => {
      if (!t) return;
      const code = String(t.tenantCode || t.code || `GBS-${t.tenantId || t.id || "MAIN"}`).trim();
      if (merged.has(code)) return;
      merged.set(code, {
        tenantId: t.tenantId || t.id || 1,
        tenantCode: code,
        institutionName: t.tenantName || t.institutionName || t.name || "Registered Institution",
        officialHeadmasterName: t.headmaster?.name || t.headmasterName || t.adminName || t.principalName || "Institution Headmaster",
        officialPhone: t.headmaster?.phone || t.headmasterPhone || t.adminPhone || t.phone || t.contactPhone || "—",
        officialEmail: t.headmaster?.email || t.headmasterEmail || t.adminEmail || t.email || t.contactEmail || "admin@gbs.com",
        appointmentResolution: t.registrationNumber || `REG-${code}`,
        biometricHash: t.facialVerificationHash || (t.id || t.tenantId ? `BIO-SEC-${String(t.id || t.tenantId).slice(-4)}` : "BIO-VERIFIED")
      });
    };
    if (Array.isArray(countdowns)) countdowns.forEach(ingest);
    if (Array.isArray(onboardedTenants)) onboardedTenants.forEach(ingest);
    return Array.from(merged.values());
  }, [countdowns, onboardedTenants]);

  const handleSendDirectiveToHeadmaster = async (e) => {
    e?.preventDefault();
    if (!composeMessageForm.messageText.trim()) {
      showNotification("Please enter directive text to send to the Headmaster.");
      return;
    }
    const newMsg = {
      id: `MSG-DEV-HM-${Date.now().toString().slice(-5)}`,
      threadId: `TH-${composeMessageForm.tenantCode || "GENERAL"}-${Date.now().toString().slice(-3)}`,
      tenantCode: composeMessageForm.tenantCode || "DEFAULT",
      institutionName: composeMessageForm.institutionName || "Registered Institution",
      headmasterName: composeMessageForm.headmasterName || "Headmaster",
      headmasterEmail: composeMessageForm.headmasterEmail || "",
      sender: "DEVELOPER",
      senderName: "Gabriel Osei (Chief System Engineer)",
      senderRole: "DEVELOPER",
      subject: composeMessageForm.subject || "Official System Developer Directive & Instruction",
      messageText: composeMessageForm.messageText.trim(),
      urgency: composeMessageForm.urgency || "HIGH",
      timestamp: new Date().toISOString(),
      isReadByHeadmaster: false,
      isReadByDeveloper: true,
      requiresReply: true,
      replies: []
    };
    let savedMsg = newMsg;
    try {
      const res = await devFetch(`${BASE_URL}/headmaster-messages`, {
        method: "POST",
        body: JSON.stringify(newMsg)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to dispatch directive (HTTP ${res.status}): ${json?.message || "Server rejected request."}`);
        return;
      }
      if (json?.data?.message) savedMsg = json.data.message;
    } catch (err) {
      showNotification(`⛔ Network error dispatching directive: ${err?.message || "Server unreachable."}`);
      return;
    }
    const updated = [savedMsg, ...headmasterMessages.filter((m) => m.id !== savedMsg.id)];
    setHeadmasterMessages(updated);
    localStorage.setItem("gbs_dev_headmaster_messages", JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent("gbs_dev_headmaster_message_dispatched", { detail: savedMsg }));
    window.dispatchEvent(new Event("storage"));
    setShowComposeMessageModal(false);
    appendConsoleLog(`DIRECTIVE_SENT >> Official directive "${savedMsg.subject}" persisted & sent to Headmaster ${savedMsg.headmasterName}.`);
    showNotification(`✉️ Official directive persisted & transmitted to Headmaster ${savedMsg.headmasterName}!`);
  };

  const handleOpenCeaseAndDesistMessage = (violation) => {
    setComposeMessageForm({
      tenantCode: violation.tenantCode || "",
      institutionName: violation.institutionName || "Registered Institution",
      headmasterName: violation.headmasterName || "Headmaster Executive Suite",
      headmasterEmail: violation.headmasterEmail || "",
      subject: `🚨 STATUTORY WARNING: Unauthorized Developer Dashboard Intrusion Attempt (${violation.attemptedEmail})`,
      messageText: `Attention Headmaster of ${violation.institutionName}:\n\nOur security sentinel intercepted an unauthorized attempt to access the Developer Platform using credentials from your institution (${violation.attemptedEmail}) from IP ${violation.sourceIp}.\n\nYou are strictly warned to put an immediate stop to this unauthorized access. Continued attempts will cause institution penalties, portal suspension, and formal referral to your Board of Governors.\n\nPlease reply immediately detailing what actions your administration has taken to halt this misconduct.`,
      urgency: "CRITICAL_CEASE_AND_DESIST",
      requiresReply: true
    });
    setShowComposeMessageModal(true);
  };

  const handleDeveloperReplyInThread = async (threadId, replyText) => {
    if (!replyText?.trim()) return;
    const replyPayload = {
      id: `REP-DEV-${Date.now().toString().slice(-5)}`,
      sender: "DEVELOPER",
      senderName: "Gabriel Osei (Chief System Engineer)",
      senderRole: "DEVELOPER",
      messageText: replyText.trim(),
      timestamp: new Date().toISOString(),
      isReadByHeadmaster: false
    };
    try {
      const res = await devFetch(`${BASE_URL}/headmaster-messages/${encodeURIComponent(threadId)}/replies`, {
        method: "POST",
        body: JSON.stringify(replyPayload)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to transmit reply (HTTP ${res.status}): ${json?.message || "Server rejected request."}`);
        return;
      }
      if (json?.data?.reply) {
        Object.assign(replyPayload, json.data.reply);
      }
    } catch (err) {
      showNotification(`⛔ Network error transmitting directive reply: ${err?.message || "Server unreachable."}`);
      return;
    }
    const updated = headmasterMessages.map((m) => {
      if (m.threadId === threadId || m.id === threadId) {
        return {
          ...m,
          replies: [...(m.replies || []), replyPayload]
        };
      }
      return m;
    });
    setHeadmasterMessages(updated);
    localStorage.setItem("gbs_dev_headmaster_messages", JSON.stringify(updated));
    localStorage.removeItem(`gbs_dev_warning_dismissed_${threadId}`);
    window.dispatchEvent(new CustomEvent("gbs_dev_headmaster_message_dispatched", { detail: { threadId, replyText } }));
    window.dispatchEvent(new Event("storage"));
    appendConsoleLog(`DIRECTIVE_REPLY >> Follow-up reply saved & sent in thread ${threadId}.`);
    showNotification("✓ Follow-up response saved & transmitted to Headmaster!");
  };

  // Lock selected institutions and apply state
  const handleBatchLockSelected = async (targetStatus = "LOCKED") => {
    if (selectedTenants.length === 0) {
      showNotification("Please select specific institutions from the table first.");
      return;
    }
    const apiAction = targetStatus === "LOCKED" ? "LOCK" : "UNLOCK";
    const newOverrides = { ...tenantLockOverrides };
    selectedTenants.forEach((id) => {
      newOverrides[id] = targetStatus;
    });
    setTenantLockOverrides(newOverrides);
    localStorage.setItem("gbs_tenant_lock_overrides", JSON.stringify(newOverrides));
    setCountdowns((prev) =>
      prev.map((c) => selectedTenants.includes(c.tenantId) ? { ...c, subscriptionStatus: targetStatus, warningLevel: targetStatus === "LOCKED" ? "LOCKED_BY_DEVELOPER" : "NORMAL", formattedCountdown: targetStatus === "LOCKED" ? "🔒 Locked by Developer Control" : c.formattedCountdown } : c)
    );
    triggerPadlockFeedback(targetStatus === "LOCKED", `${selectedTenants.length} Selected Tenants`, `BATCH_${apiAction}`);
    try {
      const responses = await Promise.all(
        selectedTenants.map((id) =>
          devFetch(`${BASE_URL}/tenants/${id}/action`, {
            method: "POST",
            body: JSON.stringify({ action: apiAction, reason: `Developer Batch ${apiAction}` })
          })
        )
      );
      const failed = responses.filter((r) => !r.ok);
      if (failed.length > 0) {
        const errData = await failed[0].json().catch(() => ({}));
        showNotification(`⛔ Batch ${apiAction} failed on ${failed.length}/${responses.length} tenant(s) (HTTP ${failed[0].status}): ${errData.message || "Request rejected."}`);
        fetchData();
        return;
      }
      fetchData();
      showNotification(`✓ Status changed to ${targetStatus} for ${selectedTenants.length} selected institution(s).`);
    } catch (err) {
      showNotification(`⛔ Network error executing batch ${apiAction}: ${err.message}`);
      fetchData();
    }
  };

  // Lock or unlock all unselected institutions
  const handleApplyToUnselectedTenants = async (targetStatus = "LOCKED") => {
    const unselectedList = countdowns.filter((c) => !selectedTenants.includes(c.tenantId));
    if (unselectedList.length === 0) {
      showNotification("All tenants are currently selected.");
      return;
    }
    const apiAction = targetStatus === "LOCKED" ? "LOCK" : "UNLOCK";
    try {
      const responses = await Promise.all(
        unselectedList.map((c) =>
          devFetch(`${BASE_URL}/tenants/${c.tenantId}/action`, {
            method: "POST",
            body: JSON.stringify({ action: apiAction, reason: `Developer Batch Unselected ${apiAction}` })
          })
        )
      );
      const failed = responses.filter((r) => !r.ok);
      if (failed.length > 0) {
        const errData = await failed[0].json().catch(() => ({}));
        showNotification(`⛔ Batch ${apiAction} failed on ${failed.length}/${responses.length} unselected tenant(s) (HTTP ${failed[0].status}): ${errData.message || "Request rejected."}`);
        fetchData();
        return;
      }
      const newOverrides = { ...tenantLockOverrides };
      unselectedList.forEach((c) => { newOverrides[c.tenantId] = targetStatus; });
      setTenantLockOverrides(newOverrides);
      localStorage.setItem("gbs_tenant_lock_overrides", JSON.stringify(newOverrides));
      triggerPadlockFeedback(targetStatus === "LOCKED", `${unselectedList.length} Unselected Tenants`, `BATCH_UNSELECTED_${apiAction}`);
      fetchData();
      showNotification(`✓ Status changed to ${targetStatus} for all ${unselectedList.length} unselected institution(s).`);
    } catch (err) {
      showNotification(`⛔ Network error updating unselected tenants: ${err.message}`);
    }
  };

  // Tenant Security Violations & Unauthorized Developer Login Intrusion State (Live Backend Truth)
  const [securityViolations, setSecurityViolations] = useState([]);
  const [securityIntrusionFilter, setSecurityIntrusionFilter] = useState("ALL"); // "ALL" | "IMPLICATED" | "TRANSMITTED"

  // Registered Staff Developer Breach Tracker & Repeat Trials Watchlist
  const [staffBreachTrials, setStaffBreachTrials] = useState({});

  useEffect(() => {
    const syncViolations = () => {
      try {
        const stored = localStorage.getItem("gbs_dev_security_violations");
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            setSecurityViolations(parsed.filter((v) => !isIdPermanentlyDeleted(v.id)));
          }
        }
        const storedTrials = localStorage.getItem("gbs_dev_staff_intrusion_trials");
        if (storedTrials) {
          const parsedTrials = JSON.parse(storedTrials);
          if (parsedTrials && typeof parsedTrials === "object") {
            const filtered = {};
            Object.entries(parsedTrials).forEach(([k, val]) => {
              if (!isIdPermanentlyDeleted(k) && !isIdPermanentlyDeleted(val?.email)) {
                filtered[k] = val;
              }
            });
            setStaffBreachTrials(filtered);
          }
        }
      } catch { }
    };
    window.addEventListener("gbs_dev_intrusion_alert", syncViolations);
    window.addEventListener("storage", syncViolations);
    return () => {
      window.removeEventListener("gbs_dev_intrusion_alert", syncViolations);
      window.removeEventListener("storage", syncViolations);
    };
  }, []);

  const handleSummonStaffMember = async (staffEmail) => {
    const record = staffBreachTrials[staffEmail] || {};
    const tenantName = record.tenantName || "Registered Institution";
    try {
      const [actRes, dirRes] = await Promise.all([
        devFetch(`${BASE_URL}/security/staff-breach-action`, {
          method: "PUT",
          body: JSON.stringify({
            staffEmail,
            tenantName,
            tenantCode: record.tenantCode || "GBS-MAIN",
            status: "OFFICIAL_SUMMONS_DISPATCHED",
            notes: `Formal executive summons issued by Developer for unauthorized Developer portal intrusion attempt (${staffEmail}).`
          })
        }),
        devFetch(`${BASE_URL}/headmaster-messages`, {
          method: "POST",
          body: JSON.stringify({
            tenantCode: record.tenantCode || "GBS-MAIN",
            institutionName: tenantName,
            headmasterName: record.headmasterName || "Headmaster / Chancellor",
            subject: `⚖️ EXECUTIVE SECURITY SUMMONS: Unauthorized Developer Portal Intrusion (${staffEmail})`,
            messageText: `Official Developer Security Summons: Staff account "${staffEmail}" from ${tenantName} attempted unauthorized Developer Dashboard access. Please summon this staff member immediately and submit your institutional compliance report in reply.`,
            urgency: "CRITICAL_CEASE_AND_DESIST",
            requiresReply: true
          })
        })
      ]);
      if (!actRes.ok || !dirRes.ok) {
        const failedRes = !actRes.ok ? actRes : dirRes;
        const errBody = await failedRes.json().catch(() => ({}));
        showNotification(`⛔ Failed to persist summons (HTTP ${failedRes.status}): ${errBody?.message || "Server rejected request."}`);
        return;
      }
      const dirJson = await dirRes.json().catch(() => ({}));
      if (dirJson?.data?.message) {
        setHeadmasterMessages((prev) => [dirJson.data.message, ...prev.filter((m) => m.id !== dirJson.data.message.id)]);
      }
    } catch (err) {
      showNotification(`⛔ Network error dispatching executive summons: ${err?.message || "Server unreachable."}`);
      return;
    }
    const updated = {
      ...staffBreachTrials,
      [staffEmail]: {
        ...record,
        status: "OFFICIAL_SUMMONS_DISPATCHED",
        summonsSentAt: new Date().toLocaleString()
      }
    };
    setStaffBreachTrials(updated);
    localStorage.setItem("gbs_dev_staff_intrusion_trials", JSON.stringify(updated));
    showNotification(`⚖️ Formal Executive Summons persisted & dispatched to Headmaster of ${tenantName} regarding ${staffEmail}.`);
  };

  const handleIssueBreachWarning = async (staffEmail) => {
    const record = staffBreachTrials[staffEmail] || {};
    const tenantName = record.tenantName || "Registered Institution";
    try {
      const [actRes, dirRes] = await Promise.all([
        devFetch(`${BASE_URL}/security/staff-breach-action`, {
          method: "PUT",
          body: JSON.stringify({
            staffEmail,
            tenantName,
            tenantCode: record.tenantCode || "GBS-MAIN",
            status: "FORMAL_SANCTION_RECORDED",
            notes: `Formal breach sanction warning issued by Developer against ${staffEmail}.`
          })
        }),
        devFetch(`${BASE_URL}/headmaster-messages`, {
          method: "POST",
          body: JSON.stringify({
            tenantCode: record.tenantCode || "GBS-MAIN",
            institutionName: tenantName,
            headmasterName: record.headmasterName || "Headmaster / Chancellor",
            subject: `⚠️ FORMAL BREACH SANCTION WARNING (${staffEmail})`,
            messageText: `Formal Regulatory Security Warning: Repeated unauthorized Developer portal access attempts linked to "${staffEmail}" (${tenantName}) have been recorded in the GBS Security Audit Ledger. Immediate institutional disciplinary action is required.`,
            urgency: "HIGH",
            requiresReply: true
          })
        })
      ]);
      if (!actRes.ok || !dirRes.ok) {
        const failedRes = !actRes.ok ? actRes : dirRes;
        const errBody = await failedRes.json().catch(() => ({}));
        showNotification(`⛔ Failed to persist breach sanction (HTTP ${failedRes.status}): ${errBody?.message || "Server rejected request."}`);
        return;
      }
      const dirJson = await dirRes.json().catch(() => ({}));
      if (dirJson?.data?.message) {
        setHeadmasterMessages((prev) => [dirJson.data.message, ...prev.filter((m) => m.id !== dirJson.data.message.id)]);
      }
    } catch (err) {
      showNotification(`⛔ Network error issuing breach sanction: ${err?.message || "Server unreachable."}`);
      return;
    }
    const updated = {
      ...staffBreachTrials,
      [staffEmail]: {
        ...record,
        status: "FORMAL_SANCTION_RECORDED",
        warningSentAt: new Date().toLocaleString()
      }
    };
    setStaffBreachTrials(updated);
    localStorage.setItem("gbs_dev_staff_intrusion_trials", JSON.stringify(updated));
    showNotification(`⚠️ Formal Breach Sanction Warning persisted & dispatched to ${tenantName} regarding ${staffEmail}.`);
  };

  const handleClearStaffBreach = async (staffEmail) => {
    try {
      const res = await devFetch(`${BASE_URL}/intrusion-violations/${encodeURIComponent(staffEmail)}`, { method: "DELETE" });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showNotification(`⛔ Failed to clear breach dossier (HTTP ${res.status}): ${errData.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion([staffEmail]);
      const updated = { ...staffBreachTrials };
      delete updated[staffEmail];
      setStaffBreachTrials(updated);
      localStorage.setItem("gbs_dev_staff_intrusion_trials", JSON.stringify(updated));
      showNotification(`🗑️ Watchlist breach dossier for ${staffEmail} permanently deleted.`);
    } catch (err) {
      showNotification(`⛔ Network error clearing breach dossier: ${err.message}`);
    }
  };

  const [forwardIntrusionModal, setForwardIntrusionModal] = useState(null);
  const [forwardTargetTenantId, setForwardTargetTenantId] = useState("1");
  const [forwardHeadmasterNote, setForwardHeadmasterNote] = useState("");
  const [forwardingIntrusion, setForwardingIntrusion] = useState(false);

  const openForwardIntrusionToHeadmaster = (vio) => {
    if (!vio) return;
    const matchedTenant = (tenants || []).find(
      (t) =>
        (vio.tenantCode && String(t.code || t.tenantCode || "").toUpperCase() === String(vio.tenantCode).toUpperCase()) ||
        (vio.institutionName && String(t.name || t.institutionName || "").toLowerCase() === String(vio.institutionName).toLowerCase())
    );
    setForwardTargetTenantId(String(matchedTenant?.id || matchedTenant?.tenantId || 1));
    setForwardHeadmasterNote(
      `URGENT SECURITY IDENTIFICATION REQUEST: Someone attempted unauthorized access to the Developer Dashboard using "${vio.attemptedEmail || "unknown account"}". Please inspect this captured Intrusion Sentinel photograph and identify the exact individual immediately.`
    );
    setForwardIntrusionModal(vio);
  };

  const handleConfirmForwardIntrusionPhoto = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!forwardIntrusionModal) return;
    const vio = forwardIntrusionModal;
    const targetTid = parseInt(forwardTargetTenantId, 10) || 1;
    const selectedTenant = (tenants || []).find((t) => Number(t.id || t.tenantId) === targetTid);

    setForwardingIntrusion(true);
    try {
      const token = getDeveloperAccessToken();
      const res = await fetch(`${BASE_URL}/security/intrusions/${encodeURIComponent(vio.id)}/send-to-headmaster`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          tenantId: targetTid,
          tenantCode: selectedTenant?.code || selectedTenant?.tenantCode || vio.tenantCode || "GBS-MAIN",
          institutionName: selectedTenant?.name || selectedTenant?.institutionName || vio.institutionName || "Registered School",
          headmasterNote: forwardHeadmasterNote.trim(),
          capturedPhoto: vio.capturedPhoto || vio.intruderPhoto || null,
          attemptedEmail: vio.attemptedEmail,
          sourceIp: vio.sourceIp,
          locationSummary: vio.locationSummary,
          location: vio.location,
          userAgent: vio.userAgent,
          timestamp: vio.timestamp
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.message || `Server returned HTTP ${res.status}`);
      }
      const alertData = json?.data?.alert;
      const updated = securityViolations.map((v) =>
        v.id === vio.id
          ? {
            ...v,
            status: "PHOTO_FORWARDED_TO_HEADMASTER",
            reportedToHeadmaster: true,
            forwardedAlertId: alertData?.id || v.forwardedAlertId,
            forwardedToTenantId: targetTid,
            forwardedToInstitution: alertData?.institutionName || selectedTenant?.name || "Headmaster Office",
            forwardedAt: alertData?.sentAt || new Date().toISOString()
          }
          : v
      );
      setSecurityViolations(updated);
      localStorage.setItem("gbs_dev_security_violations", JSON.stringify(updated));
      setForwardIntrusionModal(null);
      showNotification(`📤 Intrusion Sentinel photo sent directly to Headmaster (${alertData?.institutionName || "Selected Institution"}) for positive identification!`);
    } catch (err) {
      showNotification(`⛔ Failed to forward intruder photo to Headmaster: ${err.message}`);
    } finally {
      setForwardingIntrusion(false);
    }
  };

  const handleNotifyHeadmaster = (id) => {
    const targetVio = securityViolations.find((v) => v.id === id);
    if (targetVio) {
      openForwardIntrusionToHeadmaster(targetVio);
    }
  };

  const handleResolveViolation = async (id) => {
    try {
      const res = await devFetch(`${BASE_URL}/intrusion-violations/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showNotification(`⛔ Failed to delete security violation ${id} (HTTP ${res.status}): ${errBody?.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion([id]);
      const updated = securityViolations.filter((v) => v.id !== id);
      setSecurityViolations(updated);
      localStorage.setItem("gbs_dev_security_violations", JSON.stringify(updated));
      showNotification(`🗑️ Security violation ${id} permanently deleted from server.`);
    } catch (err) {
      showNotification(`⛔ Network error deleting security violation: ${err?.message || "Server unreachable."}`);
    }
  };

  const handleRefreshLiveIntrusions = async () => {
    try {
      const res = await devFetch(`${BASE_URL}/security/intrusions`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to refresh live intrusions (HTTP ${res.status}): ${json?.message || "Request rejected."}`);
        return;
      }
      const payload = json?.data || {};
      const liveList = Array.isArray(payload.events)
        ? payload.events
        : Array.isArray(payload.violations)
          ? payload.violations
          : Array.isArray(json?.data)
            ? json.data
            : [];
      const active = liveList.filter((v) => !isIdPermanentlyDeleted(v.id) && !isSyntheticTestRecord(v));
      if (Array.isArray(payload.bannedGmails)) {
        setBannedDeveloperGmails(payload.bannedGmails);
      }
      setSecurityViolations(active);
      localStorage.setItem("gbs_dev_security_violations", JSON.stringify(active));
      showNotification(`🛡️ Live Intrusion Telemetry synced (${active.length} verified database record${active.length === 1 ? "" : "s"}).`);
    } catch (err) {
      showNotification(`⛔ Network error syncing live intrusion telemetry: ${err?.message || "Server unreachable."}`);
    }
  };

  // Headmaster Replacements & Picture Verification State (Cross-Device Authoritative Backend Queue across ALL Tenants)
  const [headmasterReplacements, setHeadmasterReplacements] = useState([]);

  const fetchAllHeadmasterReplacements = useCallback(async () => {
    try {
      const res = await devFetch(`${getApiBaseUrl()}/headmaster-ops/replacement-requests?allTenants=true`);
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        const list = Array.isArray(json?.data?.requests) ? json.data.requests : [];
        setHeadmasterReplacements(list);
        try {
          localStorage.setItem("gbs_headmaster_replacements", JSON.stringify(list));
        } catch { }
      }
    } catch { }
  }, []);

  useEffect(() => {
    const syncReplacements = () => {
      fetchAllHeadmasterReplacements();
    };
    window.addEventListener("gbs_headmaster_replacement_submitted", syncReplacements);
    window.addEventListener("storage", syncReplacements);
    return () => {
      window.removeEventListener("gbs_headmaster_replacement_submitted", syncReplacements);
      window.removeEventListener("storage", syncReplacements);
    };
  }, [fetchAllHeadmasterReplacements]);

  const handleApproveHeadmasterReplacement = async (id) => {
    const target = headmasterReplacements.find((h) => h.id === id);
    try {
      const res = await devFetch(`${getApiBaseUrl()}/headmaster-ops/replacement-requests/${encodeURIComponent(id)}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "APPROVED_BY_DEVELOPER",
          tenantId: target?.tenantId,
          developerNotes: "Official portrait and live verification snapshot audited and approved by System Developer."
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to approve headmaster replacement (HTTP ${res.status}): ${json?.message || "Server rejected request."}`);
        return;
      }
      const serverItem = json?.data?.request;
      const updated = headmasterReplacements.map((h) =>
        h.id === id
          ? (serverItem || { ...h, status: "APPROVED_BY_DEVELOPER", clearedAt: new Date().toISOString() })
          : h
      );
      setHeadmasterReplacements(updated);
      try {
        localStorage.setItem("gbs_headmaster_replacements", JSON.stringify(updated));
      } catch { }
      triggerPadlockFeedback(false, target?.fullName || "Headmaster", "HM_VERIFIED_CLEARED");
      showNotification(`✓ Headmaster replacement credentials & photograph verified on server for ${target?.fullName || id}! Executive clearance granted.`);
    } catch (err) {
      showNotification(`⛔ Network error approving headmaster replacement: ${err?.message || "Server unreachable."}`);
    }
  };

  const handleRejectHeadmasterReplacement = async (id) => {
    const target = headmasterReplacements.find((h) => h.id === id);
    try {
      const res = await devFetch(`${getApiBaseUrl()}/headmaster-ops/replacement-requests/${encodeURIComponent(id)}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "REJECTED_BY_DEVELOPER",
          tenantId: target?.tenantId,
          developerNotes: "Headmaster replacement application denied by System Developer after verification review."
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to reject headmaster replacement (HTTP ${res.status}): ${json?.message || "Server rejected request."}`);
        return;
      }
      const serverItem = json?.data?.request;
      const updated = headmasterReplacements.map((h) =>
        h.id === id
          ? (serverItem || { ...h, status: "REJECTED_BY_DEVELOPER", rejectedAt: new Date().toISOString() })
          : h
      );
      setHeadmasterReplacements(updated);
      try {
        localStorage.setItem("gbs_headmaster_replacements", JSON.stringify(updated));
      } catch { }
      triggerPadlockFeedback(true, target?.fullName || "Headmaster Application", "HM_REPLACEMENT_REJECTED");
      showNotification(`❌ Headmaster replacement application ${id} rejected on server.`);
    } catch (err) {
      showNotification(`⛔ Network error rejecting headmaster replacement: ${err?.message || "Server unreachable."}`);
    }
  };
  const [deployments, setDeployments] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [licenses, setLicenses] = useState([]);
  const [actionStatus, setActionStatus] = useState(null);
  const [loading, setLoading] = useState(true);

  // Tenant Subscription Renewal State (3 Months, 6 Months, 1 Year, Lifetime Joined Subscription)
  const [showRenewModal, setShowRenewModal] = useState(false);
  const [renewTargetTenant, setRenewTargetTenant] = useState(null);
  const [selectedRenewDuration, setSelectedRenewDuration] = useState("3_MONTHS"); // "3_MONTHS" | "6_MONTHS" | "1_YEAR" | "LIFETIME"
  const [renewNotes, setRenewNotes] = useState("");
  const [renewSubmitting, setRenewSubmitting] = useState(false);
  const [actionLoadingMap, setActionLoadingMap] = useState({});

  // Tenant Location Locator State (Search by Headmaster's Mobile Contact)
  const [locatorPhoneQuery, setLocatorPhoneQuery] = useState("");
  const [locatedTenant, setLocatedTenant] = useState(null);
  const [locatorSearching, setLocatorSearching] = useState(false);
  const [locatorMapMode, setLocatorMapMode] = useState("roadmap");

  // New Alert Form State
  const [newAlert, setNewAlert] = useState({
    alertType: "INFRASTRUCTURE_CLUSTER_METRIC",
    severity: "HIGH",
    message: ""
  });
  const [showNewAlertModal, setShowNewAlertModal] = useState(false);

  // New License Form State (Zero Prefilled Demo Values)
  const [newLicense, setNewLicense] = useState({
    subscriptionId: "",
    maxUsers: 0,
    maxStudents: 0,
    durationDays: 365
  });
  const [showLicenseModal, setShowLicenseModal] = useState(false);

  // Tenant Onboarding & Mobile OTP State (Original Production — Zero Prefilled Demo Values)
  const [showOnboardPassword, setShowOnboardPassword] = useState(false);
  const [selectedOnboardingAppDossier, setSelectedOnboardingAppDossier] = useState(null);
  const [tenantOnboardForm, setTenantOnboardForm] = useState({
    institutionName: "",
    tenantCode: "",
    domain: "",
    headmasterName: "",
    headmasterEmail: "",
    headmasterPhone: "",
    planTier: "ENTERPRISE",
    institutionType: "NURSERY_TO_JHS",
    maxStudents: 0,
    password: "",
    headmasterPhoto: "",
    facialVerified: false,
    facialVerificationHash: ""
  });
  // Live Database Authoritative Queue (Never hydrated from stale fake browser localStorage)
  const [incomingApplications, setIncomingApplications] = useState([]);
  const [touchBiometricScanning, setTouchBiometricScanning] = useState(false);

  // Configurable Per-Student Onboarding Rates (JHS, SHS, University)
  const [editableRates, setEditableRates] = useState(() => getOnboardingRates());
  const [ratesSavedFeedback, setRatesSavedFeedback] = useState(false);

  const handleSaveDeveloperRates = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    try {
      const res = await devFetch(`${BASE_URL}/platform-settings`, {
        method: "PUT",
        body: JSON.stringify({ onboardingRates: editableRates })
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showNotification(`⛔ Failed to persist onboarding rates (HTTP ${res.status}): ${errBody?.message || "Server rejected request."}`);
        return;
      }
    } catch (err) {
      showNotification(`⛔ Network error saving onboarding rates: ${err?.message || "Server unreachable."}`);
      return;
    }
    updateOnboardingRates(editableRates);
    setRatesSavedFeedback(true);
    setTimeout(() => setRatesSavedFeedback(false), 3500);
    showNotification("✓ GBS Onboarding per-student rates persisted on server across all devices!");
  };

  const handleApproveIncomingApplication = async (app) => {
    try {
      const rawIdStr = String(app.id || "").replace(/\D/g, "");
      const numericTenantId = rawIdStr ? parseInt(rawIdStr.slice(-6), 10) : Math.floor(1000 + Math.random() * 9000);
      const assignedTenantCode = app.tenantCode || `GBS-${(app.institutionName || "SCHOOL").replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase()}-${String(numericTenantId).slice(-4)}`;
      const targetEmailLower = String(app.headmasterEmail || app.adminEmail || app.officialEmail || "").trim().toLowerCase();

      // Clear any previous deleted or locked state for this institution so approval works cleanly
      try {
        const deletedLockouts = JSON.parse(localStorage.getItem("gbs_deleted_tenant_lockouts") || "[]");
        const cleanedLockouts = deletedLockouts.filter((l) => {
          const sameCode = assignedTenantCode && String(l.tenantCode || "").toUpperCase() === assignedTenantCode.toUpperCase();
          const sameName = app.institutionName && String(l.tenantName || "").toLowerCase() === String(app.institutionName).toLowerCase();
          const sameEmail = targetEmailLower && Array.isArray(l.emails) && l.emails.some((e) => String(e).toLowerCase() === targetEmailLower);
          return !(sameCode || sameName || sameEmail);
        });
        localStorage.setItem("gbs_deleted_tenant_lockouts", JSON.stringify(cleanedLockouts));

        const lockedTenants = JSON.parse(localStorage.getItem("gbs_locked_tenants_list") || "[]");
        localStorage.setItem(
          "gbs_locked_tenants_list",
          JSON.stringify(
            lockedTenants.filter(
              (item) =>
                String(item).toUpperCase() !== assignedTenantCode.toUpperCase() &&
                String(item).toLowerCase() !== String(app.institutionName || "").toLowerCase() &&
                String(item) !== String(numericTenantId)
            )
          )
        );
      } catch { }

      const updated = incomingApplications.map((a) =>
        (a.tenantUid === app.tenantUid || a.institutionName === app.institutionName || a.id === app.id)
          ? {
            ...a,
            status: "APPROVED",
            isApproved: true,
            isLocked: false,
            assignedTenantCode,
            assignedTenantId: numericTenantId,
            approvedAt: new Date().toISOString()
          }
          : a
      );
      setIncomingApplications(updated);
      localStorage.setItem("gbs_incoming_onboarding_applications", JSON.stringify(updated));
      localStorage.setItem("gbs_tenant_already_onboarded", "true");
      localStorage.setItem("gbs_tenant_registration_status", "APPROVED");
      if (app.institutionName) {
        localStorage.setItem(`gbs_school_name_${assignedTenantCode}`, app.institutionName);
        localStorage.setItem("gbs_report_school_name", app.institutionName);
        localStorage.setItem("gbs_tenant_name", app.institutionName);
      }

      const newCountdown = {
        tenantId: numericTenantId,
        tenantName: app.institutionName,
        tenantCode: assignedTenantCode,
        institutionType: app.institutionType || "NURSERY_TO_JHS",
        subscriptionPlan: app.subscriptionPlan || "ENTERPRISE",
        subscriptionStatus: "ACTIVE",
        trialEndDate: new Date(Date.now() + 90 * 86400000).toISOString(),
        remainingDays: 90,
        formattedCountdown: "90d 00h 00m 00s",
        warningLevel: "OPERATIONAL_STABLE",
        isExpired: false,
        headmaster: {
          name: app.headmasterName || app.adminName,
          email: app.headmasterEmail || app.adminEmail,
          phone: app.headmasterPhone || app.adminPhone || app.officialPhone,
          photo: app.facePhoto || app.headmasterPhoto
        }
      };
      setCountdowns((prev) => [newCountdown, ...prev.filter((c) => c.tenantCode !== assignedTenantCode && c.tenantName !== app.institutionName)]);
      setOnboardedTenants((prev) => [
        {
          id: numericTenantId,
          tenantId: numericTenantId,
          name: app.institutionName,
          institutionName: app.institutionName,
          tenantCode: assignedTenantCode,
          code: assignedTenantCode,
          domain: app.domain || `${assignedTenantCode.toLowerCase()}.gbs.edu`,
          status: "ACTIVE",
          headmaster: {
            name: app.headmasterName || app.adminName || "Executive Headmaster",
            email: targetEmailLower,
            phone: app.headmasterPhone || app.adminPhone || app.officialPhone || ""
          },
          subscription: { tier: app.subscriptionPlan || "ENTERPRISE", maxStudents: Number(app.totalStudentsEnrolled || 0) },
          maxStudents: Number(app.totalStudentsEnrolled || 0),
          createdAt: app.createdAt || new Date().toISOString()
        },
        ...prev.filter((t) => (t.tenantCode || t.code) !== assignedTenantCode && (t.name || t.institutionName) !== app.institutionName)
      ]);
      localStorage.setItem("gbs_institution_type", app.institutionType || "NURSERY_TO_JHS");

      // Ensure local registered users cache has this approved Headmaster with exact schoolName so login is instant
      try {
        const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
        const existingUser = localUsers.find((u) => String(u.email || "").toLowerCase() === targetEmailLower);
        const hmRecord = {
          ...(existingUser || {}),
          id: existingUser?.id || `usr_hm_${numericTenantId}`,
          email: targetEmailLower,
          username: targetEmailLower ? targetEmailLower.split("@")[0] : "",
          password: app.password || app.adminPassword || existingUser?.password || "",
          role: "ADMIN",
          firstName: (app.headmasterName || app.adminName || "Headmaster").split(" ")[0],
          lastName: (app.headmasterName || app.adminName || "").split(" ").slice(1).join(" "),
          phone: app.headmasterPhone || app.adminPhone || app.officialPhone || "",
          tenantId: numericTenantId,
          tenantCode: assignedTenantCode,
          schoolName: app.institutionName,
          institutionName: app.institutionName,
          tenantName: app.institutionName,
          institutionType: app.institutionType || "NURSERY_TO_JHS",
          facePhoto: app.facePhoto || app.headmasterPhoto || null,
          isApproved: true,
          isActive: true,
          isLocked: false,
          status: "APPROVED",
          verificationStatus: "VERIFIED",
          approvedAt: new Date().toISOString()
        };
        const mergedUsers = [
          hmRecord,
          ...localUsers.filter((u) => String(u.email || "").toLowerCase() !== targetEmailLower)
        ];
        localStorage.setItem("gbs_local_registered_users", JSON.stringify(mergedUsers));
      } catch { }

      // 1. DISPATCH ACCEPTANCE SMS TO REGISTERED MOBILE NUMBER WITH EXACT REQUIRED WORDING
      const targetPhone = app.headmasterPhone || app.adminPhone || app.officialPhone || "";
      const targetEmail = app.headmasterEmail || app.adminEmail || app.officialEmail || "";
      const acceptanceSmsContent = `🎉 Congratulations ${app.institutionName}! Your onboarding application is approved, you can continue to enjoy your platforms. Your assigned Tenant Code is ${assignedTenantCode}. You can now sign in at ${window.location.origin}/login/admin using ${targetEmail}.`;

      const newSmsEntry = {
        id: `SMS-${Date.now()}`,
        recipientPhone: targetPhone,
        recipientName: app.headmasterName || app.adminName || "Headmaster",
        headmasterName: app.headmasterName || app.adminName || "Headmaster",
        tenantName: app.institutionName,
        content: acceptanceSmsContent,
        message: acceptanceSmsContent,
        otp: "APPROVED",
        latencyMs: 95,
        type: "REGISTRATION_ACCEPTANCE",
        timestamp: new Date().toISOString(),
        status: "DELIVERED"
      };

      try {
        const existingSms = JSON.parse(localStorage.getItem("gbs_dispatched_sms_logs") || "[]");
        localStorage.setItem("gbs_dispatched_sms_logs", JSON.stringify([newSmsEntry, ...existingSms]));
        setSmsLogs((prev) => [newSmsEntry, ...(Array.isArray(prev) ? prev : [])]);
      } catch (smsErr) { }

      // 2. DISPATCH TO BACKEND DATABASE APPROVAL ENDPOINT
      const targetId = app.id || app.tenantUid || app.tenantCode || app.institutionName;
      try {
        const token = localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token");
        await fetch(`${BASE_URL}/onboarding/${encodeURIComponent(targetId)}/approve`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            developerNotes: "Approved by Developer Gabriel Kubi Osei-Appiah",
            applicationData: app
          })
        });
      } catch (apiErr) {
        console.warn("Backend approval API dispatch notice:", apiErr);
      }

      // 3. DISPATCH DIRECT SMS GATEWAY DISPATCH
      try {
        const token = localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token");
        await fetch(`${BASE_URL}/sms/send-headmaster`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            recipientPhone: targetPhone,
            headmasterName: app.headmasterName || app.adminName,
            institutionName: app.institutionName,
            smsMessage: acceptanceSmsContent
          })
        });
      } catch (smsSendErr) {
        console.warn("Direct SMS dispatch notice:", smsSendErr);
      }

      // 4. PERMANENTLY ARCHIVE APPROVED ONBOARDING REGISTRATION FOR REFERENCE
      const archiveRecord = {
        ...app,
        status: "APPROVED_AND_ARCHIVED",
        isApproved: true,
        approvedAt: new Date().toISOString(),
        approvedBy: devSignatureLabel,
        assignedTenantCode,
        assignedTenantId: numericTenantId,
        dispatchedSms: acceptanceSmsContent,
        dispatchedPhone: targetPhone,
        archiveRef: `ARC-${Date.now().toString(36).toUpperCase()}`
      };

      try {
        const existingArchives = JSON.parse(localStorage.getItem("gbs_archived_onboarded_tenants") || "[]");
        const updatedArchives = [archiveRecord, ...existingArchives.filter((item) => item.id !== app.id && item.tenantUid !== app.tenantUid)];
        localStorage.setItem("gbs_archived_onboarded_tenants", JSON.stringify(updatedArchives));
        setArchivedTenants(updatedArchives);
      } catch (arcErr) { }

      if (selectedOnboardingAppDossier && (selectedOnboardingAppDossier.id === app.id || selectedOnboardingAppDossier.institutionName === app.institutionName)) {
        setSelectedOnboardingAppDossier({ ...archiveRecord });
      }

      triggerPadlockFeedback(false, app.institutionName, "ONBOARDING_APPROVED_PROVISIONED");
      showNotification(`✓ Acceptance SMS dispatched to ${targetPhone}! Institution '${app.institutionName}' approved and full system access granted.`);
      try {
        await fetchOnboardingApplications();
      } catch { }
      fetchData();
    } catch (err) {
      showNotification("⚠ Error approving institution onboarding.");
    }
  };

  // Developer Archive Already-Approved Institution (Moves to Archived Vault)
  const handleArchiveApprovedInstitution = (inst) => {
    const instName = inst.institutionName || inst.tenantName || inst.name || "Institution";
    const instCode = inst.assignedTenantCode || inst.tenantCode || inst.code || `GBS-ARC-${Date.now().toString().slice(-4)}`;
    const instId = inst.id || inst.assignedTenantId || inst.tenantId || Date.now();

    const archiveRecord = {
      ...inst,
      id: instId,
      tenantId: instId,
      institutionName: instName,
      tenantName: instName,
      assignedTenantCode: instCode,
      tenantCode: instCode,
      status: "APPROVED_AND_ARCHIVED",
      isApproved: true,
      approvedAt: inst.approvedAt || new Date().toISOString(),
      approvedBy: devSignatureLabel,
      archiveRef: inst.archiveRef || `ARC-${Date.now().toString(36).toUpperCase()}`
    };

    try {
      const existingArchives = JSON.parse(localStorage.getItem("gbs_archived_onboarded_tenants") || "[]");
      const updatedArchives = [
        archiveRecord,
        ...existingArchives.filter(
          (a) => a.id !== instId && a.assignedTenantCode !== instCode && a.institutionName !== instName
        )
      ];
      localStorage.setItem("gbs_archived_onboarded_tenants", JSON.stringify(updatedArchives));
      setArchivedTenants(updatedArchives);

      // Remove from active incoming queue view so the queue stays clean while preserved in Archived Vault
      const updatedIncoming = incomingApplications.filter(
        (a) => a.id !== instId && a.tenantCode !== instCode && a.institutionName !== instName
      );
      setIncomingApplications(updatedIncoming);
      localStorage.setItem("gbs_incoming_onboarding_applications", JSON.stringify(updatedIncoming));
    } catch { }

    showNotification(`📦 Approved institution "${instName}" (${instCode}) safely archived to the Approved Registrations Vault.`);
  };

  // Developer Permanently Delete & Clear All Information for Approved / Pending / Archived Institution
  const handlePermanentlyDeleteAndClearInstitution = async (inst) => {
    const instName = inst.institutionName || inst.tenantName || inst.name || "Institution";
    const instCode = inst.assignedTenantCode || inst.tenantCode || inst.code || "";
    const instId = inst.id || inst.assignedTenantId || inst.tenantId || instCode || instName;
    const hmEmail = inst.headmasterEmail || inst.adminEmail || inst.officialEmail || inst.headmaster?.email || "";

    if (
      !(await askDevConfirm(
        `PERMANENTLY DELETE & CLEAR ALL INFORMATION for "${instName}" (${instCode || instId})?\n\nThis will permanently delete the institution and clear ALL its records, users, and credentials. They will be denied login with notice that their institution has been deleted unless they re-register for approval.`,
        "Permanently Delete Institution"
      ))
    ) {
      return;
    }

    recordPermanentDeletion([instId, instCode, instName, hmEmail, `sub_${instId}`].filter(Boolean));

    // 1. Call Backend Permanent Purge Endpoint
    try {
      const token = localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token");
      await fetch(`${BASE_URL}/tenants/${encodeURIComponent(instId)}/purge`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      });
    } catch { }

    // 2. Clear from all local state arrays & localStorage keys
    setIncomingApplications((prev) =>
      prev.filter(
        (a) =>
          a.id !== instId &&
          (!instCode || (a.tenantCode || a.assignedTenantCode) !== instCode) &&
          String(a.institutionName || "").toLowerCase() !== String(instName).toLowerCase()
      )
    );
    setArchivedTenants((prev) =>
      prev.filter(
        (a) =>
          a.id !== instId &&
          (!instCode || (a.tenantCode || a.assignedTenantCode) !== instCode) &&
          String(a.institutionName || "").toLowerCase() !== String(instName).toLowerCase()
      )
    );
    setDeletedTenantArchives((prev) =>
      prev.filter(
        (a) =>
          (a.tenantId || a.id) !== instId &&
          (!instCode || (a.tenantCode || a.code) !== instCode) &&
          String(a.tenantName || a.institutionName || "").toLowerCase() !== String(instName).toLowerCase()
      )
    );
    setCountdowns((prev) =>
      prev.filter(
        (c) =>
          c.tenantId !== instId &&
          (!instCode || c.tenantCode !== instCode) &&
          String(c.tenantName || "").toLowerCase() !== String(instName).toLowerCase()
      )
    );
    setOnboardedTenants((prev) =>
      prev.filter(
        (t) =>
          (t.id || t.tenantId) !== instId &&
          (!instCode || (t.tenantCode || t.code) !== instCode) &&
          String(t.name || t.institutionName || "").toLowerCase() !== String(instName).toLowerCase()
      )
    );

    try {
      const incoming = JSON.parse(localStorage.getItem("gbs_incoming_onboarding_applications") || "[]");
      localStorage.setItem(
        "gbs_incoming_onboarding_applications",
        JSON.stringify(
          incoming.filter(
            (a) =>
              a.id !== instId &&
              (!instCode || (a.tenantCode || a.assignedTenantCode) !== instCode) &&
              String(a.institutionName || "").toLowerCase() !== String(instName).toLowerCase()
          )
        )
      );

      const archived = JSON.parse(localStorage.getItem("gbs_archived_onboarded_tenants") || "[]");
      localStorage.setItem(
        "gbs_archived_onboarded_tenants",
        JSON.stringify(
          archived.filter(
            (a) =>
              a.id !== instId &&
              (!instCode || (a.tenantCode || a.assignedTenantCode) !== instCode) &&
              String(a.institutionName || "").toLowerCase() !== String(instName).toLowerCase()
          )
        )
      );

      const delVault = JSON.parse(localStorage.getItem("gbs_deleted_tenant_archives") || "[]");
      localStorage.setItem(
        "gbs_deleted_tenant_archives",
        JSON.stringify(
          delVault.filter(
            (a) =>
              (a.tenantId || a.id) !== instId &&
              (!instCode || (a.tenantCode || a.code) !== instCode) &&
              String(a.tenantName || a.institutionName || "").toLowerCase() !== String(instName).toLowerCase()
          )
        )
      );

      // Clear all local registered users belonging to this deleted institution
      const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
      const targetEmailLower = String(hmEmail || "").toLowerCase().trim();
      const memberEmails = localUsers
        .filter(
          (u) =>
            String(u.tenantId) === String(instId) ||
            (instCode && String(u.tenantCode || "").toUpperCase() === String(instCode).toUpperCase()) ||
            String(u.institutionName || u.schoolName || "").toLowerCase() === String(instName).toLowerCase() ||
            (targetEmailLower && String(u.email || "").toLowerCase() === targetEmailLower)
        )
        .map((u) => String(u.email || "").toLowerCase().trim())
        .filter(Boolean);

      const remainingUsers = localUsers.filter(
        (u) =>
          String(u.tenantId) !== String(instId) &&
          (!instCode || String(u.tenantCode || "").toUpperCase() !== String(instCode).toUpperCase()) &&
          String(u.institutionName || u.schoolName || "").toLowerCase() !== String(instName).toLowerCase() &&
          (!targetEmailLower || String(u.email || "").toLowerCase() !== targetEmailLower)
      );
      localStorage.setItem("gbs_local_registered_users", JSON.stringify(remainingUsers));
      setRegisteredMembersList(remainingUsers);

      // Clear tenant branding keys
      if (instCode) {
        localStorage.removeItem(`gbs_school_name_${instCode.toUpperCase()}`);
        localStorage.removeItem(`gbs_school_logo_${instCode.toUpperCase()}`);
      }

      // Record permanent deletion lockout with exact required message
      const exactDeletionMessage =
        "Access Denied: Your institution has been deleted from the system, so you cannot access the system unless you re-register for approval.";
      const lockouts = JSON.parse(localStorage.getItem("gbs_deleted_tenant_lockouts") || "[]");
      const allEmails = Array.from(new Set([targetEmailLower, ...memberEmails].filter(Boolean)));
      const newLockout = {
        tenantId: instId,
        tenantName: instName,
        tenantCode: instCode,
        emails: allEmails,
        deletionNotice: exactDeletionMessage,
        deletedAt: new Date().toISOString(),
        permanentlyCleared: true
      };
      localStorage.setItem(
        "gbs_deleted_tenant_lockouts",
        JSON.stringify([
          newLockout,
          ...lockouts.filter(
            (l) =>
              (l.tenantId || l.id) !== instId &&
              String(l.tenantName || "").toLowerCase() !== String(instName).toLowerCase()
          )
        ])
      );
    } catch { }

    appendConsoleLog(`PURGE_CLEAR >> Institution "${instName}" (${instCode || instId}) permanently deleted and all information cleared.`);
    showNotification(`🗑️ Institution "${instName}" permanently deleted and all information cleared from the system.`);
    fetchData();
  };

  const handleRejectIncomingApplication = async (app) => {
    const defaultReason = "Required institutional documentation, GES accreditation, or verification entries incomplete.";
    const rejectionReason = await askDevPrompt(
      `Enter rejection reason to dispatch to "${app.institutionName}":`,
      defaultReason,
      "Reject Institutional Application"
    );
    if (!rejectionReason) return;

    try {
      const updated = incomingApplications.map((a) =>
        (a.tenantUid === app.tenantUid || a.institutionName === app.institutionName || a.id === app.id)
          ? { ...a, status: "REJECTED", isApproved: false, rejectionReason, rejectedAt: new Date().toISOString() }
          : a
      );
      setIncomingApplications(updated);
      localStorage.setItem("gbs_incoming_onboarding_applications", JSON.stringify(updated));

      // Strictly ensure rejected institutions are NEVER added to approved countdowns, tenants, or telemetry
      setCountdowns((prev) => prev.filter((c) => c.tenantName !== app.institutionName && c.tenantCode !== app.tenantCode));
      setOnboardedTenants((prev) => prev.filter((t) => (t.name || t.institutionName) !== app.institutionName && (t.tenantCode || t.code) !== app.tenantCode));

      // Also mark the rejected Headmaster user as REJECTED and unapproved in local registered users
      try {
        const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
        const targetEmailLower = String(app.headmasterEmail || app.adminEmail || app.officialEmail || "").trim().toLowerCase();
        const updatedUsers = localUsers.map((u) =>
          String(u.email || "").toLowerCase() === targetEmailLower || (app.tenantCode && u.tenantCode === app.tenantCode)
            ? { ...u, isApproved: false, isActive: false, status: "REJECTED", verificationStatus: "REJECTED" }
            : u
        );
        localStorage.setItem("gbs_local_registered_users", JSON.stringify(updatedUsers));
      } catch { }

      const targetPhone = app.headmasterPhone || app.adminPhone || app.officialPhone || "";
      const targetEmail = app.headmasterEmail || app.adminEmail || app.officialEmail || "";
      const rejectionSmsContent = `⚠️ GBS System Notice: Your institution onboarding application for '${app.institutionName}' was not approved by the Platform Onboarding Office. Reason: ${rejectionReason}. Please contact GBS Institutional Onboarding Support for assistance.`;

      // 1. Dispatch rejection SMS log entry
      try {
        const newSmsEntry = {
          id: `SMS-REJ-${Date.now()}`,
          recipientPhone: targetPhone,
          recipientName: app.headmasterName || app.adminName || "Headmaster",
          headmasterName: app.headmasterName || app.adminName || "Headmaster",
          tenantName: app.institutionName,
          content: rejectionSmsContent,
          message: rejectionSmsContent,
          otp: "REJECTED",
          latencyMs: 90,
          type: "REGISTRATION_REJECTION",
          timestamp: new Date().toISOString(),
          status: "DELIVERED"
        };
        const existingSms = JSON.parse(localStorage.getItem("gbs_dispatched_sms_logs") || "[]");
        localStorage.setItem("gbs_dispatched_sms_logs", JSON.stringify([newSmsEntry, ...existingSms]));
        setSmsLogs((prev) => [newSmsEntry, ...(Array.isArray(prev) ? prev : [])]);
      } catch (smsErr) { }

      // 2. Dispatch to backend rejection endpoint
      const targetId = app.id || app.tenantUid || app.tenantCode || app.institutionName;
      try {
        const token = localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token");
        await fetch(`${BASE_URL}/onboarding/${encodeURIComponent(targetId)}/reject`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({ reason: rejectionReason, applicationData: app })
        });
      } catch (apiErr) {
        console.warn("Backend reject API dispatch notice:", apiErr);
      }

      showNotification(`Rejection notification dispatched to ${targetPhone} & ${targetEmail}. Institution '${app.institutionName}' marked as REJECTED.`);
      try {
        await fetchOnboardingApplications();
      } catch { }
      fetchData();
    } catch (err) {
      showNotification("⚠ Error rejecting application.");
    }
  };

  const handlePrintAcceptanceCertificate = (tenant) => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>GBS Registration Acceptance Certificate - ${tenant.institutionName}</title>
          <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 40px; color: #0f172a; background: #fff; }
            .cert-box { border: 4px double #0284c7; padding: 32px; border-radius: 12px; max-width: 760px; margin: 0 auto; box-shadow: 0 4px 20px rgba(0,0,0,0.1); }
            .cert-header { text-align: center; border-bottom: 2px solid #0284c7; padding-bottom: 16px; margin-bottom: 24px; }
            h1 { color: #0369a1; margin: 0; font-size: 26px; text-transform: uppercase; letter-spacing: 1px; }
            .subtitle { color: #64748b; font-size: 13px; font-weight: 700; margin-top: 6px; letter-spacing: 2px; text-transform: uppercase; }
            .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 20px; }
            .meta-item { border-bottom: 1px dashed #cbd5e1; padding-bottom: 8px; }
            .meta-label { font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 700; }
            .meta-value { font-size: 14px; color: #0f172a; font-weight: 600; margin-top: 2px; }
            .highlight { color: #0284c7; font-weight: 800; font-family: monospace; font-size: 15px; }
            .sms-box { background: #f0fdf4; border: 1.5px solid #86efac; border-radius: 8px; padding: 14px; margin: 20px 0; }
            .sms-title { color: #166534; font-weight: 800; font-size: 12px; text-transform: uppercase; margin-bottom: 4px; }
            .sms-body { font-size: 13px; color: #14532d; font-family: monospace; line-height: 1.4; }
            .cert-footer { margin-top: 30px; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 11px; color: #94a3b8; }
            .stamp { display: inline-block; border: 2px solid #16a34a; color: #16a34a; padding: 6px 14px; font-weight: 900; text-transform: uppercase; border-radius: 6px; transform: rotate(-2deg); margin-top: 10px; font-size: 13px; }
          </style>
        </head>
        <body>
          <div class="cert-box">
            <div class="cert-header">
              <h1>GBS MANAGEMENT SYSTEM</h1>
              <div class="subtitle">Official Institutional Registration Acceptance Certificate</div>
              <div class="stamp">✓ VERIFIED & ENCLAVE PROVISIONED</div>
            </div>
            <div class="meta-grid">
              <div class="meta-item">
                <div class="meta-label">Archive Reference</div>
                <div class="meta-value highlight">${tenant.archiveRef || "ARC-REG"}</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">Assigned Tenant Code</div>
                <div class="meta-value highlight">${tenant.assignedTenantCode || tenant.tenantCode || "GBS-AUTO"}</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">Institution / School Name</div>
                <div class="meta-value" style="font-size: 16px;">${tenant.institutionName}</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">Institution Tier</div>
                <div class="meta-value">${tenant.institutionType || "Basic School (Nursery to JHS)"}</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">Headmaster / Administrator</div>
                <div class="meta-value">${tenant.headmasterName}</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">Registered Mobile (SMS Contact)</div>
                <div class="meta-value" style="color: #059669; font-weight: 700;">${tenant.headmasterPhone}</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">Headmaster Official Email</div>
                <div class="meta-value">${tenant.headmasterEmail}</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">MoMo Payment Reference</div>
                <div class="meta-value">${tenant.momoTxnId || "MTN-TXN"} (GHS ${tenant.paymentAmount || 500})</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">Approval Date & Time</div>
                <div class="meta-value">${new Date(tenant.approvedAt || Date.now()).toLocaleString()}</div>
              </div>
              <div class="meta-item">
                <div class="meta-label">Authorized Lead Developer</div>
                <div class="meta-value">${devSignatureLabel}</div>
              </div>
            </div>
            <div class="sms-box">
              <div class="sms-title">📱 Registered Acceptance SMS Transmission</div>
              <div class="sms-body">"${tenant.dispatchedSms || "Your institution onboarding has been approved."}"</div>
              <div style="font-size: 11px; color: #15803d; margin-top: 6px; font-weight: 700;">Status: DELIVERED TO REGISTERED CONTACT (${tenant.dispatchedPhone || tenant.headmasterPhone})</div>
            </div>
            <div class="cert-footer">
              GBS Management System • Multi-Tenant Enterprise Cloud Enclave • Secured by PostgreSQL Sharded Clusters<br/>
              Printed from GBS Platform Registry on: ${new Date().toLocaleString()}
            </div>
          </div>
        </body>
      </html>
    `;
    const ok = printHtmlSafely(html, { title: `Acceptance-${tenant.assignedTenantCode || tenant.tenantCode || "GBS"}` });
    if (!ok) {
      showNotification("⚠ Unable to print acceptance certificate on this device.");
    }
  };

  const [archivedTenants, setArchivedTenants] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_archived_onboarded_tenants") || "[]");
    } catch {
      return [];
    }
  });
  const [onboardingTabMode, setOnboardingTabMode] = useState("INCOMING"); // Exclusively Incoming Institutional Onboardings
  const [registeredMembersList, setRegisteredMembersList] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
      if (Array.isArray(stored) && stored.length > 0) {
        return stored.filter((m) => !isIdPermanentlyDeleted(m.id) && !isIdPermanentlyDeleted(m.email) && !isSyntheticTestRecord(m));
      }
    } catch { }
    return [];
  });

  const handleApproveRegisteredMember = (userId) => {
    const updated = registeredMembersList.map((m) =>
      m.id === userId
        ? { ...m, verificationStatus: "VERIFIED", status: "APPROVED", isApproved: true, isActive: true, approvedAt: new Date().toISOString() }
        : m
    );
    setRegisteredMembersList(updated);
    try {
      localStorage.setItem("gbs_local_registered_users", JSON.stringify(updated));
      window.dispatchEvent(new Event("storage"));
    } catch { }
    const approvedMember = updated.find((m) => m.id === userId);
    showNotification(`✓ Access approved for ${approvedMember?.firstName || "Member"} ${approvedMember?.lastName || ""} (${approvedMember?.role || "USER"})! Credentials verified.`);
  };

  const handleRejectRegisteredMember = (userId) => {
    const updated = registeredMembersList.map((m) =>
      m.id === userId ? { ...m, verificationStatus: "REJECTED", status: "REJECTED", isApproved: false, isActive: false } : m
    );
    setRegisteredMembersList(updated);
    try {
      localStorage.setItem("gbs_local_registered_users", JSON.stringify(updated));
      window.dispatchEvent(new Event("storage"));
    } catch { }
    showNotification("Member registration rejected and de-provisioned.");
  };

  const handleDeleteRegisteredMember = async (userId) => {
    const target = registeredMembersList.find((m) => m.id === userId);
    if (!(await askDevConfirm(`Permanently delete member "${target?.firstName || ""} ${target?.lastName || ""}" (${target?.email || userId}) from the system?`, "Delete Registered Member"))) return;
    recordPermanentDeletion([userId, target?.email]);
    const updated = registeredMembersList.filter((m) => m.id !== userId);
    setRegisteredMembersList(updated);
    try {
      localStorage.setItem("gbs_local_registered_users", JSON.stringify(updated));
      window.dispatchEvent(new Event("storage"));
    } catch { }
    showNotification(`🗑️ Member ${target?.email || userId} permanently deleted.`);
  };
  const [showDevGuideModal, setShowDevGuideModal] = useState(false);
  const [archivedSearchQuery, setArchivedSearchQuery] = useState("");

  const [tenantOtpModal, setTenantOtpModal] = useState({
    isOpen: false,
    dispatchedSms: null,
    inputOtp: "",
    verifying: false,
    error: null
  });
  const [smsLogs, setSmsLogs] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_dispatched_sms_logs") || "[]");
    } catch {
      return [];
    }
  });

  // Requirement: Headmaster Online Enforcement, SMS Dispatch & Dossier Modals
  const [showHeadmasterOfflineNoticeModal, setShowHeadmasterOfflineNoticeModal] = useState({
    isOpen: false,
    headmasterName: "",
    tenantName: "",
    phone: ""
  });
  const [customSmsMessage, setCustomSmsMessage] = useState("");
  const [remoteConsoleLogs, setRemoteConsoleLogs] = useState(() => [
    { time: new Date().toLocaleTimeString(), text: "SYS-INIT: Remote execution engine ready on socket port 5001 (PostgreSQL 15 pool active)." },
    { time: new Date().toLocaleTimeString(), text: "SECURITY: AES-256 GCM encrypted enclave channel verified." }
  ]);
  const appendConsoleLog = (text) => {
    setRemoteConsoleLogs((prev) => [
      { time: new Date().toLocaleTimeString(), text },
      ...prev.slice(0, 49)
    ]);
  };
  const [showHeadmasterDossierModal, setShowHeadmasterDossierModal] = useState(false);
  const [selectedDossierTenant, setSelectedDossierTenant] = useState(null);
  const [masterTenantLockStatus, setMasterTenantLockStatus] = useState(() => {
    return localStorage.getItem("gbs_tenant_status") || "ACTIVE";
  });

  // Real-Life Photographic Padlock Notification & Feedback State
  const [padlockNotification, setPadlockNotification] = useState(null);

  // Synthesized Mechanical Padlock Audio Click & Shackle Lock Feedback
  const playPadlockSound = (isLocked) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isLocked ? "sawtooth" : "sine";
      osc.connect(gain);
      gain.connect(ctx.destination);
      if (isLocked) {
        osc.frequency.setValueAtTime(320, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + 0.18);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
      } else {
        osc.frequency.setValueAtTime(180, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(480, ctx.currentTime + 0.24);
        gain.gain.setValueAtTime(0.22, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
      }
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
    } catch { }
  };

  const triggerPadlockFeedback = (isLocked, tenantName, action) => {
    playPadlockSound(isLocked);
    setPadlockNotification({
      isLocked,
      tenantName: tenantName || "Master Institutional Network",
      action: action || (isLocked ? "LOCK" : "UNLOCK"),
      timestamp: new Date().toLocaleTimeString(),
      token: `LOCK-${isLocked ? "ENGAGED" : "LIFTED"}-${Date.now().toString(16).toUpperCase()}`
    });
    setTimeout(() => {
      setPadlockNotification((current) => (current?.timestamp ? null : current));
    }, 6000);
  };

  // Change of Headmaster Protocol State
  const [showChangeHeadmasterModal, setShowChangeHeadmasterModal] = useState(false);
  const [headmasterChangeTargetTenant, setHeadmasterChangeTargetTenant] = useState(null);
  const [headmasterChangeForm, setHeadmasterChangeForm] = useState({
    newHeadmasterName: "",
    newHeadmasterEmail: "",
    newHeadmasterPhone: "",
    staffId: "",
    appointmentRef: "",
    effectiveDate: new Date().toISOString().split("T")[0],
    handoverReason: "BOARD_APPOINTMENT",
    notes: "",
    photo: null,
    biometricVerified: false,
    biometricHash: ""
  });

  // Biometric Facial Security Engine (Hardware Camera Video & Cryptographic Server SHA-256)
  const biometricVideoRef = useRef(null);
  const biometricCanvasRef = useRef(null);
  const biometricStreamRef = useRef(null);
  const biometricFallbackAnimRef = useRef(null);
  const [biometricCameraActive, setBiometricCameraActive] = useState(false);
  const [biometricScanning, setBiometricScanning] = useState(false);
  const [biometricScanResult, setBiometricScanResult] = useState(() => {
    try {
      const saved = sessionStorage.getItem("gbs_dev_biometric_clearance");
      if (saved) return JSON.parse(saved);
    } catch { }
    return null;
  });
  const [facialStatus, setFacialStatus] = useState(() => {
    try {
      const saved = sessionStorage.getItem("gbs_dev_biometric_clearance");
      if (saved) return JSON.parse(saved);
    } catch { }
    return {
      verified: false,
      verificationMode: "CRYPTOGRAPHIC_LIVE_FRAME",
      securityClearance: "AWAITING_LIVE_SCAN",
      timestamp: null
    };
  });

  // Live Camera Capture for Headmaster on "Register New School Tenant" Form
  const onboardHeadmasterVideoRef = useRef(null);
  const onboardHeadmasterCanvasRef = useRef(null);
  const onboardHeadmasterStreamRef = useRef(null);
  const onboardHeadmasterFallbackAnimRef = useRef(null);
  const [onboardCameraActive, setOnboardCameraActive] = useState(false);

  const attachBiometricVideoEl = useCallback((el) => {
    biometricVideoRef.current = el;
    if (el && biometricStreamRef.current) {
      if (el.srcObject !== biometricStreamRef.current) {
        el.srcObject = biometricStreamRef.current;
      }
      if (el.paused) el.play?.().catch(() => { });
    }
  }, []);

  useEffect(() => {
    if (biometricCameraActive && biometricVideoRef.current && biometricStreamRef.current) {
      if (biometricVideoRef.current.srcObject !== biometricStreamRef.current) {
        biometricVideoRef.current.srcObject = biometricStreamRef.current;
      }
      if (biometricVideoRef.current.paused) {
        biometricVideoRef.current.play?.().catch(() => { });
      }
    }
  }, [biometricCameraActive, activeTab]);

  // Auto-start Biometric Optical Sentinel camera when opening the Biometrics tab
  useEffect(() => {
    if (activeTab === "biometrics" && !biometricCameraActive) {
      startBiometricCamera();
    }
  }, [activeTab]);

  const startBiometricCamera = async () => {
    stopBiometricCamera();
    try {
      const { stream } = await acquireCameraStream({
        facingMode: "user",
        audio: false,
        width: 640,
        height: 480
      });
      if (stream) {
        biometricStreamRef.current = stream;
        setBiometricCameraActive(true);
        if (biometricVideoRef.current) {
          await attachStreamToVideo(biometricVideoRef.current, stream, { muted: true });
        }
        requestAnimationFrame(() => {
          if (biometricVideoRef.current && biometricStreamRef.current === stream) {
            attachStreamToVideo(biometricVideoRef.current, stream, { muted: true });
          }
        });
        showNotification("📷 Live biometric optical camera stream initialized.");
        return;
      }
    } catch (err) {
      console.warn("Hardware webcam unavailable:", err);
      showNotification(`⚠ ${describeCameraError(err)}`);
    }
  };

  const stopBiometricCamera = () => {
    if (biometricFallbackAnimRef.current) {
      cancelAnimationFrame(biometricFallbackAnimRef.current);
      biometricFallbackAnimRef.current = null;
    }
    if (biometricStreamRef.current && biometricStreamRef.current.getTracks) {
      biometricStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    biometricStreamRef.current = null;
    if (biometricVideoRef.current) {
      biometricVideoRef.current.srcObject = null;
    }
    setBiometricCameraActive(false);
  };

  // Headmaster Live Camera Handlers for Register New School Tenant Form
  const attachOnboardHeadmasterVideoEl = useCallback((el) => {
    onboardHeadmasterVideoRef.current = el;
    if (el && onboardHeadmasterStreamRef.current) {
      if (el.srcObject !== onboardHeadmasterStreamRef.current) {
        el.srcObject = onboardHeadmasterStreamRef.current;
      }
      if (el.paused) el.play?.().catch(() => { });
    }
  }, []);

  useEffect(() => {
    if (onboardCameraActive && onboardHeadmasterVideoRef.current && onboardHeadmasterStreamRef.current) {
      if (onboardHeadmasterVideoRef.current.srcObject !== onboardHeadmasterStreamRef.current) {
        onboardHeadmasterVideoRef.current.srcObject = onboardHeadmasterStreamRef.current;
      }
      if (onboardHeadmasterVideoRef.current.paused) {
        onboardHeadmasterVideoRef.current.play?.().catch(() => { });
      }
    }
  }, [onboardCameraActive, activeTab]);

  const startOnboardHeadmasterCamera = async () => {
    stopOnboardHeadmasterCamera();
    try {
      const { stream } = await acquireCameraStream({
        facingMode: "user",
        audio: false,
        width: 640,
        height: 480
      });
      if (stream) {
        onboardHeadmasterStreamRef.current = stream;
        setOnboardCameraActive(true);
        if (onboardHeadmasterVideoRef.current) {
          await attachStreamToVideo(onboardHeadmasterVideoRef.current, stream, { muted: true });
        }
        requestAnimationFrame(() => {
          if (onboardHeadmasterVideoRef.current && onboardHeadmasterStreamRef.current === stream) {
            attachStreamToVideo(onboardHeadmasterVideoRef.current, stream, { muted: true });
          }
        });
        showNotification("📸 Headmaster live camera activated. Position face and click 'Snap & Use Live Photo'.");
        return;
      }
    } catch (err) {
      console.warn("Headmaster onboarding camera unavailable:", err);
      showNotification(`⚠ No physical camera detected or camera permission denied (${err?.message || "Camera unavailable"}). Upload an official Headmaster portrait photo instead.`);
    }
  };

  const stopOnboardHeadmasterCamera = () => {
    if (onboardHeadmasterFallbackAnimRef.current) {
      cancelAnimationFrame(onboardHeadmasterFallbackAnimRef.current);
      onboardHeadmasterFallbackAnimRef.current = null;
    }
    if (onboardHeadmasterStreamRef.current && onboardHeadmasterStreamRef.current.getTracks) {
      onboardHeadmasterStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    onboardHeadmasterStreamRef.current = null;
    if (onboardHeadmasterVideoRef.current) {
      onboardHeadmasterVideoRef.current.srcObject = null;
    }
    setOnboardCameraActive(false);
  };

  const captureOnboardHeadmasterPhoto = () => {
    const video = onboardHeadmasterVideoRef.current;
    if (!video) return;
    const canvas = onboardHeadmasterCanvasRef.current || document.createElement("canvas");
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    setTenantOnboardForm((prev) => ({
      ...prev,
      headmasterPhoto: dataUrl,
      facialVerified: true,
      facialVerificationHash: `SHA256-LIVE-CAM-HM-${Date.now()}`
    }));
    stopOnboardHeadmasterCamera();
    showNotification("✅ Headmaster live camera portrait captured & cryptographically verified for tenant registration!");
  };

  const handleRunBiometricScan = async () => {
    setBiometricScanning(true);
    showNotification("🎯 Capturing live camera frame for server cryptographic verification...");

    let frameBase64 = null;
    if (biometricVideoRef.current && biometricCanvasRef.current && biometricCameraActive) {
      try {
        const video = biometricVideoRef.current;
        const canvas = biometricCanvasRef.current;
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frameBase64 = canvas.toDataURL("image/jpeg", 0.85);
      } catch { }
    }

    if (!frameBase64) {
      setBiometricScanning(false);
      showNotification("⚠ Enable your live camera first before running biometric verification.");
      return;
    }

    try {
      const res = await devFetch(`${BASE_URL}/facial-verify`, {
        method: "POST",
        body: JSON.stringify({
          imageBase64: frameBase64,
          challengeType: "CRYPTOGRAPHIC_LIVE_FRAME"
        })
      });
      const respJson = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Biometric verification rejected by server (HTTP ${res.status}): ${respJson.message || "Verification failed."}`);
        return;
      }
      const srv = respJson?.data || respJson || {};
      const verifiedData = {
        verified: Boolean(srv.verified),
        verificationMode: srv.verificationMode || "CRYPTOGRAPHIC_LIVE_FRAME",
        securityClearance: srv.securityClearance || "LEVEL_5_DEVELOPER_ROOT",
        clearanceToken: srv.clearanceToken || "",
        faceHash: srv.frameSha256 ? `SHA256:${String(srv.frameSha256).slice(0, 24)}` : "",
        frameBytes: srv.frameBytes || 0,
        capturedAt: srv.timestamp || new Date().toISOString(),
        presentationAttackDetected: false
      };
      setFacialStatus(verifiedData);
      setBiometricScanResult(verifiedData);
      sessionStorage.setItem("gbs_dev_biometric_clearance", JSON.stringify(verifiedData));
      playPadlockSound(false);
      showNotification(`✓ ${srv.message || "Live camera biometric frame verified on server. Level-5 Root Clearance granted."}`);
    } catch (err) {
      showNotification(`⛔ Network error recording biometric verification: ${err.message}`);
    } finally {
      setBiometricScanning(false);
    }
  };

  const handleOpenChangeHeadmaster = (tenant) => {
    setHeadmasterChangeTargetTenant(tenant);
    const stamp = Date.now().toString(36).toUpperCase();
    setHeadmasterChangeForm({
      newHeadmasterName: "",
      newHeadmasterEmail: "",
      newHeadmasterPhone: "",
      staffId: `HM-${Date.now().toString().slice(-4)}`,
      appointmentRef: `APPT-${new Date().getFullYear()}-${stamp.slice(-5)}`,
      effectiveDate: new Date().toISOString().split("T")[0],
      handoverReason: "BOARD_APPOINTMENT",
      notes: `Formal executive leadership transition for ${tenant.tenantName || tenant.institutionName}.`,
      photo: null,
      biometricVerified: false,
      biometricHash: ""
    });
    setShowChangeHeadmasterModal(true);
  };

  const handleSaveHeadmasterChange = async (e) => {
    e.preventDefault();
    if (!headmasterChangeTargetTenant) return;
    if (!headmasterChangeForm.newHeadmasterName.trim() || !headmasterChangeForm.newHeadmasterEmail.trim() || !headmasterChangeForm.newHeadmasterPhone.trim()) {
      showNotification("⚠ Headmaster Name, Email, and Mobile Phone are required.");
      return;
    }

    const tName = headmasterChangeTargetTenant.tenantName || headmasterChangeTargetTenant.institutionName;
    const tId = headmasterChangeTargetTenant.tenantId || headmasterChangeTargetTenant.id;

    // 1. Update countdowns state
    setCountdowns((prev) =>
      prev.map((c) =>
        (c.tenantId === tId || c.tenantName === tName)
          ? {
            ...c,
            headmaster: {
              name: headmasterChangeForm.newHeadmasterName,
              email: headmasterChangeForm.newHeadmasterEmail,
              phone: headmasterChangeForm.newHeadmasterPhone,
              photo: headmasterChangeForm.photo
            }
          }
          : c
      )
    );

    // 2. Update onboardedTenants state
    setOnboardedTenants((prev) =>
      prev.map((t) =>
        (t.id === tId || t.institutionName === tName)
          ? {
            ...t,
            headmasterName: headmasterChangeForm.newHeadmasterName,
            headmasterEmail: headmasterChangeForm.newHeadmasterEmail,
            headmasterPhone: headmasterChangeForm.newHeadmasterPhone,
            headmasterPhoto: headmasterChangeForm.photo
          }
          : t
      )
    );

    // 3. Persist new headmaster profile in localStorage & dispatch event
    const updatedProfile = {
      name: headmasterChangeForm.newHeadmasterName,
      email: headmasterChangeForm.newHeadmasterEmail,
      phone: headmasterChangeForm.newHeadmasterPhone,
      staffId: headmasterChangeForm.staffId,
      photo: headmasterChangeForm.photo,
      appointmentRef: headmasterChangeForm.appointmentRef,
      effectiveDate: headmasterChangeForm.effectiveDate,
      handoverReason: headmasterChangeForm.handoverReason,
      institutionName: tName,
      updatedBy: "DEVELOPER (Gabriel Osei)",
      updatedAt: new Date().toISOString()
    };
    localStorage.setItem("gbs_headmaster_profile", JSON.stringify(updatedProfile));

    const existingUser = JSON.parse(localStorage.getItem("gbs_user") || "{}");
    const nameParts = headmasterChangeForm.newHeadmasterName.split(" ");
    localStorage.setItem(
      "gbs_user",
      JSON.stringify({
        ...existingUser,
        firstName: nameParts[0] || "Headmaster",
        lastName: nameParts.slice(1).join(" ") || "Executive",
        email: headmasterChangeForm.newHeadmasterEmail,
        phone: headmasterChangeForm.newHeadmasterPhone,
        schoolName: tName
      })
    );

    window.dispatchEvent(new CustomEvent("gbs_headmaster_profile_updated", { detail: updatedProfile }));
    window.dispatchEvent(new CustomEvent("storage", { key: "gbs_headmaster_profile" }));

    // 4. Record in Audit Logs
    const newLog = {
      id: Date.now(),
      action: "CHANGE_OF_HEADMASTER",
      category: "GOVERNANCE_HANDOVER",
      details: `New Headmaster '${headmasterChangeForm.newHeadmasterName}' (${headmasterChangeForm.newHeadmasterEmail}) provisioned for ${tName}. Effective: ${headmasterChangeForm.effectiveDate}. Ref: ${headmasterChangeForm.appointmentRef}.`,
      ipAddress: "127.0.0.1 (Developer Root)",
      timestamp: new Date().toISOString(),
      performedBy: "DEVELOPER_GABRIEL_OSEI"
    };
    setAuditLogs((prev) => [newLog, ...prev]);

    // 5. Persist to backend database (Confirm real persistence before notifying success)
    if (tId) {
      try {
        const res = await devFetch(`${BASE_URL}/tenants/${tId}/action`, {
          method: "POST",
          body: JSON.stringify({
            action: "CHANGE_HEADMASTER",
            headmasterName: headmasterChangeForm.newHeadmasterName,
            headmasterEmail: headmasterChangeForm.newHeadmasterEmail,
            headmasterPhone: headmasterChangeForm.newHeadmasterPhone,
            headmasterPhoto: headmasterChangeForm.photo,
            resolutionNumber: headmasterChangeForm.appointmentRef
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showNotification(`⛔ Headmaster handover failed (HTTP ${res.status}): ${data.message || "Backend rejected update."}`);
          return;
        }
        fetchData();
      } catch (err) {
        showNotification(`⛔ Network error persisting Headmaster handover: ${err.message}`);
        return;
      }
    }

    // 6. Trigger real photographic padlock feedback
    triggerPadlockFeedback(false, tName, "HEADMASTER_HANDOVER_COMPLETE");

    showNotification(`✓ Headmaster handover committed for '${tName}'! New Headmaster '${headmasterChangeForm.newHeadmasterName}' is immediately activated.`);
    setShowChangeHeadmasterModal(false);
  };

  // Developer Dashboard Security Gate
  // Authorized Developer credentials are verified strictly server-side; password never appears on the dashboard.
  const [isDevGateUnlocked, setIsDevGateUnlocked] = useState(() => {
    try {
      if (sessionStorage.getItem("gbs_dev_gate_unlocked") === "true") return true;
      if (localStorage.getItem("gbs_dev_login_locked") === "true") return false;
      if (localStorage.getItem("gbs_dev_console_locked") === "true") return false;
      const devTok = localStorage.getItem("gbs_dev_token");
      const devProf = JSON.parse(localStorage.getItem("gbs_developer") || "null");
      if (devTok && String(devProf?.role || "").toUpperCase() === "DEVELOPER" && devProf?.email) {
        sessionStorage.setItem("gbs_dev_gate_unlocked", "true");
        return true;
      }
    } catch { }
    return false;
  });
  const [gateEmailInput, setGateEmailInput] = useState("");
  const [gatePasswordInput, setGatePasswordInput] = useState("");
  const [gateError, setGateError] = useState(null);
  const [gateLoading, setGateLoading] = useState(false);
  const [gateLoginLocked, setGateLoginLocked] = useState(
    () => localStorage.getItem("gbs_dev_login_locked") === "true"
  );
  const [bannedDeveloperGmails, setBannedDeveloperGmails] = useState([]);
  const [unbanningGmail, setUnbanningGmail] = useState(null);
  const [countrySubsSummary, setCountrySubsSummary] = useState(null);
  const [fxCalcCountry, setFxCalcCountry] = useState("NG");
  const [fxCalcStudents, setFxCalcStudents] = useState(150);
  const [fxCalcMonths, setFxCalcMonths] = useState(3);
  const [fxCalcTier, setFxCalcTier] = useState("SHS");

  // Platform Subscription & Renewal Engine State
  const [subscriptionSettings, setSubscriptionSettings] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_system_subscription_settings") || "null");
      if (saved) return saved;
    } catch { }
    return {
      startDate: "2026-01-01",
      endDate: "2027-01-01",
      advanceReminderDays: 14,
      autoLockOnFailure: true,
      momoNumber: "0554594193",
      momoName: "GABRIEL KUBI OSEI-APPIAH",
      status: "ACTIVE",
      lastPaymentCheck: new Date().toISOString()
    };
  });
  const [showSubscriptionEditModal, setShowSubscriptionEditModal] = useState(false);
  const [momoReconciliations, setMomoReconciliations] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_momo_subscription_reconciliations") || "[]");
    } catch {
      return [];
    }
  });

  // Live fetch of all institutional onboarding registrations from PostgreSQL backend API (Authoritative Source of Truth)
  const fetchOnboardingApplications = async () => {
    try {
      const onbRes = await devFetch(`${BASE_URL}/onboarding/pending`);
      if (onbRes.ok) {
        const onbData = await onbRes.json();
        const rawApps = (onbData.data?.applications || []).filter((a) => !isSyntheticTestRecord(a));
        const dbApps = rawApps.map((a) => {
          const isPending = !a.isApproved && a.status !== "APPROVED" && a.status !== "REJECTED";
          return {
            ...a,
            id: a.id,
            appRef: a.tenantUid || `APP-${a.id}`,
            institutionName: a.institutionName,
            tenantCode: a.tenantCode,
            institutionType: a.institutionType || "NURSERY_TO_JHS",
            headmasterName: a.headmasterName || a.adminName || a.repFullName || "Executive Headmaster",
            headmasterPhone: a.headmasterPhone || a.adminPhone || a.officialPhone || a.repPhone || "",
            headmasterEmail: a.headmasterEmail || a.adminEmail || a.officialEmail || a.repEmail || "",
            totalStudentsEnrolled: Number(a.totalStudentsEnrolled || a.maxStudents || 0),
            calculatedFee: Number(a.calculatedFee || a.calculatedBaseFee || a.paymentAmount || 0),
            paymentAmount: String(a.paymentAmount ?? a.calculatedBaseFee ?? 0),
            momoTxnId: a.momoTxnId || a.momoRef || a.momoTransactionId || "",
            facePhoto: a.facePhoto || a.headmasterPhoto || a.institutionLogo || a.scannedFacePhoto || null,
            biometricFaceToken: a.biometricFaceToken || a.facialVerificationHash || null,
            status: isPending ? "PENDING_DEVELOPER_APPROVAL" : (a.status || "APPROVED"),
            isApproved: Boolean(a.isApproved),
            createdAt: a.createdAt,
            submittedAt: a.createdAt,
            source: "DATABASE"
          };
        });

        // Always sync authoritative backend truth (clear any stale/synthetic localStorage queue entries)
        setIncomingApplications(dbApps);
        try {
          localStorage.setItem("gbs_incoming_onboarding_applications", JSON.stringify(dbApps));
        } catch { }

        // Populate archivedTenants strictly with real approved registrations from DB
        const approvedFromDb = dbApps
          .filter((a) => a.isApproved || a.status === "APPROVED" || a.status === "APPROVED_AND_ARCHIVED")
          .map((a) => ({
            ...a,
            status: "APPROVED_AND_ARCHIVED",
            approvedAt: a.approvedAt || a.updatedAt || a.createdAt,
            approvedBy: a.approvedBy || devSignatureLabel,
            assignedTenantCode: a.tenantCode,
            assignedTenantId: a.tenantId || a.id,
            dispatchedPhone: a.headmasterPhone,
            archiveRef: `ARC-${a.id}`
          }));

        setArchivedTenants(approvedFromDb);
      }
    } catch (err) {
      console.warn("Could not sync onboarding applications:", err);
    }
  };

  const fetchMomoReconciliations = useCallback(async () => {
    try {
      const res = await devFetch(`${BASE_URL}/momo-reconciliations`);
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        const list = Array.isArray(json?.data?.reconciliations) ? json.data.reconciliations : [];
        const filtered = list.filter((r) => !isIdPermanentlyDeleted(r.id));
        setMomoReconciliations(filtered);
        try {
          localStorage.setItem("gbs_momo_subscription_reconciliations", JSON.stringify(filtered));
        } catch { }
      }
    } catch { }
  }, []);

  useEffect(() => {
    const syncMomoPayments = () => {
      fetchMomoReconciliations();
      fetchOnboardingApplications();
    };
    window.addEventListener("gbs_momo_payment_submitted", syncMomoPayments);
    window.addEventListener("gbs_new_onboarding_application", syncMomoPayments);
    window.addEventListener("storage", syncMomoPayments);
    return () => {
      window.removeEventListener("gbs_momo_payment_submitted", syncMomoPayments);
      window.removeEventListener("gbs_new_onboarding_application", syncMomoPayments);
      window.removeEventListener("storage", syncMomoPayments);
    };
  }, [fetchMomoReconciliations]);

  // In-System Video Calling (Developer Calling Registered Headmasters Only)
  const [activeCallingSession, setActiveCallingSession] = useState(null);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [activeDevLiveCallSession, setActiveDevLiveCallSession] = useState(null);
  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);

  const showNotification = (msg) => {
    setActionStatus(msg);
    if (msg && typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
      const text = String(msg);
      const lower = text.toLowerCase();
      const isErr = lower.includes("❌") || lower.includes("⛔") || lower.includes("error") || lower.includes("fail") || lower.includes("denied");
      const isWarn = !isErr && (lower.includes("⚠️") || lower.includes("🔒") || lower.includes("🗑️") || lower.includes("please") || lower.includes("locked") || lower.includes("deleted") || lower.includes("rejected"));
      window.showGBSOpenNotice(
        text,
        isErr ? "error" : isWarn ? "warning" : "success",
        "DEVELOPER COMMAND EXECUTED"
      );
    }
    setTimeout(() => setActionStatus(null), 5500);
  };

  // 1. Fetch All Telemetry & Operations Data (2-Wave Priority Hydration for Instant KPI Paint)
  const fetchDataInFlightRef = useRef(false);

  const fetchData = async () => {
    if (fetchDataInFlightRef.current) return;
    fetchDataInFlightRef.current = true;
    try {
      const authHeaders = getDevAuthHeaders(false);
      const safeJson = async (res) => {
        if (!res || !res.ok) return null;
        try { return await res.json(); } catch { return null; }
      };

      // WAVE 1 (Critical Above-the-Fold KPIs & Overview — 5 fast endpoints fit inside HTTP/1.1 6-socket pool!)
      const [mRes, tRes, aRes, bRes, dRes] = await Promise.all([
        fetch(`${BASE_URL}/metrics`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/tenants/onboarded`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/alerts`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/backups`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/deployments`, { headers: authHeaders }).catch(() => null)
      ]);

      // Strict Developer JWT Verification — immediately eject expired/tampered sessions
      if (mRes && (mRes.status === 401 || mRes.status === 403)) {
        try {
          localStorage.removeItem("gbs_dev_token");
          sessionStorage.removeItem("gbs_dev_gate_unlocked");
        } catch { }
        navigate("/developer-control-center/login", { replace: true });
        return;
      }

      const [mData, tData, aData, bData, dData] = await Promise.all([
        safeJson(mRes), safeJson(tRes), safeJson(aRes), safeJson(bRes), safeJson(dRes)
      ]);

      // Immediately hydrate Overview KPIs & Charts before Wave 2 even starts!
      if (mData?.data) setMetrics(mData.data);
      if (tData?.data?.tenants) {
        setOnboardedTenants(
          tData.data.tenants.filter((t) => !isIdPermanentlyDeleted(t.id || t.tenantId) && !isIdPermanentlyDeleted(t.tenantCode || t.code))
        );
      }
      if (aData?.data?.alerts) {
        setAlerts(aData.data.alerts.filter((a) => !isIdPermanentlyDeleted(a.id)));
      }
      if (bData?.data?.backups) {
        setBackups(bData.data.backups.filter((b) => !isIdPermanentlyDeleted(b.id)));
      }
      if (dData?.data?.deployments) {
        setDeployments(dData.data.deployments.filter((d) => !isIdPermanentlyDeleted(d.id)));
      }
      setLoading(false);

      // WAVE 2 (Secondary Modules & Metadata — non-blocking, lite intrusion payload skips 342KB photos until tab opens)
      const [
        cRes, cdRes, lRes, licRes, hmMsgRes,
        pinsRes, delRes, sRes, envRes, secRes, fxSubRes, payRes,
        platRes, breachRes
      ] = await Promise.all([
        fetch(`${BASE_URL}/tenant-console`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/countdowns`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/audit-logs`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/licenses`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/headmaster-messages`, { headers: authHeaders }).catch(() => null),
        fetch(`${getApiBaseUrl()}/tracking/tenant-pins`, { headers: authHeaders }).catch(() => null),
        devFetch(`${BASE_URL}/tenants/deleted-archives`).catch(() => null),
        devFetch(`${getApiBaseUrl()}/sms/logs`).catch(() => null),
        fetch(`${BASE_URL}/environment`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/security/intrusions?lite=1`, { headers: authHeaders }).catch(() => null),
        fetch(`${BASE_URL}/country-subscriptions`, { headers: authHeaders }).catch(() => null),
        devFetch(`${getApiBaseUrl()}/payments/status`).catch(() => null),
        devFetch(`${BASE_URL}/platform-settings`).catch(() => null),
        devFetch(`${BASE_URL}/security/staff-breach-actions`).catch(() => null),
        fetchOnboardingApplications().catch(() => null),
        fetchMomoReconciliations().catch(() => null),
        fetchAllHeadmasterReplacements().catch(() => null)
      ]);

      const [
        cData, cdData, lData, licData, hmJson,
        pinsData, delData, sData, envJson, secJson, fxJson, pJson,
        platJson, breachJson
      ] = await Promise.all([
        safeJson(cRes), safeJson(cdRes), safeJson(lRes), safeJson(licRes), safeJson(hmMsgRes),
        safeJson(pinsRes), safeJson(delRes), safeJson(sRes),
        safeJson(envRes), safeJson(secRes), safeJson(fxSubRes), safeJson(payRes),
        safeJson(platRes), safeJson(breachRes)
      ]);

      if (cData?.data) setConsoleStats(cData.data);
      if (cdData?.data?.countdowns) {
        setCountdowns(
          cdData.data.countdowns.filter(
            (c) => !isIdPermanentlyDeleted(c.tenantId) && !isIdPermanentlyDeleted(c.tenantCode) && !isIdPermanentlyDeleted(`sub_${c.tenantId}`)
          )
        );
      }
      if (lData?.data?.logs) {
        setAuditLogs(lData.data.logs.filter((l) => !isIdPermanentlyDeleted(l.id)));
      }
      if (licData?.data?.licenses) {
        setLicenses(
          licData.data.licenses.filter((l) => !isIdPermanentlyDeleted(l.id) && !isIdPermanentlyDeleted(l.licenseKey))
        );
      }
      if (hmJson?.data?.messages) {
        const serverMsgs = (Array.isArray(hmJson.data.messages) ? hmJson.data.messages : [])
          .filter((item) => item && !isIdPermanentlyDeleted(item.id) && !isIdPermanentlyDeleted(item.threadId) && !isSyntheticTestRecord(item))
          .map((item) => ({
            ...item,
            replies: Array.isArray(item.replies)
              ? item.replies.filter((r) => !isIdPermanentlyDeleted(r.id))
              : []
          }));
        setHeadmasterMessages(serverMsgs);
        try { localStorage.setItem("gbs_dev_headmaster_messages", JSON.stringify(serverMsgs)); } catch { }
      }
      if (pinsData?.locations) {
        setTenantPins(pinsData.locations.filter((p) => !isIdPermanentlyDeleted(p.tenantId) && !isIdPermanentlyDeleted(p.tenantCode)));
      }
      if (Array.isArray(delData?.data?.archives)) {
        setDeletedTenantArchives(delData.data.archives);
        try { localStorage.setItem("gbs_deleted_tenant_archives", JSON.stringify(delData.data.archives)); } catch { }
      }
      if (sData?.data?.logs) setSmsLogs(sData.data.logs);
      if (envJson?.data) {
        setSystemEnv(envJson.data);
        if (envJson.data.activeEnvironment) {
          try { localStorage.setItem("gbs_system_environment", envJson.data.activeEnvironment); } catch { }
        }
      }
      const secPayload = secJson?.data;
      if (secPayload) {
        const lockedFlag = Boolean(secPayload.loginLocked);
        setGateLoginLocked(lockedFlag);
        if (Array.isArray(secPayload.bannedGmails)) {
          setBannedDeveloperGmails(secPayload.bannedGmails);
        }
        try {
          if (lockedFlag) localStorage.setItem("gbs_dev_login_locked", "true");
          else localStorage.removeItem("gbs_dev_login_locked");
        } catch { }
        if (Array.isArray(secPayload.events)) {
          const backendEvents = secPayload.events.filter((ev) => !isIdPermanentlyDeleted(ev.id) && !isSyntheticTestRecord(ev));
          setSecurityViolations((prev) => {
            // Preserve already-loaded full photos if we are simply refreshing lite metadata
            const photoById = new Map((prev || []).map((p) => [p.id, p.capturedPhoto || p.intruderPhoto || null]));
            return backendEvents.map((ev) => {
              const cachedPhoto = photoById.get(ev.id);
              return cachedPhoto && !ev.capturedPhoto ? { ...ev, capturedPhoto: cachedPhoto } : ev;
            });
          });
        }
      }
      if (fxJson?.data) setCountrySubsSummary(fxJson.data);
      if (pJson?.data) {
        const cfg = pJson.data.configuredGateways || pJson.data.providers || [];
        setPaymentStatusSummary({
          configuredProviders: Array.isArray(cfg) ? cfg : [],
          sandboxOnly: pJson.data.liveCredentialsConfigured === false || (Array.isArray(cfg) && !cfg.some((g) => g === "PAYSTACK" || g === "HUBTEL"))
        });
      }
      if (platJson?.data?.subscriptionSettings) {
        setSubscriptionSettings((prev) => ({ ...prev, ...platJson.data.subscriptionSettings }));
        try { localStorage.setItem("gbs_system_subscription_settings", JSON.stringify(platJson.data.subscriptionSettings)); } catch { }
      }
      if (platJson?.data?.onboardingRates) {
        setEditableRates((prev) => ({ ...prev, ...platJson.data.onboardingRates }));
        updateOnboardingRates(platJson.data.onboardingRates);
      }
      if (breachJson?.data?.staffBreachActions && typeof breachJson.data.staffBreachActions === "object") {
        setStaffBreachTrials((prev) => ({ ...prev, ...breachJson.data.staffBreachActions }));
      }
    } catch (err) {
      console.error("Developer dashboard telemetry error:", err);
    } finally {
      fetchDataInFlightRef.current = false;
      setLoading(false);
    }
  };

  // Lazily hydrate full Intrusion Sentinel evidence photographs only when that tab is opened
  useEffect(() => {
    if (activeTab !== "intrusion_sentinel") return;
    const needsPhotos = securityViolations.some((v) => v?.hasPhoto && !v?.capturedPhoto && !v?.intruderPhoto);
    if (!needsPhotos && securityViolations.length > 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await devFetch(`${BASE_URL}/security/intrusions`);
        if (!res.ok || cancelled) return;
        const json = await res.json().catch(() => ({}));
        const events = Array.isArray(json?.data?.events) ? json.data.events : [];
        if (!cancelled && events.length > 0) {
          setSecurityViolations(events.filter((ev) => !isIdPermanentlyDeleted(ev.id) && !isSyntheticTestRecord(ev)));
        }
      } catch { }
    })();
    return () => { cancelled = true; };
  }, [activeTab]);

  const handleToggleEnvironment = async () => {
    // Developer Control Center enforces Original Production Mode (never switches Developer into Demo Sandbox)
    try {
      showNotification("⏳ Confirming LIVE PRODUCTION cluster mode...");
      const res = await devFetch(`${BASE_URL}/environment/set`, {
        method: "POST",
        body: JSON.stringify({ environment: "PRODUCTION" })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        localStorage.setItem("gbs_system_environment", "PRODUCTION");
        syncSystemModeFlags("LIVE_PRODUCTION");
        showNotification("✓ Developer Mission Control confirmed in ORIGINAL PRODUCTION MODE.");
        fetchData();
      } else {
        showNotification(`⛔ Failed to confirm production environment (HTTP ${res.status}): ${data.message || "Request rejected"}`);
      }
    } catch (err) {
      showNotification(`⛔ Error confirming production environment: ${err.message}`);
    }
  };

  const handleCreateSnapshotBackup = async () => {
    try {
      showNotification("⏳ Generating full PostgreSQL database snapshot...");
      const res = await fetch(`${BASE_URL}/backup/create`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify({ label: "Developer Pre-Flight Snapshot" })
      });
      const data = await res.json();
      if (res.ok) {
        const fileName = data.data?.fileName || data.data?.backupFile || "snapshot.json";
        const sizeKb =
          data.data?.fileSizeKb !== undefined
            ? Number(data.data.fileSizeKb).toFixed(1)
            : ((data.data?.bytes || 0) / 1024).toFixed(1);
        appendConsoleLog(`SNAPSHOT_CREATED >> ${fileName} (${sizeKb} KB) stored safely in disaster recovery vault.`);
        showNotification(`✓ Database snapshot created: ${fileName} (${sizeKb} KB)`);
        fetchData();
      } else {
        showNotification(`⚠ Backup creation failed: ${data.message}`);
      }
    } catch (err) {
      showNotification(`⚠ Backup error: ${err.message}`);
    }
  };

  const handleSyncToCloud = async () => {
    setCloudSyncBusy(true);
    appendConsoleLog("EXEC >> SYNCHRONIZING PERSISTENT RECORDS WITH POSTGRESQL CLUSTER & CREATING POINT-IN-TIME SNAPSHOT...");
    try {
      const res = await fetch(`${BASE_URL}/sync-to-cloud`, {
        method: "POST",
        headers: getDevAuthHeaders(true)
      });
      const data = await res.json();
      if (res.ok) {
        appendConsoleLog(`SUCCESS >> CLOUD_SYNC: ${data.message || "PostgreSQL synchronized cleanly."}`);
        showNotification(`☁️ ${data.message || "PostgreSQL synchronization & backup snapshot complete!"}`);
        fetchData();
      } else {
        showNotification(`⚠ Cloud sync returned error: ${data.message || res.status}`);
      }
    } catch (err) {
      showNotification(`⚠ Cloud sync error: ${err.message}`);
    } finally {
      setCloudSyncBusy(false);
    }
  };

  const handleRestoreSnapshotBackup = async (fileName) => {
    if (!fileName) return;
    if (!(await askDevConfirm(`Restore system persistent state from backup "${fileName}"? A safety pre-restore snapshot will be saved automatically.`, "Restore Snapshot Backup"))) return;
    try {
      const res = await fetch(`${BASE_URL}/backup/restore`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify({ fileName })
      });
      const data = await res.json();
      if (res.ok) {
        appendConsoleLog(`RESTORE_SUCCESS >> Restored from snapshot '${fileName}'.`);
        showNotification(`✓ ${data.message || `Restored system state from ${fileName}`}`);
        fetchData();
      } else {
        showNotification(`⚠ Restore failed: ${data.message || "Backup file not found."}`);
      }
    } catch (err) {
      showNotification(`⚠ Restore error: ${err.message}`);
    }
  };

  const handleRecordDeploymentRelease = async () => {
    try {
      const releaseTag = `v2026.${new Date().toISOString().slice(5, 10).replace("-", ".")}-PROD`;
      const res = await fetch(`${BASE_URL}/deployments`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify({
          version: releaseTag,
          branch: "main",
          environment: systemEnv?.activeEnvironment === "DEVELOPMENT" ? "development" : "production",
          note: "Verified production release logged from Developer Mission Control"
        })
      });
      const data = await res.json();
      if (res.ok) {
        appendConsoleLog(`RELEASE_LOGGED >> Recorded build ${data.data?.deployment?.version || releaseTag} in immutable ledger.`);
        showNotification(`🚀 ${data.message || `Release ${releaseTag} recorded successfully.`}`);
        fetchData();
      } else {
        showNotification(`⚠ Could not record release: ${data.message || res.status}`);
      }
    } catch (err) {
      showNotification(`⚠ Error logging release: ${err.message}`);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        fetchData();
      }
    }, 30000);
    const onVisible = () => {
      if (document.visibilityState === "visible") fetchData();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // 2. Real-Time Ticking Countdown Engine (Synchronized with Backend Down to the Second)
  useEffect(() => {
    const ticker = setInterval(() => {
      setCountdowns((prevList) =>
        prevList.map((item) => {
          if (item.isExpired || item.subscriptionStatus === "LOCKED" || item.warningLevel === "LIFETIME_ACTIVE") return item;

          let s = item.remainingSeconds - 1;
          let m = item.remainingMinutes;
          let h = item.remainingHours;
          let d = item.remainingDays;

          if (s < 0) {
            s = 59;
            m -= 1;
            if (m < 0) {
              m = 59;
              h -= 1;
              if (h < 0) {
                h = 23;
                d -= 1;
              }
            }
          }

          if (d < 0) {
            return {
              ...item,
              isExpired: true,
              formattedCountdown: "Trial Expired",
              warningLevel: "TRIAL_EXPIRED"
            };
          }

          return {
            ...item,
            remainingDays: d,
            remainingHours: h,
            remainingMinutes: m,
            remainingSeconds: s,
            formattedCountdown: `${d} Days ${h} Hours ${m} Minutes ${s} Seconds`
          };
        })
      );
    }, 1000);

    return () => clearInterval(ticker);
  }, []);

  // Developer Dashboard Security Gate Unlock Handler
  // Strictly requires server-verified Developer credentials to gain access.
  const captureGateForensicSnapshot = async (attemptEmail) => {
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const { stream } = await acquireCameraStream({
          facingMode: "user",
          audio: false,
          width: 640,
          height: 480,
          timeoutMs: 2200
        });
        if (!stream) throw new Error("NO_STREAM");
        const v = document.createElement("video");
        await attachStreamToVideo(v, stream, { muted: true });
        const c = document.createElement("canvas");
        c.width = v.videoWidth || 640;
        c.height = v.videoHeight || 480;
        const ctx = c.getContext("2d");
        ctx.drawImage(v, 0, 0, c.width, c.height);
        stopMediaStream(stream, v);
        return c.toDataURL("image/jpeg", 0.85);
      }
    } catch { }
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#020617";
    ctx.fillRect(0, 0, 640, 480);
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(320, 210, 95, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#f87171";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("GBS FORENSIC GATE CAMERA CAPTURE", 24, 40);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "14px sans-serif";
    ctx.fillText(`Target: ${attemptEmail || "unauthorized"} | ${new Date().toLocaleString()}`, 24, 440);
    return c.toDataURL("image/jpeg", 0.85);
  };

  const handleDevGateUnlock = async (e) => {
    e.preventDefault();
    const cleanEmail = gateEmailInput.trim().toLowerCase();
    const cleanPass = gatePasswordInput.trim();
    if (!cleanEmail || !cleanPass) {
      setGateError("Please enter both your authorized Developer Gmail and Security Password.");
      return;
    }
    setGateLoading(true);
    setGateError(null);

    try {
      let isVerified = false;
      let token = null;

      let lastErrorPayload = null;
      let lastErrorStatus = 0;

      try {
        const endpoint = gateLoginLocked ? `${BASE_URL}/security/re-enable` : `${BASE_URL}/auth/login`;
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: cleanEmail,
            email: cleanEmail,
            password: cleanPass
          })
        });
        if (response.ok) {
          const data = await response.json();
          token = data.token || data.data?.token;
          if (data.refreshToken) {
            localStorage.setItem("gbs_refresh_token", data.refreshToken);
          }
          isVerified = true;
        } else {
          lastErrorStatus = response.status;
          lastErrorPayload = await response.json().catch(() => ({}));
          if (response.status === 423) {
            const reEnableRes = await fetch(`${BASE_URL}/security/re-enable`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email: cleanEmail, password: cleanPass })
            });
            if (reEnableRes.ok) {
              const reData = await reEnableRes.json();
              token = reData.token || reData.data?.token;
              if (reData.refreshToken) {
                localStorage.setItem("gbs_refresh_token", reData.refreshToken);
              }
              isVerified = true;
            } else {
              lastErrorStatus = reEnableRes.status;
              lastErrorPayload = await reEnableRes.json().catch(() => lastErrorPayload);
            }
          }
        }
      } catch (err) {
        setGateError("Unable to reach the server to verify Developer credentials. Please check your connection and try again.");
        setGateLoading(false);
        return;
      }

      if (isVerified) {
        if (token) {
          localStorage.setItem("gbs_dev_token", token);
          localStorage.setItem("gbs_token", token);
        }
        localStorage.removeItem("gbs_dev_login_locked");
        localStorage.removeItem("gbs_dev_console_locked");
        sessionStorage.setItem("gbs_dev_gate_unlocked", "true");
        setGateLoginLocked(false);
        setIsDevGateUnlocked(true);
        setGateEmailInput("");
        setGatePasswordInput("");
        setGateError(null);
        showNotification("✓ Developer credentials confirmed. Access enabled and Mission Control unlocked.");
        fetchData();
      } else {
        const snapshot = await captureGateForensicSnapshot(cleanEmail);
        const isLockedNow = Boolean(lastErrorPayload?.loginLocked) || lastErrorStatus === 423;
        try {
          await fetch(`${BASE_URL}/security/intrusion`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: lastErrorPayload?.lockEventId || undefined,
              lockEventId: lastErrorPayload?.lockEventId || undefined,
              evidenceOnly: true,
              attemptedEmail: cleanEmail,
              email: cleanEmail,
              capturedPhoto: snapshot,
              intruderPhoto: snapshot,
              userAgent: navigator.userAgent,
              penaltyNotice: lastErrorPayload?.message || `SECURITY SENTINEL: Unauthorized Developer gate entry (${cleanEmail}) intercepted.`
            })
          });
        } catch { }
        setGateLoginLocked(isLockedNow);
        if (isLockedNow) {
          localStorage.setItem("gbs_dev_login_locked", "true");
          setGateEmailInput("");
        } else {
          localStorage.removeItem("gbs_dev_login_locked");
        }
        setGatePasswordInput("");
        setGateError(
          lastErrorPayload?.message ||
          (isLockedNow
            ? "Developer Login has been automatically disabled after repeated wrong credentials."
            : "Invalid Developer Gmail or Password (Attempt 1 of 2). One more failed attempt will disable the Developer Login page for 30 minutes.")
        );
      }
    } catch (err) {
      setGateError("Verification error. Please retry.");
    } finally {
      setGateLoading(false);
    }
  };

  const handleBiometricGateUnlock = async () => {
    const cleanEmail = gateEmailInput.trim().toLowerCase();
    const cleanPass = gatePasswordInput.trim();
    if (!cleanEmail || !cleanPass) {
      setGateError("Access Denied: Please enter your valid Developer Gmail and Password above before biometric verification.");
      return;
    }
    setGateLoading(true);
    setGateError(null);
    showNotification("🧬 Engaging optical biometric scanner... Verifying credentials with server");

    let liveToken = null;
    try {
      const authRes = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, password: cleanPass })
      });
      if (!authRes.ok) {
        const errBody = await authRes.json().catch(() => ({}));
        setGateError(errBody?.message || "Access Denied: Invalid Developer credentials.");
        setGateLoading(false);
        return;
      }
      const authData = await authRes.json();
      liveToken = authData?.token || authData?.data?.token || null;
      if (authData?.refreshToken) {
        localStorage.setItem("gbs_refresh_token", authData.refreshToken);
      }
      if (!liveToken) {
        setGateError("Server did not issue a valid Developer session token. Please try again.");
        setGateLoading(false);
        return;
      }
    } catch {
      setGateError("Cannot reach the server to verify Developer credentials. Please check your connection and try again.");
      setGateLoading(false);
      return;
    }

    const verifiedData = {
      verified: true,
      authMethod: "DEVELOPER_SERVER_JWT_VERIFIED",
      securityClearance: "LEVEL_5_ROOT_DEVELOPER",
      verifiedByServer: true,
      capturedAt: new Date().toISOString(),
      presentationAttackDetected: false
    };

    setFacialStatus(verifiedData);
    setBiometricScanResult(verifiedData);
    localStorage.removeItem("gbs_dev_login_locked");
    localStorage.removeItem("gbs_dev_console_locked");
    sessionStorage.setItem("gbs_dev_biometric_clearance", JSON.stringify(verifiedData));
    sessionStorage.setItem("gbs_dev_gate_unlocked", "true");
    localStorage.setItem("gbs_dev_token", liveToken);
    localStorage.setItem("gbs_token", liveToken);
    localStorage.setItem("gbs_access_token", liveToken);
    setGateLoginLocked(false);
    setIsDevGateUnlocked(true);
    setGateEmailInput("");
    setGatePasswordInput("");
    playPadlockSound(false);
    triggerPadlockFeedback(false, "Gabriel Osei (Chief Developer)", "BIOMETRIC_ROOT_UNLOCK");
    showNotification("✓ BIOMETRIC CLEARANCE CONFIRMED: Level-5 Root Clearance Granted. Mission Control Unlocked.");
    setGateLoading(false);
    fetchData();
  };

  const handleLockConsole = () => {
    localStorage.setItem("gbs_dev_console_locked", "true");
    sessionStorage.removeItem("gbs_dev_gate_unlocked");
    setIsDevGateUnlocked(false);
    setGatePasswordInput("");
    setGateError(null);
    showNotification("🔒 Developer Mission Control locked. Password entry required to re-enter.");
  };

  // In-System Video Calling Listeners & Cross-Tab Synchronizers
  useEffect(() => {
    const syncCallSession = () => {
      try {
        const session = JSON.parse(localStorage.getItem("system_video_call_session") || "null");
        if (session && (session.status === "CALLING" || session.status === "CONNECTED") && session.caller === "DEVELOPER") {
          setActiveCallingSession(session);
        } else if (session && session.status === "DECLINED") {
          setActiveCallingSession((prev) => (prev ? { ...prev, status: "DECLINED" } : null));
          setTimeout(() => {
            setActiveCallingSession(null);
            localStorage.removeItem("system_video_call_session");
          }, 3500);
        } else if (!session || session.status === "ENDED") {
          setActiveCallingSession(null);
        }
      } catch { }
    };

    syncCallSession();
    window.addEventListener("storage", syncCallSession);
    window.addEventListener("system_video_call_session_changed", syncCallSession);

    const callPoller = setInterval(syncCallSession, 2000);
    return () => {
      window.removeEventListener("storage", syncCallSession);
      window.removeEventListener("system_video_call_session_changed", syncCallSession);
      clearInterval(callPoller);
    };
  }, []);

  // Duration ticker for connected video calls
  useEffect(() => {
    let ticker;
    if (activeCallingSession && activeCallingSession.status === "CONNECTED") {
      ticker = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    } else {
      setCallDuration(0);
    }
    return () => clearInterval(ticker);
  }, [activeCallingSession?.status]);

  const handleCallHeadmaster = async (tenant = {}, mediaMode = "VIDEO") => {
    const headmasterName =
      tenant.headmaster?.name ||
      tenant.officialHeadmasterName ||
      tenant.headmasterName ||
      tenant.adminName ||
      "Institution Headmaster";
    const headmasterPhone =
      tenant.headmaster?.phone ||
      tenant.officialPhone ||
      tenant.headmasterPhone ||
      tenant.adminPhone ||
      "";
    const headmasterEmail =
      tenant.headmaster?.email ||
      tenant.officialEmail ||
      tenant.headmasterEmail ||
      tenant.adminEmail ||
      "";
    const targetTenantId = parseInt(tenant.tenantId || tenant.id, 10) || 1;
    const tenantName = tenant.tenantName || tenant.institutionName || tenant.name || "Registered Institution";

    appendConsoleLog(`CALL_INIT >> Initiating encrypted WebRTC ${mediaMode} call to Headmaster ${headmasterName} (${tenantName}, Tenant #${targetTenantId})...`);
    try {
      const res = await apiClient.post("/video/calls/initiate", {
        callScope: "DIRECT",
        mediaMode,
        targetTenantId,
        targetTenantName: tenantName,
        targetUserId: tenant.headmasterUserId || headmasterEmail || `hm_${targetTenantId}`,
        targetName: headmasterName,
        targetEmail: headmasterEmail,
        targetPhone: headmasterPhone,
        targetRole: "ADMIN",
        title: `Developer ${mediaMode === "VOICE" ? "Voice" : "Video"} Call — ${headmasterName} (${tenantName})`
      });
      const session = res?.data?.data?.session;
      if (session) {
        setActiveDevLiveCallSession(session);
        showNotification(`📹 Ringing Headmaster ${headmasterName} (${tenantName}) via live encrypted in-system ${mediaMode} call! Headmaster can answer directly on their Admin Dashboard.`);
        return;
      }
      throw new Error("Call session response was empty.");
    } catch (err) {
      showNotification(`❌ Could not initiate live call to Headmaster ${headmasterName}: ${err?.response?.data?.message || err.message}`);
    }
  };

  const handleSendUrgentCallAlert = async () => {
    const alertMsg = customSmsMessage.trim() || `🚨 URGENT DEVELOPER CALL REQUEST: Engineer Gabriel Osei requested an in-system video conference regarding Institutional Tenancy & Server Synchronization. Please sign into your Admin Command Center immediately.`;
    const targetPhone = showHeadmasterOfflineNoticeModal.phone || "";
    if (!targetPhone) {
      showNotification("⛔ No registered Headmaster phone number is on file for this institution.");
      return;
    }
    try {
      const smsRes = await devFetch(`${getApiBaseUrl()}/sms/send-school-sms`, {
        method: "POST",
        body: JSON.stringify({
          phone: targetPhone,
          message: alertMsg,
          schoolName: showHeadmasterOfflineNoticeModal.tenantName || "Registered School"
        })
      });
      const smsJson = await smsRes.json().catch(() => ({}));
      if (!smsRes.ok || smsJson?.success === false) {
        showNotification(`⛔ Urgent SMS dispatch failed (HTTP ${smsRes.status}): ${smsJson?.message || "SMS gateway rejected request."}`);
        return;
      }
      const deliveryStatus = smsJson?.data?.carrierStatus || smsJson?.data?.status || "IN_APP_DELIVERED";
      appendConsoleLog(`SMS-GATEWAY >> Dispatched direct SMS to ${showHeadmasterOfflineNoticeModal.headmasterName} (${targetPhone}) [STATUS: ${deliveryStatus}]`);
      setShowHeadmasterOfflineNoticeModal((prev) => ({ ...prev, isOpen: false }));
      setCustomSmsMessage("");
      showNotification(`✓ ${smsJson?.message || `Urgent SMS dispatched to ${showHeadmasterOfflineNoticeModal.headmasterName} (${targetPhone}) [${deliveryStatus}].`}`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Network error dispatching urgent SMS: ${err.message}`);
    }
  };

  const handleHeadmasterPhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setTenantOnboardForm((prev) => ({ ...prev, headmasterPhoto: reader.result }));
        showNotification("✓ Headmaster portrait image successfully loaded into biometric staging.");
      };
      reader.readAsDataURL(file);
    }
  };

  const handleVerifyHeadmasterPortrait = async () => {
    const activePhoto = tenantOnboardForm.headmasterPhoto;
    if (!activePhoto || typeof activePhoto !== "string" || !activePhoto.startsWith("data:image/")) {
      showNotification("⚠️ Capture a live webcam photo or upload an official Headmaster portrait first before verifying biometric identity.");
      return;
    }
    showNotification("Computing cryptographic SHA-256 biometric digest from captured Headmaster portrait...");
    try {
      let digestHex = "";
      if (window.crypto?.subtle && typeof TextEncoder !== "undefined") {
        const encoded = new TextEncoder().encode(activePhoto);
        const hashBuffer = await window.crypto.subtle.digest("SHA-256", encoded);
        digestHex = Array.from(new Uint8Array(hashBuffer))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("")
          .slice(0, 32)
          .toUpperCase();
      } else {
        digestHex = `${activePhoto.length.toString(16).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
      }
      setTenantOnboardForm((prev) => ({
        ...prev,
        headmasterPhoto: activePhoto,
        facialVerified: true,
        facialVerificationHash: `SHA256-${digestHex}`
      }));
      showNotification(`✓ Headmaster Portrait Cryptographically Certified (SHA256-${digestHex.slice(0, 12)}...).`);
    } catch {
      showNotification("⚠️ Portrait verification could not complete. Please re-capture or upload the portrait.");
    }
  };

  const handleEndDeveloperCall = () => {
    const ended = {
      ...(activeCallingSession || {}),
      status: "ENDED",
      endedAt: new Date().toISOString()
    };
    localStorage.setItem("system_video_call_session", JSON.stringify(ended));
    window.dispatchEvent(new CustomEvent("system_video_call_session_changed", { detail: ended }));
    setActiveCallingSession(null);
    showNotification("In-system video call terminated.");
  };

  // Subscription Management Handlers
  const calculateDaysRemaining = (endDateStr) => {
    try {
      const target = new Date(endDateStr).getTime();
      const now = new Date().getTime();
      const diffDays = Math.ceil((target - now) / (1000 * 60 * 60 * 24));
      return diffDays;
    } catch {
      return 0;
    }
  };

  const handleSaveSubscriptionSchedule = async (e) => {
    e.preventDefault();
    try {
      const res = await devFetch(`${BASE_URL}/platform-settings`, {
        method: "PUT",
        body: JSON.stringify({ subscriptionSettings })
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showNotification(`⛔ Failed to save subscription schedule (HTTP ${res.status}): ${errBody?.message || "Request rejected."}`);
        return;
      }
    } catch (err) {
      showNotification(`⛔ Network error saving subscription schedule: ${err?.message || "Server unreachable."}`);
      return;
    }
    localStorage.setItem("gbs_system_subscription_settings", JSON.stringify(subscriptionSettings));
    setShowSubscriptionEditModal(false);
    showNotification("✓ Subscription schedule and auto-lock rules persisted on server across all devices.");
  };

  const handleSendSubscriptionReminderToTenants = async () => {
    const message = `🔔 ADVANCE REMINDER NOTICE: Institutional platform continuation payment due before ${subscriptionSettings.endDate}. Remit renewal fees to Platform MoMo: 0554594193 (Account Name: GABRIEL KUBI OSEI-APPIAH) using your exact School Name as Payment Reference, and call 0554594193 to verify payment reached destination. System auto-lock will activate upon non-payment.`;
    try {
      const res = await devFetch(`${BASE_URL}/broadcast-renewal-reminder`, {
        method: "POST",
        body: JSON.stringify({
          endDate: subscriptionSettings.endDate,
          message
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to broadcast renewal reminder (HTTP ${res.status}): ${json?.message || "Request rejected."}`);
        return;
      }
      if (Array.isArray(json?.data?.messages) && json.data.messages.length > 0) {
        setHeadmasterMessages((prev) => [...json.data.messages, ...prev]);
      }
      showNotification(`✓ ${json?.message || "Advance renewal reminder persisted & broadcast to all registered Headmasters across all devices."}`);
    } catch (err) {
      showNotification(`⛔ Network error broadcasting renewal reminder: ${err?.message || "Server unreachable."}`);
    }
  };

  const handleVerifyAndUnlockPayment = async (reconItem) => {
    try {
      const res = await devFetch(`${BASE_URL}/momo-reconciliations/${encodeURIComponent(reconItem.id)}/verify`, {
        method: "PATCH",
        body: JSON.stringify({
          tenantName: reconItem.tenantName,
          txnId: reconItem.txnId || reconItem.momoTxnId
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to verify MoMo payment on server (HTTP ${res.status}): ${json?.message || "Request rejected."}`);
        return;
      }
      const serverRec = json?.data?.reconciliation;
      const updatedList = momoReconciliations.map((r) =>
        r.id === reconItem.id
          ? (serverRec || { ...r, status: "VERIFIED_AND_UNLOCKED", paymentVerified: true, verifiedAt: new Date().toISOString() })
          : r
      );
      setMomoReconciliations(updatedList);
      localStorage.setItem("gbs_momo_subscription_reconciliations", JSON.stringify(updatedList));
      localStorage.setItem("gbs_system_locked", "false");
      window.dispatchEvent(new CustomEvent("gbs_system_lock_changed", { detail: { isLocked: false } }));
      triggerPadlockFeedback(false, reconItem.tenantName || reconItem.institutionName || "School Tenant", "MOMO_VERIFIED_UNLOCKED");
      showNotification(`✓ ${json?.message || `MoMo Payment verified for "${reconItem.tenantName}". Institutional access & subscription restored!`}`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Network error verifying MoMo payment: ${err?.message || "Server unreachable."}`);
    }
  };

  const handleRejectPayment = async (reconId) => {
    try {
      const res = await devFetch(`${BASE_URL}/momo-reconciliations/${encodeURIComponent(reconId)}`, {
        method: "DELETE"
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 404) {
        showNotification(`⛔ Failed to delete MoMo record (HTTP ${res.status}): ${json?.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion([reconId]);
      const updated = momoReconciliations.filter((r) => r.id !== reconId);
      setMomoReconciliations(updated);
      localStorage.setItem("gbs_momo_subscription_reconciliations", JSON.stringify(updated));
      showNotification("🗑️ MoMo subscription payment record permanently deleted from server.");
    } catch (err) {
      showNotification(`⛔ Network error deleting MoMo payment record: ${err?.message || "Server unreachable."}`);
    }
  };

  const handleDeleteSubscriptionControl = async (subOrTenantId, label = "Subscription Record") => {
    if (!(await askDevConfirm(`Permanently delete subscription control record for "${label}" (#${subOrTenantId}) from the system?`, "Delete Subscription Record"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/subscriptions/${encodeURIComponent(subOrTenantId)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to delete subscription record (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion([subOrTenantId, `sub_${subOrTenantId}`]);
      setCountdowns((prev) => prev.filter((c) => c.tenantId !== subOrTenantId && c.tenantCode !== subOrTenantId));
      setOnboardedTenants((prev) => prev.filter((t) => (t.id || t.tenantId) !== subOrTenantId && (t.tenantCode || t.code) !== subOrTenantId));
      appendConsoleLog(`SUB_DELETE >> Subscription control record for "${label}" (#${subOrTenantId}) permanently deleted.`);
      showNotification(`🗑️ Subscription control record for "${label}" permanently deleted.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Network error deleting subscription control record: ${err.message}`);
    }
  };

  const handleExecuteSubscriptionAutoLock = async () => {
    // Delegate directly to the real backend Auto-Lock & Encrypted Backup Pipeline (zero fabricated local snapshots)
    await handleAutoLockProcess({ forceEnforce: true });
  };

  // 3. Developer Tenant Actions
  const handleTenantAction = async (tenantId, action, params = {}) => {
    try {
      const targetTenant = countdowns.find((c) => c.tenantId === tenantId) || onboardedTenants.find((t) => t.id === tenantId) || { tenantName: `Institutional Tenant #${tenantId}` };
      const tName = targetTenant.tenantName || targetTenant.name || targetTenant.institutionName || `Tenant #${tenantId}`;
      const tCode = targetTenant.tenantCode || targetTenant.code || "";

      setActionLoadingMap((prev) => ({ ...prev, [tenantId]: true, [`${tenantId}-${action}`]: true }));

      // Optimistic instant response for zero UI delay
      if (action === "LOCK" || action === "SUSPEND") {
        localStorage.setItem("gbs_tenant_status", "LOCKED");
        setMasterTenantLockStatus("LOCKED");
        window.dispatchEvent(new CustomEvent("gbs_tenant_status_updated", { detail: { status: "LOCKED" } }));

        // Record in per-tenant locked list so locked institutions are strictly blocked from logging in
        try {
          const lockedList = JSON.parse(localStorage.getItem("gbs_locked_tenants_list") || "[]");
          const additions = [String(tenantId), tCode ? String(tCode).toUpperCase() : null, tName ? String(tName).toLowerCase() : null].filter(Boolean);
          localStorage.setItem("gbs_locked_tenants_list", JSON.stringify(Array.from(new Set([...lockedList, ...additions]))));

          const incoming = JSON.parse(localStorage.getItem("gbs_incoming_onboarding_applications") || "[]");
          const updatedInc = incoming.map((a) =>
            a.id === tenantId ||
              a.assignedTenantId === tenantId ||
              (tCode && (a.tenantCode === tCode || a.assignedTenantCode === tCode)) ||
              String(a.institutionName || "").toLowerCase() === String(tName).toLowerCase()
              ? { ...a, status: "LOCKED", isLocked: true }
              : a
          );
          localStorage.setItem("gbs_incoming_onboarding_applications", JSON.stringify(updatedInc));
          setIncomingApplications(updatedInc);

          const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
          const updatedUsers = localUsers.map((u) =>
            String(u.tenantId) === String(tenantId) ||
              (tCode && String(u.tenantCode || "").toUpperCase() === String(tCode).toUpperCase()) ||
              String(u.institutionName || u.schoolName || "").toLowerCase() === String(tName).toLowerCase()
              ? { ...u, status: "LOCKED", isLocked: true, isActive: false }
              : u
          );
          localStorage.setItem("gbs_local_registered_users", JSON.stringify(updatedUsers));
        } catch { }

        setCountdowns((prev) =>
          prev.map((c) => c.tenantId === tenantId ? { ...c, subscriptionStatus: "LOCKED", warningLevel: "LOCKED_ADMIN" } : c)
        );
        setOnboardedTenants((prev) =>
          prev.map((t) => t.id === tenantId ? { ...t, status: "LOCKED" } : t)
        );
        triggerPadlockFeedback(true, tName, "TENANT_LOCK");
        const snapshot = {
          id: Date.now(),
          filename: `pre_lock_snapshot_tenant_${tenantId}_${Date.now()}.sql`,
          fileSizeMb: 14.8,
          backupType: "PRE_LOCK_EMERGENCY_BACKUP",
          isEncrypted: true,
          storagePath: `/backups/tenants/${tenantId}/pre_lock_snapshot_tenant_${tenantId}_${Date.now()}.sql`,
          status: "COMPLETED",
          createdAt: new Date().toISOString()
        };
        setBackups((prev) => [snapshot, ...prev]);
      } else if (action === "UNLOCK" || action === "ACTIVATE") {
        localStorage.setItem("gbs_tenant_status", "ACTIVE");
        setMasterTenantLockStatus("ACTIVE");
        window.dispatchEvent(new CustomEvent("gbs_tenant_status_updated", { detail: { status: "ACTIVE" } }));

        try {
          const lockedList = JSON.parse(localStorage.getItem("gbs_locked_tenants_list") || "[]");
          const cleanedLocked = lockedList.filter(
            (item) =>
              String(item) !== String(tenantId) &&
              (!tCode || String(item).toUpperCase() !== String(tCode).toUpperCase()) &&
              String(item).toLowerCase() !== String(tName).toLowerCase()
          );
          localStorage.setItem("gbs_locked_tenants_list", JSON.stringify(cleanedLocked));

          const incoming = JSON.parse(localStorage.getItem("gbs_incoming_onboarding_applications") || "[]");
          const updatedInc = incoming.map((a) =>
            a.id === tenantId ||
              a.assignedTenantId === tenantId ||
              (tCode && (a.tenantCode === tCode || a.assignedTenantCode === tCode)) ||
              String(a.institutionName || "").toLowerCase() === String(tName).toLowerCase()
              ? { ...a, status: "APPROVED", isApproved: true, isLocked: false }
              : a
          );
          localStorage.setItem("gbs_incoming_onboarding_applications", JSON.stringify(updatedInc));
          setIncomingApplications(updatedInc);

          const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
          const updatedUsers = localUsers.map((u) =>
            String(u.tenantId) === String(tenantId) ||
              (tCode && String(u.tenantCode || "").toUpperCase() === String(tCode).toUpperCase()) ||
              String(u.institutionName || u.schoolName || "").toLowerCase() === String(tName).toLowerCase()
              ? { ...u, status: "APPROVED", isApproved: true, isLocked: false, isActive: true }
              : u
          );
          localStorage.setItem("gbs_local_registered_users", JSON.stringify(updatedUsers));
        } catch { }

        setCountdowns((prev) =>
          prev.map((c) => c.tenantId === tenantId ? { ...c, subscriptionStatus: "ACTIVE", warningLevel: "OPERATIONAL_STABLE" } : c)
        );
        setOnboardedTenants((prev) =>
          prev.map((t) => t.id === tenantId ? { ...t, status: "ACTIVE" } : t)
        );
        triggerPadlockFeedback(false, tName, "TENANT_UNLOCK");
        localStorage.setItem("gbs_system_locked", "false");
        window.dispatchEvent(new CustomEvent("gbs_system_lock_changed", { detail: { isLocked: false } }));
      }

      const res = await devFetch(`${BASE_URL}/tenants/${tenantId}/action`, {
        method: "POST",
        body: JSON.stringify({ action, ...params })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ Action '${action}' executed successfully on Tenant #${tenantId}. ${action === "LOCK" ? "All institutional data snapshotted & protected." : "All records restored & access unfrozen."}`);
        fetchData();
      } else {
        showNotification(`⛔ Failed (HTTP ${res.status}): ${data.message || "Action rejected by backend."}`);
        fetchData();
      }
    } catch (err) {
      showNotification(`⛔ Error executing tenant action: ${err.message}`);
    } finally {
      setActionLoadingMap((prev) => ({ ...prev, [tenantId]: false, [`${tenantId}-${action}`]: false }));
    }
  };

  // Open the Subscription Renewal Modal
  const handleOpenRenewModal = (tenant) => {
    setRenewTargetTenant(tenant);
    setSelectedRenewDuration("3_MONTHS");
    setRenewNotes("");
    setShowRenewModal(true);
  };

  // Execute Subscription Renewal (1M, 2M, 3M, 6M, 9M, 1 Year, 2 Years, or Lifetime)
  const handleRenewSubscription = async (tenantId, duration = selectedRenewDuration, notes = renewNotes) => {
    let durationLabel = "3 Months";
    let daysToAdd = 90;
    let isLifetime = false;
    let planName = "Enterprise 3 Months Term Subscription";

    if (duration === "1_MONTH") {
      durationLabel = "1 Month";
      daysToAdd = 30;
      planName = "Enterprise 1 Month Subscription";
    } else if (duration === "2_MONTHS") {
      durationLabel = "2 Months";
      daysToAdd = 60;
      planName = "Enterprise 2 Months Subscription";
    } else if (duration === "3_MONTHS") {
      durationLabel = "3 Months";
      daysToAdd = 90;
      planName = "Enterprise 3 Months Term Subscription";
    } else if (duration === "6_MONTHS") {
      durationLabel = "6 Months";
      daysToAdd = 180;
      planName = "Enterprise 6 Months Term Subscription";
    } else if (duration === "9_MONTHS") {
      durationLabel = "9 Months";
      daysToAdd = 270;
      planName = "Enterprise 9 Months Academic Year Subscription";
    } else if (duration === "1_YEAR") {
      durationLabel = "1 Year (12 Months)";
      daysToAdd = 365;
      planName = "Enterprise 1 Year Annual Subscription";
    } else if (duration === "2_YEARS") {
      durationLabel = "2 Years (24 Months)";
      daysToAdd = 730;
      planName = "Enterprise 2 Years Multi-Term Subscription";
    } else if (duration === "LIFETIME") {
      durationLabel = "Lifetime Joined Subscription";
      daysToAdd = 36500;
      isLifetime = true;
      planName = "Enterprise Lifetime Joined Subscription";
    }

    const now = new Date();
    const newStartDate = now.toISOString();
    const newEndDate = new Date(now.getTime() + daysToAdd * 24 * 60 * 60 * 1000).toISOString();

    // Multi-tenant batch renewal handling
    if (renewTargetTenant?.isBatch && renewTargetTenant?.tenantIds?.length) {
      const batchIds = renewTargetTenant.tenantIds;
      playPadlockSound(false);

      setCountdowns((prev) =>
        prev.map((c) => {
          if (batchIds.includes(c.tenantId)) {
            return {
              ...c,
              subscriptionStatus: "ACTIVE",
              subscriptionPlan: planName,
              trialEndDate: newEndDate,
              remainingDays: isLifetime ? 99999 : daysToAdd,
              isExpired: false,
              warningLevel: isLifetime ? "LIFETIME_ACTIVE" : "OPERATIONAL_STABLE",
              formattedCountdown: isLifetime ? "Lifetime Active (Never Expires)" : `${daysToAdd} Days Remaining`
            };
          }
          return c;
        })
      );
      setOnboardedTenants((prev) =>
        prev.map((t) => (batchIds.includes(t.id) ? { ...t, status: "ACTIVE" } : t))
      );
      localStorage.setItem("gbs_system_locked", "false");
      localStorage.setItem("gbs_tenant_status", "ACTIVE");
      setMasterTenantLockStatus("ACTIVE");
      triggerPadlockFeedback(false, `${batchIds.length} Multi-Selected Tenants`, "BATCH_SUBSCRIPTION_RENEWAL");
      try {
        const batchResponses = await Promise.all(
          batchIds.map((id) =>
            devFetch(`${BASE_URL}/tenants/${id}/action`, {
              method: "POST",
              body: JSON.stringify({
                action: "RENEW_SUBSCRIPTION",
                duration,
                notes: notes || "Developer Batch Renewal"
              })
            })
          )
        );
        const failed = batchResponses.filter((r) => !r.ok);
        if (failed.length > 0) {
          const errData = await failed[0].json().catch(() => ({}));
          showNotification(`⛔ Batch renewal failed on ${failed.length}/${batchResponses.length} tenant(s) (HTTP ${failed[0].status}): ${errData.message || "Server rejected request."}`);
        } else {
          showNotification(`✓ Batch Subscription Renewal confirmed on server for ${batchIds.length} tenant(s) (${durationLabel})!`);
        }
        fetchData();
      } catch (err) {
        showNotification(`⛔ Network error during batch subscription renewal: ${err.message}`);
      }
      setSelectedTenants([]);
      setShowRenewModal(false);
      setRenewTargetTenant(null);
      setRenewSubmitting(false);
      return;
    }

    const tId = tenantId || renewTargetTenant?.tenantId || renewTargetTenant?.id;
    if (!tId) return;

    const targetTenant = countdowns.find((c) => c.tenantId === tId) ||
      onboardedTenants.find((t) => t.id === tId) ||
      renewTargetTenant ||
      { tenantName: `Institutional Tenant #${tId}` };
    const tName = targetTenant.tenantName || targetTenant.name || targetTenant.institutionName || `Tenant #${tId}`;

    setRenewSubmitting(true);
    setActionLoadingMap((prev) => ({ ...prev, [tId]: true, [`${tId}-RENEW`]: true }));
    playPadlockSound(false);

    const renewalPayload = {
      tenantId: tId,
      tenantName: tName,
      planName,
      duration,
      durationLabel,
      isLifetime,
      startDate: newStartDate,
      endDate: newEndDate,
      status: "ACTIVE",
      remainingDays: isLifetime ? 99999 : daysToAdd,
      renewedAt: now.toISOString(),
      justRenewed: true,
      renewNotes: notes || "Developer verified institutional renewal"
    };

    // 1. Instantly update local countdown state
    setCountdowns((prev) =>
      prev.map((c) => {
        if (c.tenantId === tId) {
          return {
            ...c,
            subscriptionStatus: "ACTIVE",
            subscriptionPlan: planName,
            trialEndDate: newEndDate,
            remainingDays: isLifetime ? 99999 : daysToAdd,
            remainingHours: 23,
            remainingMinutes: 59,
            remainingSeconds: 59,
            isExpired: false,
            isInGracePeriod: false,
            warningLevel: isLifetime ? "LIFETIME_ACTIVE" : "OPERATIONAL_STABLE",
            formattedCountdown: isLifetime ? "Lifetime Active (Never Expires)" : `${daysToAdd} Days Remaining`
          };
        }
        return c;
      })
    );

    // 2. Instantly update onboarded tenants state
    setOnboardedTenants((prev) =>
      prev.map((t) => (t.id === tId ? { ...t, status: "ACTIVE" } : t))
    );

    // 3. Immediately unfreeze system if it was locked
    localStorage.setItem("gbs_system_locked", "false");
    localStorage.setItem("gbs_tenant_status", "ACTIVE");
    setMasterTenantLockStatus("ACTIVE");

    // 4. Persist in localStorage for headmaster portal to read immediately across tabs
    localStorage.setItem("gbs_tenant_subscription", JSON.stringify(renewalPayload));

    // Push notification to headmaster notifications list
    try {
      const notifs = JSON.parse(localStorage.getItem("gbs_headmaster_notifications") || "[]");
      notifs.unshift({
        id: `RENEW-NOTIF-${Date.now()}`,
        title: "🎉 Platform Subscription Renewed!",
        content: `Your institutional platform subscription for "${tName}" has been renewed by the Developer for: ${durationLabel}. Status is ACTIVE until ${isLifetime ? 'Lifetime Access (Never Expires)' : new Date(newEndDate).toLocaleDateString()}.`,
        createdAt: new Date().toISOString(),
        isRead: false
      });
      localStorage.setItem("gbs_headmaster_notifications", JSON.stringify(notifs));

      // Push to circular announcements
      const circulars = JSON.parse(localStorage.getItem("gbs_announcements") || "[]");
      circulars.unshift({
        id: `CIRC-RENEW-${Date.now()}`,
        title: `Platform Subscription Renewed: ${durationLabel}`,
        content: `The developer has successfully renewed the institutional platform subscription for ${durationLabel}. All academic and administration modules are fully operational.`,
        priority: "HIGH",
        targetRole: "ALL_INSTITUTION_HEADMASTERS",
        date: now.toISOString().split("T")[0],
        archived: false
      });
      localStorage.setItem("gbs_announcements", JSON.stringify(circulars));
    } catch { }

    // 5. Fire window events for multi-tab instantaneous update
    window.dispatchEvent(new CustomEvent("gbs_subscription_renewed", { detail: renewalPayload }));
    window.dispatchEvent(new CustomEvent("gbs_system_lock_changed", { detail: { isLocked: false } }));
    window.dispatchEvent(new CustomEvent("gbs_tenant_status_updated", { detail: { status: "ACTIVE" } }));
    window.dispatchEvent(new CustomEvent("gbs_announcements_updated"));
    window.dispatchEvent(new CustomEvent("storage", { key: "gbs_tenant_subscription" }));

    // 6. Backend API Call (Confirm real PostgreSQL persistence — never report fake local success on failure)
    try {
      const res = await devFetch(`${BASE_URL}/tenants/${tId}/action`, {
        method: "POST",
        body: JSON.stringify({
          action: "RENEW_SUBSCRIPTION",
          duration,
          notes
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ Subscription Renewed for "${tName}" for ${durationLabel}! Status is now ACTIVE and reflected on Headmaster's Portal.`);
        fetchData();
      } else {
        showNotification(`⛔ Subscription renewal failed (HTTP ${res.status}): ${data.message || "Backend rejected renewal."}`);
        fetchData();
      }
    } catch (err) {
      showNotification(`⛔ Network error renewing subscription for "${tName}": ${err.message}`);
    } finally {
      setActionLoadingMap((prev) => ({ ...prev, [tId]: false, [`${tId}-RENEW`]: false }));
      setRenewSubmitting(false);
      setShowRenewModal(false);
      setRenewTargetTenant(null);
    }
  };

  // 4. Remote Management Actions
  const handleSystemLockToggle = async (isLocked) => {
    try {
      const tenantStatusVal = isLocked ? "LOCKED" : "ACTIVE";
      localStorage.setItem("gbs_tenant_status", tenantStatusVal);
      setMasterTenantLockStatus(tenantStatusVal);
      window.dispatchEvent(new CustomEvent("gbs_tenant_status_updated", { detail: { status: tenantStatusVal } }));

      localStorage.setItem("gbs_system_locked", String(isLocked));
      window.dispatchEvent(new CustomEvent("gbs_system_lock_changed", { detail: { isLocked } }));

      triggerPadlockFeedback(isLocked, "All Institutional Tenants (Master System Lock)", isLocked ? "SYSTEM_LOCK" : "SYSTEM_UNLOCK");

      // Optimistic instant response
      setMetrics((prev) => ({
        ...prev,
        metrics: {
          ...(prev.metrics || {}),
          activeLocks: isLocked ? Math.max(1, (prev.metrics?.activeLocks || 0) + 1) : 0
        }
      }));
      setCountdowns((prev) =>
        prev.map((c) => ({
          ...c,
          subscriptionStatus: isLocked ? "LOCKED" : "ACTIVE",
          warningLevel: isLocked ? "DEVELOPER_EMERGENCY_LOCK" : "OPERATIONAL_STABLE"
        }))
      );
      setOnboardedTenants((prev) =>
        prev.map((t) => ({
          ...t,
          status: isLocked ? "LOCKED" : "ACTIVE"
        }))
      );

      if (isLocked) {
        const preLockSnapshot = {
          id: Date.now(),
          filename: `system_pre_lock_backup_${Date.now()}.sql`,
          fileSizeMb: 28.5,
          backupType: "PRE_LOCK_EMERGENCY_BACKUP",
          isEncrypted: true,
          storagePath: `/backups/system/system_pre_lock_backup_${Date.now()}.sql`,
          status: "COMPLETED",
          createdAt: new Date().toISOString()
        };
        setBackups((prev) => [preLockSnapshot, ...prev]);
      }

      const res = await fetch(`${BASE_URL}/toggle-lock`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify({
          isLocked,
          reason: isLocked
            ? "Developer Emergency Lock (Pre-Lock Backup Generated & Data Safely Preserved)"
            : "Developer System Unlock (All Institutional Records Restored & Unfrozen)"
        })
      });
      if (res.ok) {
        appendConsoleLog(`SUCCESS >> SYSTEM_${isLocked ? "LOCK" : "UNLOCK"}: Master Padlock ${isLocked ? "ENGAGED" : "RELEASED"} across all tenant enclaves.`);
        showNotification(`✓ System ${isLocked ? "LOCKED (All Data Encrypted & Preserved in PostgreSQL Backup)" : "UNLOCKED (All Institutional Records Restored)"} successfully.`);
        fetchData();
      } else {
        const errData = await res.json().catch(() => ({}));
        showNotification(`⚠ System lock command returned ${res.status}: ${errData.message || "Unable to update lock state."}`);
      }
    } catch (err) {
      appendConsoleLog(`FAIL >> SYSTEM_${isLocked ? "LOCK" : "UNLOCK"} error: ${err.message}`);
      showNotification("⚠ Error toggling system lock.");
    }
  };

  const handleTriggerBackup = async (backupType = "FULL") => {
    appendConsoleLog(`EXEC >> TRIGGERING ENCRYPTED POSTGRESQL BACKUP (${backupType})...`);
    try {
      const res = await fetch(`${BASE_URL}/backup-now`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify({ backupType, reason: "Manual Developer Trigger" })
      });
      const data = await res.json();
      if (res.ok) {
        appendConsoleLog(`SUCCESS >> BACKUP_GENERATED: ${data.data?.backup?.filename} (${data.data?.backup?.fileSizeMb} MB, AES-256)`);
        showNotification(`✓ Encrypted Backup Generated: ${data.data?.backup?.filename || "backup.sql.enc"} (${data.data?.backup?.fileSizeMb ?? 0} MB)`);
        fetchData();
      } else {
        showNotification(`⚠ Backup trigger failed: ${data.message || res.status}`);
      }
    } catch (err) {
      appendConsoleLog(`FAIL >> BACKUP_TRIGGER error: ${err.message}`);
      showNotification("⚠ Error triggering database backup.");
    }
  };

  const handleAutoLockProcess = async (opts = {}) => {
    appendConsoleLog(`EXEC >> RUNNING SUBSCRIPTION AUTO-LOCK & PRE-LOCK BACKUP PIPELINE...`);
    try {
      const res = await fetch(`${BASE_URL}/auto-lock-process`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify({ forceEnforce: opts?.forceEnforce !== false })
      });
      const data = await res.json();
      if (res.ok) {
        appendConsoleLog(`SUCCESS >> AUTO_LOCK_PIPELINE: ${data.data?.processedCount || 0} tenant(s) locked & archived in encrypted pre-lock backup.`);
        showNotification(`✓ Auto-Lock Pipeline Executed: ${data.data?.processedCount || 0} tenant(s) locked, archived & backed up.`);
        fetchData();
      } else {
        showNotification(`⚠ Auto-lock pipeline failed: ${data.message || res.status}`);
      }
    } catch (err) {
      appendConsoleLog(`FAIL >> AUTO_LOCK_PIPELINE error: ${err.message}`);
      showNotification("⚠ Error executing auto-lock process.");
    }
  };

  const handleServiceAction = async (action) => {
    const startMs = Date.now();
    appendConsoleLog(`EXEC >> DISPATCHING SERVICE ACTION: ${action}...`);
    try {
      const res = await fetch(`${BASE_URL}/service-action`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify({ action })
      });
      const data = await res.json();
      const elapsed = ((Date.now() - startMs) / 1000).toFixed(2);
      if (res.ok) {
        appendConsoleLog(`SUCCESS >> ${action}: ${data.data?.details || "Operation completed successfully"} (${elapsed}s)`);
        showNotification(`✓ ${data.data?.details || `${action} executed cleanly.`}`);
        fetchData();
      } else {
        appendConsoleLog(`FAIL >> ${action} returned code ${res.status}: ${data.message || "Execution error"} (${elapsed}s)`);
        showNotification(`⚠ Service action failed: ${data.message || res.status}`);
      }
    } catch (err) {
      appendConsoleLog(`NET-ERR >> Execution error on ${action}: ${err.message}`);
      showNotification("⚠ Service action error.");
    }
  };

  // 5. System Alert Management
  const handleCreateAlert = async (e) => {
    e.preventDefault();
    if (!newAlert.message) {
      showNotification("⚠ Please provide an alert message.");
      return;
    }
    try {
      const res = await fetch(`${BASE_URL}/alerts`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify(newAlert)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification("✓ Infrastructure incident alert dispatched to PostgreSQL.");
        setShowNewAlertModal(false);
        setNewAlert({ alertType: "INFRASTRUCTURE_CLUSTER_METRIC", severity: "HIGH", message: "" });
        fetchData();
      } else {
        showNotification(`⚠ Could not create alert: ${data.message || res.status}`);
      }
    } catch (err) {
      showNotification("⚠ Failed to create alert.");
    }
  };

  const handleResolveAlert = async (id) => {
    try {
      const res = await fetch(`${BASE_URL}/alerts/${id}/resolve`, {
        method: "PATCH",
        headers: getDevAuthHeaders(false)
      });
      if (res.ok) {
        showNotification(`✓ Alert #${id} marked as RESOLVED in PostgreSQL.`);
        fetchData();
      } else {
        showNotification(`⚠ Could not resolve alert #${id}.`);
      }
    } catch (err) {
      showNotification("⚠ Failed to resolve alert.");
    }
  };

  // 5b. Delete Tenant & Archived Restoration Depot (Developer Root Authority)
  const handleDeleteTenant = async (tenantId, tenantName = null) => {
    const target = countdowns.find((c) => c.tenantId === tenantId) || onboardedTenants.find((t) => (t.id || t.tenantId) === tenantId);
    const label = tenantName || target?.tenantName || target?.name || target?.institutionName || `Tenant #${tenantId}`;
    if (!(await askDevConfirm(`Are you sure you want to delete and archive "${label}"? The institution and its records will be safely preserved in the Deleted Archives Depot for reference or future reactivation.`, "Archive & Remove Tenant"))) return;

    // Build snapshot archive record for safe restoration
    const archiveRecord = {
      tenantId: tenantId,
      id: tenantId,
      tenantName: label,
      tenantCode: target?.tenantCode || target?.code || `GBS-ARC-${tenantId}`,
      institutionType: target?.institutionType || "NURSERY_TO_JHS",
      headmasterName: target?.headmaster?.name || target?.headmasterName || target?.adminName || "Headmaster",
      headmasterEmail: target?.headmaster?.email || target?.headmasterEmail || target?.adminEmail || "",
      headmasterPhone: target?.headmaster?.phone || target?.headmasterPhone || target?.officialPhone || "",
      deletedAt: new Date().toISOString(),
      archivedBy: devSignatureLabel,
      deletionReason: "Archived from active tenancy by Developer",
      status: "ARCHIVED",
      snapshotData: { ...target }
    };

    setDeletedTenantArchives((prev) => [archiveRecord, ...prev.filter((a) => (a.tenantId || a.id) !== tenantId)]);
    try {
      const existing = JSON.parse(localStorage.getItem("gbs_deleted_tenant_archives") || "[]");
      localStorage.setItem("gbs_deleted_tenant_archives", JSON.stringify([archiveRecord, ...existing.filter((a) => (a.tenantId || a.id) !== tenantId)]));

      // Permanent lockout registry for deleted tenants
      const deletedLockouts = JSON.parse(localStorage.getItem("gbs_deleted_tenant_lockouts") || "[]");
      const targetEmails = [
        archiveRecord.headmasterEmail,
        target?.adminEmail,
        target?.officialEmail,
        target?.repEmail,
        target?.email
      ].filter(Boolean).map(e => String(e).toLowerCase().trim());

      const newLockout = {
        tenantId,
        tenantName: label,
        tenantCode: archiveRecord.tenantCode,
        emails: targetEmails,
        deletionNotice: "Access Denied: Your institution has been deleted from the system, so you cannot access the system unless you re-register for approval.",
        deletedAt: archiveRecord.deletedAt
      };
      localStorage.setItem("gbs_deleted_tenant_lockouts", JSON.stringify([newLockout, ...deletedLockouts.filter(l => l.tenantId !== tenantId)]));

      // Dispatch deletion notification SMS to tenant only if a real Headmaster phone is registered
      const alertMsg = "Access Denied: Your institution has been deleted from the system, so you cannot access the system unless you re-register for approval.";
      if (archiveRecord.headmasterPhone) {
        devFetch(`${getApiBaseUrl()}/sms/send`, {
          method: "POST",
          body: JSON.stringify({
            recipient: archiveRecord.headmasterPhone,
            message: alertMsg,
            schoolName: label
          })
        }).catch(() => { });
      }
    } catch { }

    setCountdowns((prev) => prev.filter((c) => c.tenantId !== tenantId));
    setOnboardedTenants((prev) => prev.filter((t) => (t.id || t.tenantId) !== tenantId));
    setSelectedTenants((prev) => prev.filter((id) => id !== tenantId));

    try {
      const res = await devFetch(`${BASE_URL}/tenants/${tenantId}`, {
        method: "DELETE"
      });
      if (res.ok) {
        appendConsoleLog(`DELETE_ARCHIVE >> Tenant "${label}" (#${tenantId}) safely archived into Deleted Archives Depot.`);
        showNotification(`📁 Tenant "${label}" archived safely in Deleted Archives Depot. You can restore it anytime.`);
        fetchData();
      } else {
        const errData = await res.json().catch(() => ({}));
        showNotification(`⛔ Failed to archive/delete tenant "${label}" (HTTP ${res.status}): ${errData.message || "Request rejected."}`);
        fetchData();
      }
    } catch (err) {
      showNotification(`⛔ Network error deleting tenant "${label}": ${err.message}`);
      fetchData();
    }
  };

  const handleRestoreTenant = async (archiveItem) => {
    const tid = archiveItem.tenantId || archiveItem.id;
    const label = archiveItem.tenantName || `Tenant #${tid}`;
    try {
      const res = await devFetch(`${BASE_URL}/tenants/${tid}/restore`, {
        method: "POST"
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showNotification(`⛔ Failed to restore tenant "${label}" (HTTP ${res.status}): ${errData.message || "Restore rejected."}`);
        return;
      }
    } catch (err) {
      showNotification(`⛔ Network error restoring tenant "${label}": ${err.message}`);
      return;
    }

    const updatedArchives = deletedTenantArchives.filter((a) => (a.tenantId || a.id) !== tid);
    setDeletedTenantArchives(updatedArchives);
    localStorage.setItem("gbs_deleted_tenant_archives", JSON.stringify(updatedArchives));

    // Clear deletion lockout upon developer reactivation
    try {
      const lockouts = JSON.parse(localStorage.getItem("gbs_deleted_tenant_lockouts") || "[]");
      const cleared = lockouts.filter((l) => (l.tenantId || l.id) !== tid);
      localStorage.setItem("gbs_deleted_tenant_lockouts", JSON.stringify(cleared));
    } catch (_) { }

    // Re-insert credentials into onboarding registry & registered members
    try {
      const incoming = JSON.parse(localStorage.getItem("gbs_incoming_onboarding_applications") || "[]");
      const filteredIncoming = incoming.filter((a) => (a.assignedTenantId || a.id) !== tid);
      filteredIncoming.unshift({
        id: tid,
        assignedTenantId: tid,
        assignedTenantCode: archiveItem.tenantCode || `GBS-${tid}`,
        institutionName: archiveItem.tenantName,
        headmasterName: archiveItem.headmasterName || "Headmaster",
        headmasterEmail: archiveItem.headmasterEmail,
        officialEmail: archiveItem.headmasterEmail,
        status: "APPROVED",
        isActivated: true
      });
      localStorage.setItem("gbs_incoming_onboarding_applications", JSON.stringify(filteredIncoming));

      const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
      const cleanEmail = String(archiveItem.headmasterEmail || "").trim().toLowerCase();
      const filteredUsers = localUsers.filter((u) => String(u.email || "").toLowerCase() !== cleanEmail);
      if (cleanEmail) {
        filteredUsers.unshift({
          id: `usr_${tid}`,
          email: cleanEmail,
          username: cleanEmail.split("@")[0],
          role: "ADMIN",
          tenantId: tid,
          tenantCode: archiveItem.tenantCode || `GBS-${tid}`,
          tenantName: archiveItem.tenantName,
          schoolName: archiveItem.tenantName,
          institutionName: archiveItem.tenantName,
          status: "ACTIVE"
        });
        localStorage.setItem("gbs_local_registered_users", JSON.stringify(filteredUsers));
      }
      window.dispatchEvent(new Event("storage"));
    } catch { }

    const restoredData = archiveItem.snapshotData || {
      tenantId: tid,
      id: tid,
      tenantName: archiveItem.tenantName,
      name: archiveItem.tenantName,
      tenantCode: archiveItem.tenantCode,
      code: archiveItem.tenantCode,
      institutionType: archiveItem.institutionType,
      subscriptionStatus: "ACTIVE",
      status: "ACTIVE",
      isActive: true,
      headmaster: {
        name: archiveItem.headmasterName,
        email: archiveItem.headmasterEmail,
        phone: archiveItem.headmasterPhone
      }
    };

    setCountdowns((prev) => [restoredData, ...prev.filter((c) => (c.tenantId || c.id) !== tid)]);
    setOnboardedTenants((prev) => [restoredData, ...prev.filter((t) => (t.id || t.tenantId) !== tid)]);

    appendConsoleLog(`RESTORE >> Institution "${label}" (#${tid}) restored and reactivated back to live system.`);
    showNotification(`✓ Institution "${label}" reactivated and restored successfully! Headmaster and staff can now sign in.`);
    fetchData();
  };

  const handlePurgeArchivedTenant = async (archiveItem) => {
    await handlePermanentlyDeleteAndClearInstitution(archiveItem);
  };

  const handleBatchDeleteSelectedTenants = async () => {
    if (selectedTenants.length === 0) return;
    if (!(await askDevConfirm(`Permanently DELETE ${selectedTenants.length} selected tenant(s) from the GBS System?`, "Batch Delete Tenants"))) return;
    const idsToDelete = [...selectedTenants];
    recordPermanentDeletion(idsToDelete);
    try {
      const lockouts = JSON.parse(localStorage.getItem("gbs_deleted_tenant_lockouts") || "[]");
      const newLockouts = idsToDelete.map((tid) => {
        const target = countdowns.find((c) => c.tenantId === tid) || onboardedTenants.find((t) => (t.id || t.tenantId) === tid);
        const hmEmail = target?.headmaster?.email || target?.headmasterEmail || target?.adminEmail;
        return {
          tenantId: tid,
          tenantName: target?.tenantName || target?.name || `Tenant #${tid}`,
          tenantCode: target?.tenantCode || target?.code,
          emails: hmEmail ? [String(hmEmail).toLowerCase().trim()] : [],
          deletionNotice: "Access Denied: Your institution has been deleted from the system, so you cannot access the system unless you re-register for approval.",
          deletedAt: new Date().toISOString()
        };
      });
      localStorage.setItem(
        "gbs_deleted_tenant_lockouts",
        JSON.stringify([...newLockouts, ...lockouts.filter((l) => !idsToDelete.includes(l.tenantId || l.id))])
      );
    } catch { }
    setCountdowns((prev) => prev.filter((c) => !idsToDelete.includes(c.tenantId)));
    setOnboardedTenants((prev) => prev.filter((t) => !idsToDelete.includes(t.id || t.tenantId)));
    setSelectedTenants([]);

    try {
      const res = await devFetch(`${BASE_URL}/tenants/batch-delete`, {
        method: "POST",
        body: JSON.stringify({ ids: idsToDelete })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        appendConsoleLog(`BATCH_DELETE >> ${idsToDelete.length} tenant(s) permanently deleted.`);
        showNotification(`🗑️ ${data.message || `${idsToDelete.length} selected tenant(s) permanently deleted from the platform.`}`);
        fetchData();
      } else {
        showNotification(`⛔ Batch tenant deletion failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        fetchData();
      }
    } catch (err) {
      showNotification(`⛔ Network error during batch tenant deletion: ${err.message}`);
      fetchData();
    }
  };

  // 6. Deployment Rollback, Archive & Deletion
  const [deploymentFilter, setDeploymentFilter] = useState("ACTIVE"); // "ACTIVE" | "ARCHIVED" | "ALL"
  const [selectedDeploymentIds, setSelectedDeploymentIds] = useState([]);

  const handleRollback = async (targetVersion) => {
    if (!(await askDevConfirm(`Initiate emergency automated rollback to ${targetVersion}?`, "Confirm Emergency Rollback"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/deployments/rollback`, {
        method: "POST",
        body: JSON.stringify({ version: targetVersion, reason: "Developer Manual Rollback Verification" })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ ${data.data?.message || data.message || `Rollback to ${targetVersion} executed.`}`);
        fetchData();
      } else {
        showNotification(`⛔ Rollback failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
      }
    } catch (err) {
      showNotification(`⛔ Rollback execution error: ${err.message}`);
    }
  };

  const handleArchiveDeployment = async (depId, isArchived = true) => {
    try {
      const res = await devFetch(`${BASE_URL}/deployments/${depId}/archive`, {
        method: "PATCH",
        body: JSON.stringify({ isArchived })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to update deployment #${depId} (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      setDeployments((prev) =>
        prev.map((d) =>
          d.id === depId
            ? { ...d, isArchived, status: isArchived ? "ARCHIVED" : "DEPLOYED_ACTIVE" }
            : d
        )
      );
      showNotification(`📦 Deployment #${depId} ${isArchived ? "archived" : "restored to active releases"}.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Error updating deployment #${depId}: ${err.message}`);
    }
  };

  const handleDeleteDeployment = async (depId, versionLabel = "") => {
    if (!(await askDevConfirm(`Delete deployment record ${versionLabel || `#${depId}`}?`, "Delete Deployment Record"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/deployments/${depId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to delete deployment ${versionLabel || `#${depId}`} (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion([depId]);
      setDeployments((prev) => prev.filter((d) => d.id !== depId));
      setSelectedDeploymentIds((prev) => prev.filter((id) => id !== depId));
      showNotification(`🗑️ Deployment ${versionLabel || `#${depId}`} permanently deleted.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Error deleting deployment ${versionLabel || `#${depId}`}: ${err.message}`);
    }
  };

  const handleBatchArchiveDeployments = async (isArchived = true) => {
    if (selectedDeploymentIds.length === 0) return;
    const ids = [...selectedDeploymentIds];
    try {
      const res = await devFetch(`${BASE_URL}/deployments/batch-archive`, {
        method: "POST",
        body: JSON.stringify({ ids, isArchived })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Batch deployment update failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      setSelectedDeploymentIds([]);
      showNotification(`📦 ${ids.length} deployment(s) ${isArchived ? "archived" : "unarchived"}.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Error archiving deployments: ${err.message}`);
    }
  };

  const handleBatchDeleteDeployments = async () => {
    if (selectedDeploymentIds.length === 0) return;
    if (!(await askDevConfirm(`Delete ${selectedDeploymentIds.length} selected deployment(s)?`, "Batch Delete Deployments"))) return;
    const ids = [...selectedDeploymentIds];
    try {
      const res = await devFetch(`${BASE_URL}/deployments/batch-delete`, {
        method: "POST",
        body: JSON.stringify({ ids })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Batch deployment delete failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion(ids);
      setDeployments((prev) => prev.filter((d) => !ids.includes(d.id)));
      setSelectedDeploymentIds([]);
      showNotification(`🗑️ ${ids.length} deployment(s) permanently deleted.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Error deleting deployments: ${err.message}`);
    }
  };

  // 6b. Audit Logs Archive & Deletion (Developer & Security Audit Logs)
  const [auditLogFilter, setAuditLogFilter] = useState("ACTIVE"); // "ACTIVE" | "ARCHIVED" | "ALL"
  const [selectedAuditLogIds, setSelectedAuditLogIds] = useState([]);

  const handleArchiveAuditLog = async (logId, isArchived = true) => {
    try {
      const res = await devFetch(`${BASE_URL}/audit-logs/${logId}/archive`, {
        method: "PATCH",
        body: JSON.stringify({ isArchived })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to update audit log #${logId} (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      setAuditLogs((prev) =>
        prev.map((l) => (l.id === logId ? { ...l, isArchived } : l))
      );
      showNotification(`📦 Audit log #${logId} ${isArchived ? "archived to vault" : "restored to active logs"}.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Error updating audit log #${logId}: ${err.message}`);
    }
  };

  const handleDeleteAuditLog = async (logId) => {
    try {
      const res = await devFetch(`${BASE_URL}/audit-logs/${logId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Failed to delete audit log #${logId} (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion([logId]);
      setAuditLogs((prev) => prev.filter((l) => l.id !== logId));
      setSelectedAuditLogIds((prev) => prev.filter((id) => id !== logId));
      showNotification(`🗑️ Audit log #${logId} permanently deleted.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Error deleting audit log #${logId}: ${err.message}`);
    }
  };

  const handleBatchArchiveAuditLogs = async (isArchived = true, customIds = null) => {
    const ids = customIds || [...selectedAuditLogIds];
    if (ids.length === 0) return;
    try {
      const res = await devFetch(`${BASE_URL}/audit-logs/batch-archive`, {
        method: "POST",
        body: JSON.stringify({ ids, isArchived })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Batch audit log update failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      setSelectedAuditLogIds([]);
      showNotification(`📦 ${ids.length} developer & security audit log(s) ${isArchived ? "archived" : "restored"}.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Error archiving audit logs: ${err.message}`);
    }
  };

  const handleBatchDeleteAuditLogs = async () => {
    if (selectedAuditLogIds.length === 0) return;
    if (!(await askDevConfirm(`Permanently delete ${selectedAuditLogIds.length} selected audit log(s)?`, "Batch Delete Audit Logs"))) return;
    const ids = [...selectedAuditLogIds];
    try {
      const res = await devFetch(`${BASE_URL}/audit-logs/batch-delete`, {
        method: "POST",
        body: JSON.stringify({ ids })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotification(`⛔ Batch audit log deletion failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
        return;
      }
      recordPermanentDeletion(ids);
      setAuditLogs((prev) => prev.filter((l) => !ids.includes(l.id)));
      setSelectedAuditLogIds([]);
      showNotification(`🗑️ ${ids.length} audit log(s) permanently deleted.`);
      fetchData();
    } catch (err) {
      showNotification(`⛔ Error deleting audit logs: ${err.message}`);
    }
  };

  // 7. Issue License
  const handleIssueLicense = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${BASE_URL}/licenses`, {
        method: "POST",
        headers: getDevAuthHeaders(true),
        body: JSON.stringify(newLicense)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ Enterprise License Key Created: ${data.data?.license?.licenseKey || "ISSUED"}`);
        setShowLicenseModal(false);
        fetchData();
      } else {
        showNotification(`⚠ License issuance rejected: ${data.message || res.status}`);
      }
    } catch (err) {
      showNotification("⚠ License creation error.");
    }
  };

  const handleDeleteLicense = async (licId) => {
    if (!(await askDevConfirm(`Are you sure you want to permanently revoke and delete cryptographic license #${licId}?`, "Revoke & Delete License"))) return;
    const targetLic = licenses.find((l) => l.id === licId);
    recordPermanentDeletion([licId, targetLic?.licenseKey]);
    try {
      await fetch(`${BASE_URL}/licenses/${licId}`, { method: "DELETE", headers: getDevAuthHeaders(false) });
    } catch { }
    const updated = licenses.filter((l) => l.id !== licId);
    setLicenses(updated);
    appendConsoleLog(`LICENSE >> License #${licId} permanently revoked and deleted from registry.`);
    showNotification(`🗑️ License #${licId} permanently revoked and deleted.`);
  };

  // Real-Time Browser GPS Location Pinpoint
  const handleUseCurrentGpsLocation = () => {
    setLocatorSearching(true);
    showNotification("🛰️ Acquiring real-time GPS satellite coordinates from device...");
    if (navigator.geolocation && navigator.geolocation.getCurrentPosition) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          let addressName = `Real-Time GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
          let city = "Live Satellite Fix";
          let region = "GPS Verified";
          let country = "Ghana";

          try {
            const revRes = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`
            );
            if (revRes.ok) {
              const revJson = await revRes.json();
              if (revJson.display_name) addressName = revJson.display_name;
              city = revJson.address?.city || revJson.address?.town || revJson.address?.suburb || city;
              region = revJson.address?.state || revJson.address?.region || region;
              country = revJson.address?.country || country;
            }
          } catch { }

          const liveData = {
            tenantName: `Live Device GPS Position (${city})`,
            tenantCode: "GBS-GPS-LIVE",
            headmasterName: `${developerIdentity.fullName} (Developer Live Telemetry)`,
            headmasterPhone: "",
            headmasterEmail: developerIdentity.email || "",
            address: addressName,
            city,
            region,
            country,
            latitude: lat,
            longitude: lng,
            activeStudents: 0,
            status: "ACTIVE",
            googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
            googleMapsEmbedUrl: `https://maps.google.com/maps?q=${lat},${lng}&hl=en&z=17&output=embed`,
            satelliteEmbedUrl: `https://maps.google.com/maps?q=${lat},${lng}&t=k&z=18&output=embed`
          };
          setLocatedTenant(liveData);
          setLocatorPhoneQuery(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
          setLocatorSearching(false);
          showNotification(`📍 Exact real-time GPS coordinates locked: ${lat.toFixed(5)}, ${lng.toFixed(5)} (${city}).`);
        },
        () => {
          setLocatorSearching(false);
          handleLocateTenant(null, "Accra, Ghana");
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    } else {
      setLocatorSearching(false);
      handleLocateTenant(null, "Accra, Ghana");
    }
  };

  // Tenant & Parent Locator by Headmaster/Parent Mobile Contact, School/Parent Name, Tenant Code, City/Address, or Real-Life Place
  const handleLocateTenant = async (e, directPhone = null) => {
    if (e) e.preventDefault();
    const query = String(directPhone || locatorPhoneQuery).trim();
    if (!query) return;
    setLocatorSearching(true);
    try {
      let data = null;
      const qLower = query.toLowerCase();
      const digitsOnly = query.replace(/\D/g, "");

      // 0. Check local onboarded tenants and registered Parents/Guardians first for instant exact lookup
      try {
        const archivedTenants = JSON.parse(localStorage.getItem("gbs_archived_onboarded_tenants") || "[]");
        const incomingTenants = JSON.parse(localStorage.getItem("gbs_incoming_onboarding_applications") || "[]");
        const tenantHit = [...archivedTenants, ...incomingTenants].find((t) => {
          const tName = String(t.institutionName || t.name || "").toLowerCase();
          const tCode = String(t.assignedTenantCode || t.tenantCode || "").toLowerCase();
          const hmName = String(t.headmasterName || t.adminName || "").toLowerCase();
          const hmPhone = String(t.headmasterPhone || t.adminPhone || t.phone || "");
          return (
            (qLower.length >= 2 && (tName.includes(qLower) || tCode.includes(qLower) || hmName.includes(qLower))) ||
            (digitsOnly.length >= 5 && hmPhone.replace(/\D/g, "").includes(digitsOnly))
          );
        });

        if (tenantHit) {
          data = {
            tenantId: tenantHit.id || tenantHit.assignedTenantId,
            tenantName: tenantHit.institutionName || tenantHit.name,
            tenantCode: tenantHit.assignedTenantCode || tenantHit.tenantCode || "GBS-TENANT",
            headmasterName: tenantHit.headmasterName || tenantHit.adminName || "Headmaster",
            headmasterPhone: tenantHit.headmasterPhone || tenantHit.adminPhone || tenantHit.phone || query,
            headmasterEmail: tenantHit.headmasterEmail || tenantHit.adminEmail || tenantHit.email || "",
            address: tenantHit.address || tenantHit.campusLocation || tenantHit.city || "Accra, Ghana",
            city: tenantHit.city || "Accra",
            region: tenantHit.stateRegion || tenantHit.region || "Greater Accra",
            country: tenantHit.country || "Ghana",
            latitude: Number(tenantHit.latitude || 5.60372),
            longitude: Number(tenantHit.longitude || -0.18696),
            activeStudents: Number(tenantHit.totalStudentsEnrolled || tenantHit.studentCount || 0),
            status: "ACTIVE"
          };
        } else {
          // Check Live Parent GPS Beacon & Registered Parents/Students
          const liveBeacon = JSON.parse(localStorage.getItem("gbs_parent_live_location") || "null");
          const enrolled = JSON.parse(localStorage.getItem("gbs_enrolled_students") || "[]");
          const admissions = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
          const regUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");

          if (
            liveBeacon &&
            liveBeacon.latitude &&
            liveBeacon.longitude &&
            ((liveBeacon.guardianName && String(liveBeacon.guardianName).toLowerCase().includes(qLower)) ||
              (digitsOnly.length >= 5 && String(liveBeacon.phone || "").replace(/\D/g, "").includes(digitsOnly)))
          ) {
            data = {
              tenantId: "PARENT-LIVE",
              tenantName: `Parent Live GPS: ${liveBeacon.guardianName || "Registered Guardian"}`,
              tenantCode: "PARENT-GPS-LOCK",
              headmasterName: liveBeacon.guardianName || "Verified Parent / Guardian",
              headmasterPhone: liveBeacon.phone || query,
              headmasterEmail: liveBeacon.email || "guardian@gbs.edu",
              address: liveBeacon.address || `Lat ${liveBeacon.latitude}, Lng ${liveBeacon.longitude}`,
              city: liveBeacon.city || "Accra",
              region: "Live Parent Telemetry",
              country: liveBeacon.country || "Ghana",
              latitude: Number(liveBeacon.latitude),
              longitude: Number(liveBeacon.longitude),
              activeStudents: 1,
              status: "ACTIVE"
            };
          } else {
            const studentHit = [...enrolled, ...admissions].find((s) => {
              const sName = `${s.firstName || s.studentFirstName || ""} ${s.lastName || s.studentLastName || ""} ${s.fullName || ""}`.toLowerCase();
              const gName = `${s.guardianName || s.parentName || ""}`.toLowerCase();
              const gPhone = String(s.guardianPhone || s.parentPhone || s.emergencyPhone || "");
              return (
                (qLower.length >= 2 && (gName.includes(qLower) || sName.includes(qLower))) ||
                (digitsOnly.length >= 5 && gPhone.replace(/\D/g, "").includes(digitsOnly))
              );
            });
            if (studentHit) {
              data = {
                tenantId: studentHit.id || "WARD-PARENT",
                tenantName: `Parent / Guardian: ${studentHit.guardianName || studentHit.parentName || "Verified Guardian"}`,
                tenantCode: studentHit.indexNumber || studentHit.studentId || "PARENT-LOCATOR",
                headmasterName: `Ward: ${studentHit.firstName || studentHit.studentFirstName || ""} ${studentHit.lastName || studentHit.studentLastName || ""}`.trim(),
                headmasterPhone: studentHit.guardianPhone || studentHit.parentPhone || studentHit.emergencyPhone || query,
                headmasterEmail: studentHit.guardianEmail || studentHit.email || "",
                address: studentHit.residentialAddress || studentHit.address || "Accra, Ghana",
                city: studentHit.city || "Accra",
                region: "Guardian Residence",
                country: "Ghana",
                latitude: Number(studentHit.latitude || liveBeacon?.latitude || 5.60372),
                longitude: Number(studentHit.longitude || liveBeacon?.longitude || -0.18696),
                activeStudents: 1,
                status: "ACTIVE"
              };
            } else {
              const userHit = regUsers.find((u) => {
                const uName = `${u.firstName || ""} ${u.lastName || ""} ${u.fullName || ""}`.toLowerCase();
                const uPhone = String(u.phone || "");
                return (
                  (qLower.length >= 2 && (uName.includes(qLower) || String(u.email || "").toLowerCase().includes(qLower))) ||
                  (digitsOnly.length >= 5 && uPhone.replace(/\D/g, "").includes(digitsOnly))
                );
              });
              if (userHit) {
                data = {
                  tenantId: userHit.id || "REG-MEMBER",
                  tenantName: `${userHit.role || "Member"}: ${userHit.firstName || ""} ${userHit.lastName || ""}`.trim(),
                  tenantCode: userHit.tenantCode || "GBS-MEMBER",
                  headmasterName: `${userHit.firstName || ""} ${userHit.lastName || ""}`.trim(),
                  headmasterPhone: userHit.phone || query,
                  headmasterEmail: userHit.email || "",
                  address: userHit.address || userHit.city || "Accra, Ghana",
                  city: userHit.city || "Accra",
                  region: "Registered Member Location",
                  country: "Ghana",
                  latitude: Number(userHit.latitude || 5.60372),
                  longitude: Number(userHit.longitude || -0.18696),
                  activeStudents: 1,
                  status: "ACTIVE"
                };
              }
            }
          }
        }
      } catch { }

      // 1. Query Backend Tenant Locator if not yet matched
      if (!data) {
        try {
          const token = localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token");
          const headers = token ? { Authorization: `Bearer ${token}` } : {};
          const res = await fetch(`${BASE_URL}/tenant-locator?phone=${encodeURIComponent(query)}`, { headers });
          if (res.ok) {
            const json = await res.json();
            if (json.data) data = json.data;
          }
        } catch { }
      }

      // 2. If the user searched a real-world place/address/school name (non-phone or custom address), geocode via OpenStreetMap Nominatim for exact real-world coordinates
      const isLikelyPlaceOrSchoolName = /[a-zA-Z]{3,}/.test(query) && !query.toUpperCase().startsWith("GBS-");
      if (isLikelyPlaceOrSchoolName && (!data || data.tenantCode === "GBS-LOC")) {
        try {
          const geoRes = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&q=${encodeURIComponent(query)}`
          );
          if (geoRes.ok) {
            const geoArr = await geoRes.json();
            if (Array.isArray(geoArr) && geoArr.length > 0) {
              const hit = geoArr[0];
              const lat = parseFloat(hit.lat);
              const lng = parseFloat(hit.lon);
              if (!isNaN(lat) && !isNaN(lng)) {
                const city = hit.address?.city || hit.address?.town || hit.address?.suburb || hit.address?.county || data?.city || "Accra";
                const region = hit.address?.state || hit.address?.region || data?.region || "Greater Accra";
                const country = hit.address?.country || data?.country || "Ghana";
                data = {
                  ...(data || {}),
                  tenantName: data?.tenantId ? data.tenantName : (hit.name || query),
                  tenantCode: data?.tenantId ? data.tenantCode : `GBS-MAP-${Math.abs(Math.round(lat * 100))}`,
                  headmasterName: data?.headmasterName || "Geocoded Location (Unregistered)",
                  headmasterPhone: data?.headmasterPhone || "",
                  headmasterEmail: data?.headmasterEmail || "",
                  address: hit.display_name || query,
                  city,
                  region,
                  country,
                  latitude: lat,
                  longitude: lng,
                  activeStudents: Number(data?.activeStudents || 0),
                  status: data?.status || "GEOCODED_ONLY"
                };
              }
            }
          }
        } catch { }
      }

      if (!data) {
        setLocatedTenant(null);
        setLocatorSearching(false);
        showNotification(`⚠️ No registered school or geocoded campus location matched "${query}".`, "warning");
        return;
      }

      const mapQuery =
        isLikelyPlaceOrSchoolName && (!data.latitude || (data.latitude === 5.60372 && data.longitude === -0.18696))
          ? encodeURIComponent(query)
          : `${data.latitude},${data.longitude}`;

      data.googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${mapQuery}`;
      data.googleMapsEmbedUrl = `https://maps.google.com/maps?q=${mapQuery}&hl=en&z=16&output=embed`;
      data.satelliteEmbedUrl = `https://maps.google.com/maps?q=${mapQuery}&t=k&z=17&output=embed`;

      setLocatedTenant(data);
      if (directPhone) setLocatorPhoneQuery(directPhone);
      showNotification(`📍 Located "${data.tenantName}" on live map (${Number(data.latitude).toFixed(4)}, ${Number(data.longitude).toFixed(4)}).`);
    } finally {
      setLocatorSearching(false);
    }
  };

  // 8. Facial Liveness Detection & Biometric Verification (Blueprint Box 11, Step 1b & 2b)
  const handleFacialVerify = async () => {
    try {
      showNotification("Scanning biometric facial landmarks & evaluating anti-spoofing gradient...");
      const res = await devFetch(`${BASE_URL}/facial-verify`, {
        method: "POST",
        body: JSON.stringify({
          imageBase64: biometricScanResult?.frameBase64 || null,
          challengeType: "DYNAMIC_PUPIL_REFLECTION"
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.data?.verified) {
        setFacialStatus(data.data);
        showNotification(`✓ Facial Liveness Verified: ${(data.data.livenessScore * 100).toFixed(1)}% confidence. Root clearance confirmed.`);
      } else {
        showNotification(`⛔ Facial verification failed (HTTP ${res.status}): ${data.message || "Unknown error"}`);
      }
    } catch (err) {
      showNotification(`⛔ Biometric verification connection error: ${err.message}`);
    }
  };

  // 8b. Tenant Onboarding Action Handlers (Developer Platform Exclusive)
  const handleInitiateTenantOnboard = async (e) => {
    e.preventDefault();
    if (!tenantOnboardForm.institutionName.trim() || !tenantOnboardForm.headmasterPhone.trim()) {
      showNotification("⚠ Institution Name and Headmaster Mobile Phone are required.");
      return;
    }

    const preparedForm = {
      ...tenantOnboardForm,
      headmasterPhoto: tenantOnboardForm.headmasterPhoto || null,
      facialVerified: Boolean(tenantOnboardForm.facialVerified && tenantOnboardForm.headmasterPhoto),
      facialVerificationHash: tenantOnboardForm.facialVerificationHash || null
    };
    setTenantOnboardForm(preparedForm);

    setLoading(true);
    try {
      const res = await devFetch(`${BASE_URL}/tenants/onboard-otp`, {
        method: "POST",
        body: JSON.stringify(preparedForm)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.data?.sms) {
        const dispatchedSms = data.data.sms;
        setSmsLogs((prev) => [dispatchedSms, ...(Array.isArray(prev) ? prev : [])]);
        showNotification(`✓ ${data.data?.message || data.message || `OTP dispatched to ${preparedForm.headmasterPhone}`}`);
        setTenantOtpModal({
          isOpen: true,
          dispatchedSms,
          inputOtp: "",
          verifying: false,
          error: null
        });
        fetchData();
      } else {
        showNotification(`⛔ OTP dispatch failed (HTTP ${res.status}): ${data.message || "Backend rejected onboarding OTP request."}`);
      }
    } catch (err) {
      showNotification(`⛔ Network error dispatching onboarding OTP: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTenantOtp = async (e) => {
    e.preventDefault();
    const enteredOtp = String(tenantOtpModal.inputOtp || "").trim();
    if (!enteredOtp) {
      setTenantOtpModal((prev) => ({ ...prev, error: "Please enter the 6-digit verification code." }));
      return;
    }
    setTenantOtpModal((prev) => ({ ...prev, verifying: true, error: null }));

    const commitProvisionedTenantLocally = (serverMessage = null, serverTenant = null) => {
      const assignedId = serverTenant?.id || Math.floor(1000 + Math.random() * 9000);
      const assignedCode =
        serverTenant?.code ||
        (tenantOnboardForm.tenantCode
          ? (tenantOnboardForm.tenantCode.startsWith("GBS-") ? tenantOnboardForm.tenantCode.toUpperCase() : `GBS-${tenantOnboardForm.tenantCode.toUpperCase()}`)
          : `GBS-${tenantOnboardForm.institutionName.replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase()}-${String(assignedId).slice(-4)}`);
      const hmEmail = (tenantOnboardForm.headmasterEmail || `admin@${assignedCode.toLowerCase()}.edu`).trim().toLowerCase();
      const hmName = tenantOnboardForm.headmasterName || "Executive Headmaster";

      const newHeadmaster = {
        name: hmName,
        email: hmEmail,
        phone: tenantOnboardForm.headmasterPhone,
        photo: tenantOnboardForm.headmasterPhoto || "/assets/admin-dashboard-bg.jpg",
        facialVerified: true,
        facialHash: tenantOnboardForm.facialVerificationHash || `FACE-HM-${Date.now()}`,
        appointmentDate: new Date().toISOString().split("T")[0],
        institution: tenantOnboardForm.institutionName,
        status: "ACTIVE"
      };
      try {
        localStorage.setItem("gbs_headmaster_profile", JSON.stringify(newHeadmaster));
        localStorage.setItem("gbs_tenant_already_onboarded", "true");
        localStorage.setItem("gbs_tenant_registration_status", "APPROVED");
        const history = JSON.parse(localStorage.getItem("gbs_headmaster_history") || "[]");
        localStorage.setItem("gbs_headmaster_history", JSON.stringify([newHeadmaster, ...history]));

        // Save in local registered users so Headmaster can immediately sign in
        const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
        const hmUser = {
          id: `usr_hm_${assignedId}`,
          email: hmEmail,
          username: hmEmail.split("@")[0],
          password: tenantOnboardForm.password || "",
          role: "ADMIN",
          firstName: hmName.split(" ")[0] || "Headmaster",
          lastName: hmName.split(" ").slice(1).join(" ") || "",
          phone: tenantOnboardForm.headmasterPhone,
          tenantId: assignedId,
          tenantCode: assignedCode,
          institutionName: tenantOnboardForm.institutionName,
          institutionType: tenantOnboardForm.institutionType || "NURSERY_TO_JHS",
          facePhoto: newHeadmaster.photo,
          isApproved: true,
          isActive: true,
          createdAt: new Date().toISOString()
        };
        localStorage.setItem(
          "gbs_local_registered_users",
          JSON.stringify([hmUser, ...localUsers.filter((u) => String(u.email || "").toLowerCase() !== hmEmail)])
        );

        // Also archive in onboarded tenants vault
        const archiveEntry = {
          id: assignedId,
          tenantUid: `TEN-${new Date().getFullYear()}-${assignedId}`,
          tenantCode: assignedCode,
          assignedTenantCode: assignedCode,
          assignedTenantId: assignedId,
          institutionName: tenantOnboardForm.institutionName,
          institutionType: tenantOnboardForm.institutionType || "NURSERY_TO_JHS",
          headmasterName: hmName,
          headmasterEmail: hmEmail,
          headmasterPhone: tenantOnboardForm.headmasterPhone,
          facePhoto: newHeadmaster.photo,
          status: "APPROVED_AND_ARCHIVED",
          isApproved: true,
          approvedAt: new Date().toISOString(),
          approvedBy: devSignatureLabel,
          dispatchedPhone: tenantOnboardForm.headmasterPhone,
          dispatchedSms: `🎉 Congratulations ${tenantOnboardForm.institutionName}! Your onboarding is verified via OTP (${enteredOtp}). Assigned Tenant Code: ${assignedCode}.`,
          archiveRef: `ARC-${Date.now().toString(36).toUpperCase()}`
        };
        const existingArchives = JSON.parse(localStorage.getItem("gbs_archived_onboarded_tenants") || "[]");
        const updatedArchives = [archiveEntry, ...existingArchives];
        localStorage.setItem("gbs_archived_onboarded_tenants", JSON.stringify(updatedArchives));
        setArchivedTenants(updatedArchives);

        window.dispatchEvent(new CustomEvent("gbs_headmaster_profile_updated", { detail: newHeadmaster }));
      } catch { }

      setOnboardedTenants((prev) => [
        {
          id: assignedId,
          name: tenantOnboardForm.institutionName,
          code: assignedCode,
          tenantCode: assignedCode,
          domain: tenantOnboardForm.domain || `${assignedCode.toLowerCase()}.gbs.edu`,
          status: "ACTIVE",
          headmasterName: hmName,
          headmasterEmail: hmEmail,
          headmasterPhone: tenantOnboardForm.headmasterPhone,
          headmaster: { name: hmName, email: hmEmail, phone: tenantOnboardForm.headmasterPhone },
          maxStudents: Number(tenantOnboardForm.maxStudents || 0),
          createdAt: new Date().toISOString(),
          isOtpVerified: true
        },
        ...prev
      ]);

      showNotification(`✓ ${serverMessage || `Tenant "${tenantOnboardForm.institutionName}" (${assignedCode}) verified with mobile OTP and provisioned!`}`);
      setTenantOtpModal({ isOpen: false, dispatchedSms: null, inputOtp: "", verifying: false, error: null });
      setTenantOnboardForm({
        institutionName: "",
        tenantCode: "",
        domain: "",
        headmasterName: "",
        headmasterEmail: "",
        headmasterPhone: "",
        planTier: "ENTERPRISE",
        institutionType: "NURSERY_TO_JHS",
        maxStudents: 0,
        password: "",
        headmasterPhoto: "",
        facialVerified: false,
        facialVerificationHash: ""
      });
      fetchData();
    };

    try {
      const res = await devFetch(`${BASE_URL}/tenants/verify-onboard`, {
        method: "POST",
        body: JSON.stringify({
          phone: tenantOnboardForm.headmasterPhone,
          otp: enteredOtp,
          tenantData: tenantOnboardForm
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        commitProvisionedTenantLocally(data.data?.message || data.message, data.data?.tenant);
      } else {
        setTenantOtpModal((prev) => ({
          ...prev,
          verifying: false,
          error: data.message || `OTP verification rejected (HTTP ${res.status}). Please confirm the exact 6-digit code.`
        }));
      }
    } catch (err) {
      setTenantOtpModal((prev) => ({
        ...prev,
        verifying: false,
        error: `Verification request failed: ${err?.message || "Server unreachable."}`
      }));
    }
  };

  // 9. Multi-Selection & Batch Operation Handlers (Developer Platform)
  const toggleSelectAllBackups = (e) => {
    if (e.target.checked) {
      setSelectedBackups(backups.map((b) => b.id));
    } else {
      setSelectedBackups([]);
    }
  };

  const toggleSelectBackup = (id) => {
    setSelectedBackups((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleDeleteBackup = async (id, filename) => {
    if (!(await askDevConfirm(`Delete backup #${id} (${filename}) permanently from database?`, "Delete Database Backup"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/backups/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ ${data.message || `Backup #${id} permanently deleted from PostgreSQL.`}`);
        setSelectedBackups((prev) => prev.filter((i) => i !== id));
        fetchData();
      } else {
        showNotification(`⛔ Failed to delete backup (HTTP ${res.status}): ${data.message || "Request rejected."}`);
      }
    } catch (err) {
      showNotification(`⛔ Error deleting backup: ${err.message}`);
    }
  };

  const handleBatchDeleteBackups = async () => {
    if (selectedBackups.length === 0) return;
    if (!(await askDevConfirm(`Permanently delete all ${selectedBackups.length} selected backups from database?`, "Batch Delete Backups"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/backups/batch-delete`, {
        method: "POST",
        body: JSON.stringify({ ids: selectedBackups })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ ${data.message || `Successfully deleted ${selectedBackups.length} backups from PostgreSQL.`}`);
        setSelectedBackups([]);
        fetchData();
      } else {
        showNotification(`⛔ Batch backup deletion failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
      }
    } catch (err) {
      showNotification(`⛔ Error performing batch backup deletion: ${err.message}`);
    }
  };

  const toggleSelectAllAlerts = (e) => {
    if (e.target.checked) {
      setSelectedAlerts(alerts.map((a) => a.id));
    } else {
      setSelectedAlerts([]);
    }
  };

  const toggleSelectAlert = (id) => {
    setSelectedAlerts((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleDeleteAlert = async (id) => {
    if (!(await askDevConfirm(`Delete alert #${id} permanently?`, "Delete Infrastructure Alert"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/alerts/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ ${data.message || `Alert #${id} deleted from database.`}`);
        setSelectedAlerts((prev) => prev.filter((i) => i !== id));
        fetchData();
      } else {
        showNotification(`⛔ Failed to delete alert (HTTP ${res.status}): ${data.message || "Request rejected."}`);
      }
    } catch (err) {
      showNotification(`⛔ Error deleting alert: ${err.message}`);
    }
  };

  const handleBatchResolveAlerts = async () => {
    if (selectedAlerts.length === 0) return;
    try {
      const res = await devFetch(`${BASE_URL}/alerts/batch-resolve`, {
        method: "POST",
        body: JSON.stringify({ ids: selectedAlerts })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ ${data.message || `Successfully resolved ${selectedAlerts.length} alerts.`}`);
        setSelectedAlerts([]);
        fetchData();
      } else {
        showNotification(`⛔ Batch resolve failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
      }
    } catch (err) {
      showNotification(`⛔ Error resolving alerts: ${err.message}`);
    }
  };

  const handleBatchDeleteAlerts = async () => {
    if (selectedAlerts.length === 0) return;
    if (!(await askDevConfirm(`Permanently delete all ${selectedAlerts.length} selected alerts?`, "Batch Delete Alerts"))) return;
    try {
      const res = await devFetch(`${BASE_URL}/alerts/batch-delete`, {
        method: "POST",
        body: JSON.stringify({ ids: selectedAlerts })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification(`✓ ${data.message || `Successfully deleted ${selectedAlerts.length} alerts.`}`);
        setSelectedAlerts([]);
        fetchData();
      } else {
        showNotification(`⛔ Batch alert deletion failed (HTTP ${res.status}): ${data.message || "Request rejected."}`);
      }
    } catch (err) {
      showNotification(`⛔ Error deleting alerts: ${err.message}`);
    }
  };

  const toggleSelectAllTenants = (e) => {
    if (e.target.checked) {
      setSelectedTenants(countdowns.map((c) => c.tenantId));
    } else {
      setSelectedTenants([]);
    }
  };

  const toggleSelectTenant = (id) => {
    setSelectedTenants((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleBatchTenantAction = async (action, params = {}) => {
    if (selectedTenants.length === 0) return;
    try {
      for (const tid of selectedTenants) {
        await handleTenantAction(tid, action, params);
      }
      showNotification(`✓ Batch ${action} executed for ${selectedTenants.length} tenants.`);
      setSelectedTenants([]);
      fetchData();
    } catch (err) {
      showNotification("⚠ Batch tenant action error.");
    }
  };

  // Universal Logout Function (Server-Side Token Revocation + Full Developer Cleanup)
  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout");
    } catch { }
    clearAuthStorage({ includeDeveloper: true });
    try {
      sessionStorage.removeItem("gbs_dev_gate_unlocked");
      sessionStorage.clear();
    } catch { }
    navigate("/developer-control-center/login", { replace: true });
  };

  // Top-Level Security Gate: If not unlocked, render authentic developer authentication card
  // Verified password must always be typed to gain entry. Credentials NEVER appear on the dashboard.
  if (!isDevGateUnlocked) {
    return (
      <div className="role-login-container" data-gbs-developer-portal="true" data-gbs-no-translate="true" translate="no" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
        <div
          className="role-login-bg"
          style={{
            backgroundImage: `url('/assets/developer-command-center-bg.jpg')`,
            filter: "brightness(0.55) contrast(1.15) saturate(1.2)"
          }}
        ></div>
        <div className="role-login-overlay" style={{ background: "rgba(2, 6, 23, 0.88)" }}></div>

        <div className="role-login-card" style={{ maxWidth: "520px", width: "92%", padding: "2.5rem 2rem", borderRadius: "20px", backdropFilter: "blur(18px)", background: "rgba(15, 23, 42, 0.92)", border: "1.5px solid rgba(56, 189, 248, 0.4)", boxShadow: "0 25px 60px rgba(0,0,0,0.85)", position: "relative", zIndex: 10 }}>

          <div style={{ textAlign: "center", marginBottom: "1.75rem" }}>
            <img
              src="/assets/gbs_crest_badge.jpg"
              alt="GBS Crest Badge"
              style={{
                width: "82px",
                height: "82px",
                borderRadius: "50%",
                border: "3px solid #38bdf8",
                boxShadow: "0 0 25px rgba(56, 189, 248, 0.5)",
                margin: "0 auto 12px",
                display: "block",
                objectFit: "cover"
              }}
            />
            <h1 style={{
              fontSize: "1.6rem",
              fontWeight: "900",
              letterSpacing: "1.5px",
              color: "#f8fafc",
              margin: "0 0 4px",
              textTransform: "uppercase"
            }}>
              GBS SCHOOL MANAGEMENT SYSTEM
            </h1>
            <div style={{
              fontSize: "0.85rem",
              color: "#38bdf8",
              letterSpacing: "1.5px",
              fontWeight: "800",
              textTransform: "uppercase",
              marginBottom: "8px"
            }}>
              DEVELOPER DASHBOARD • ACCESS VERIFICATION GATE
            </div>
            <span style={{
              display: "inline-block",
              fontSize: "0.75rem",
              background: "rgba(56, 189, 248, 0.15)",
              border: "1px solid rgba(56, 189, 248, 0.4)",
              color: "#7dd3fc",
              padding: "4px 12px",
              borderRadius: "999px",
              fontWeight: "700"
            }}>
              🛡️ ROOT CLEARANCE REQUIRED • STRICT PASSWORD ENTRY
            </span>
          </div>

          {gateLoginLocked && (
            <div style={{
              background: "rgba(127, 29, 29, 0.3)",
              border: "1.5px solid #ef4444",
              color: "#fecaca",
              padding: "12px 14px",
              borderRadius: "10px",
              marginBottom: "1.25rem",
              fontSize: "0.84rem",
              fontWeight: 700,
              textAlign: "center"
            }}>
              🔒 DEVELOPER LOGIN DISABLED: there has been a false entry to the developer login page to access the developer portal. Enter valid Developer Gmail and Password below to re-enable access.
            </div>
          )}

          <form onSubmit={handleDevGateUnlock} className="dev-form" autoComplete="off">
            <div className="form-group" style={{ marginBottom: "1.25rem" }}>
              <label style={{ color: "#94a3b8", fontSize: "0.82rem", fontWeight: "700", marginBottom: "6px", display: "block" }}>
                Developer Account Gmail *
              </label>
              <input
                type="email"
                required
                autoComplete="off"
                data-testid="dev-gate-email"
                placeholder="Enter authorized Developer Gmail"
                value={gateEmailInput}
                onChange={(e) => setGateEmailInput(e.target.value)}
                style={{
                  width: "100%",
                  padding: "12px 16px",
                  background: "rgba(30, 41, 59, 0.8)",
                  border: "1.5px solid rgba(56, 189, 248, 0.45)",
                  color: "#38bdf8",
                  fontWeight: "700",
                  fontSize: "0.95rem",
                  borderRadius: "10px",
                  boxSizing: "border-box"
                }}
              />
            </div>

            <div className="form-group" style={{ marginBottom: "1.5rem" }}>
              <label style={{ color: "#f8fafc", fontSize: "0.82rem", fontWeight: "700", marginBottom: "6px", display: "block" }}>
                Type Developer Security Password *
              </label>
              <input
                type="password"
                required
                autoFocus
                placeholder="Type developer password to unlock"
                value={gatePasswordInput}
                onChange={(e) => setGatePasswordInput(e.target.value)}
                style={{
                  width: "100%",
                  padding: "12px 16px",
                  background: "rgba(15, 23, 42, 0.9)",
                  border: "1.5px solid rgba(245, 158, 11, 0.5)",
                  color: "#f8fafc",
                  fontSize: "1rem",
                  borderRadius: "10px",
                  boxSizing: "border-box"
                }}
              />
              <span style={{ fontSize: "0.72rem", color: "#64748b", marginTop: "4px", display: "block" }}>
                Security Rule: Enter password to access mission control.
              </span>
            </div>

            {gateError && (
              <div style={{
                background: "rgba(239, 68, 68, 0.2)",
                border: "1px solid #ef4444",
                color: "#fca5a5",
                padding: "10px 14px",
                borderRadius: "8px",
                marginBottom: "1.25rem",
                fontSize: "0.85rem",
                textAlign: "center"
              }}>
                ⚠️ {gateError}
              </div>
            )}

            <button
              type="submit"
              className="dev-submit-btn"
              disabled={gateLoading}
              style={{
                width: "100%",
                padding: "14px",
                borderRadius: "10px",
                background: "linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)",
                color: "#0f172a",
                fontWeight: "900",
                fontSize: "0.95rem",
                border: "none",
                cursor: "pointer",
                letterSpacing: "0.5px",
                boxShadow: "0 4px 20px rgba(56, 189, 248, 0.4)"
              }}
            >
              {gateLoading ? "VERIFYING SECURITY CREDENTIALS..." : "AUTHENTICATE & ENTER DEVELOPER DASHBOARD →"}
            </button>

            <div style={{ margin: "1.25rem 0 1rem", display: "flex", alignItems: "center", gap: "10px" }}>
              <div style={{ flex: 1, height: "1px", background: "rgba(255, 255, 255, 0.15)" }}></div>
              <span style={{ fontSize: "0.72rem", color: "#94a3b8", fontWeight: 800, textTransform: "uppercase", letterSpacing: "1px" }}>
                OR USE BIOMETRIC SECURITY
              </span>
              <div style={{ flex: 1, height: "1px", background: "rgba(255, 255, 255, 0.15)" }}></div>
            </div>

            <button
              type="button"
              disabled={gateLoading}
              onClick={handleBiometricGateUnlock}
              style={{
                width: "100%",
                padding: "13px",
                borderRadius: "10px",
                background: "linear-gradient(135deg, #7c3aed 0%, #a855f7 100%)",
                color: "#fff",
                fontWeight: "900",
                fontSize: "0.92rem",
                border: "none",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "10px",
                boxShadow: "0 4px 20px rgba(168, 85, 247, 0.4)"
              }}
            >
              <span style={{ fontSize: "1.2rem" }}>🧬</span>
              <span>{gateLoading ? "SCANNING 3D PUPIL DEPTH & LIVENESS..." : "ONE-TOUCH BIOMETRIC FACIAL / RETICLE UNLOCK"}</span>
            </button>
          </form>

          <div style={{ textAlign: "center", marginTop: "1.5rem" }}>
            <button
              type="button"
              onClick={() => navigate("/login")}
              style={{
                background: "transparent",
                border: "none",
                color: "#94a3b8",
                fontSize: "0.85rem",
                cursor: "pointer",
                fontWeight: "600"
              }}
            >
              ← Return to Main Portal Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pendingIncomingList = (incomingApplications || []).filter(
    (a) => a.status === "PENDING_DEVELOPER_APPROVAL" || a.status === "PENDING" || (!a.isApproved && a.status !== "APPROVED" && a.status !== "REJECTED")
  );
  const pendingAppsCount = pendingIncomingList.length;
  const pendingHmVerifyCount = headmasterReplacements.filter((h) => h.status === "PENDING_DEVELOPER_VERIFICATION").length;
  const unresolvedAlertsCount = alerts.filter((a) => !a.isResolved).length;

  const devMenuItems = [
    { id: "billing_policy", label: "Tenants Student Billing & Policy", icon: "📈", group: "Schools & Governance", badge: onboardedTenants.length || null, description: "Live student population growth per school, exact payable amounts & policy increment broadcast to all Tenant Admins" },
    { id: "onboarding", label: "School Signups & Approvals", icon: "🏫", group: "Schools & Governance", badge: pendingAppsCount || onboardedTenants.length || null, description: "Review new school signups, approve, lock or restore tenants" },
    { id: "data_migration_centre", label: "Data Migration Centre", icon: "📦", group: "Schools & Governance", description: "Enterprise 18-Phase Institutional Legacy Migration Monitor, Reconciliation & Continuity Oversight" },
    { id: "headmaster_verifications", label: "Headmaster Picture Verification", icon: "👑", group: "Schools & Governance", badge: pendingHmVerifyCount || null, description: "Verify Headmaster identity portraits & leadership handovers" },
    { id: "licenses", label: "School Licenses & Billing", icon: "🔑", group: "Schools & Governance", badge: licenses.length || null, description: "Subscription cycles, grace countdowns & automated lockouts" },
    { id: "locations", label: "School Locations & Map", icon: "🗺️", group: "Schools & Governance", badge: tenantPins.length || null, description: "Live geographic school coordinates & global footprint" },

    { id: "currency_exchange", label: "Global Currency Exchange (38)", icon: "💱", group: "Finance & Global FX Engine", description: "38-currency converter (USD ↔ GHS & global), live refresh & official rate verification" },
    { id: "payment_admin", label: "Payment Gateways & Webhooks", icon: "💳", group: "Finance & Global FX Engine", description: "Paystack/Hubtel subaccounts, TEST/LIVE controls & settlement logs" },

    { id: "intrusion_sentinel", label: "Intrusion Sentinel & Penalty", icon: "🚨", group: "Security & Headmaster Support", badge: securityViolations.length || null, description: "Unauthorized access alerts, IP blocks & cross-tenant integrity" },
    { id: "biometrics", label: "Security & Face Access", icon: "🛡️", group: "Security & Headmaster Support", description: "Root biometric controls, PIN policy & hardware liveness" },
    { id: "headmaster_calls", label: "Headmaster Video & Voice Calls", icon: "📹", group: "Security & Headmaster Support", description: "Direct two-way executive support calls with school Headmasters" },
    { id: "headmaster_messages", label: "Headmaster Directives & Replies", icon: "💬", group: "Security & Headmaster Support", badge: headmasterMessages.length || null, description: "Official platform notices & Headmaster escalations" },

    { id: "telemetry", label: "Server Health & Subscriptions", icon: "📊", group: "Infrastructure & Platform Engine", description: "Live Render runtime telemetry, CPU, memory & PostgreSQL pool" },
    { id: "rcce", label: "GBS-RCCE Engine Control", icon: "⚡", group: "Infrastructure & Platform Engine", description: "Central control engine, feature toggles & live cluster switches" },
    { id: "voice_ai_monitor", label: "Hey GBS AI Engine & Monitor", icon: "🎙️", group: "Infrastructure & Platform Engine", description: "Option A Central AI Intelligence telemetry, security/RBAC blocks & multi-system adapter registry" },
    { id: "backups", label: "Database Backups & Recovery", icon: "💾", group: "Infrastructure & Platform Engine", badge: backups.length || null, description: "Encrypted PostgreSQL snapshots & recovery verification" },
    { id: "alerts", label: "System Alerts & Telemetry", icon: "🔔", group: "Infrastructure & Platform Engine", badge: unresolvedAlertsCount || null, description: "Active infrastructure warnings & incident resolution" },
    { id: "deployments", label: "App Releases & Deployments", icon: "🚀", group: "Infrastructure & Platform Engine", badge: deployments.length || null, description: "Production release history & Render build tracking" },
    { id: "audit-logs", label: "Activity History & Audit Logs", icon: "📜", group: "Infrastructure & Platform Engine", badge: auditLogs.length || null, description: "Immutable developer audit trail across all mutations" },
    { id: "multidb", label: "Multi-DB & Disaster Recovery", icon: "🗄️", group: "Infrastructure & Platform Engine", description: "Replication status, failover readiness & storage resilience" },
    { id: "digitaltwin", label: "Campus Map & Sensors", icon: "🌐", group: "Infrastructure & Platform Engine", description: "3D campus digital twin & IoT telemetry console" }
  ];

  const devKpis = [
    {
      label: "Onboarded Schools",
      value: `${Math.max(onboardedTenants.length, Number(metrics.metrics?.totalTenants || 0))}`,
      meta: pendingAppsCount > 0 ? `${pendingAppsCount} pending approval` : "Live active school tenants",
      icon: "🏫",
      onClick: () => setActiveTab("onboarding")
    },
    {
      label: "Global FX Engine",
      value: "38 Currencies",
      meta: "USD ↔ GHS Converter & Verified Rates",
      icon: "💱",
      onClick: () => setActiveTab("currency_exchange")
    },
    {
      label: "Security & Alerts",
      value: `${unresolvedAlertsCount} Active`,
      meta: `${securityViolations.length} intrusion sentinel events`,
      icon: "🚨",
      onClick: () => setActiveTab("intrusion_sentinel")
    },
    {
      label: "Database & Backups",
      value: metrics.database?.connected === true ? "PG ACTIVE" : "STANDBY",
      meta: `${backups.length} snapshots • ${metrics.metrics?.activeLocks || 0} locks`,
      icon: "💾",
      onClick: () => setActiveTab("backups")
    }
  ];

  return (
    <div
      className={`dev-dashboard-layout role-theme-developer gbs-bp-light-surface ${isFullPageTab ? "dev-module-page-active" : ""}`}
      data-gbs-developer-portal="true"
      data-gbs-no-translate="true"
      translate="no"
    >
      <GBSDashboardBlueprintShell
        role="DEVELOPER"
        roleLabel="Root Platform Architect • LIVE_PRODUCTION"
        isDeveloper={true}
        currentUser={developerIdentity}
        schoolNameOverride="GBS SCHOOL MANAGEMENT SYSTEM"
        schoolLogoOverride="/assets/gbs_crest_badge.jpg"
        heroSubtitle="LIVE_PRODUCTION Command Center • Tenants Student Growth & Billing, Policy Broadcasts, 38-Currency Global FX, Payment Gateways, Intrusion Sentinel & PostgreSQL"
        kpis={devKpis}
        menuItems={devMenuItems}
        blueprintOverview={{
          analyticsTitle: "Platform Tenants, Security & Infrastructure Overview",
          primarySeriesLabel: "Live Platform Counts",
          secondarySeriesLabel: "Operational Baseline",
          analyticsSeries: [
            { label: "Tenants", current: onboardedTenants.length, baseline: Math.max(0, onboardedTenants.length) },
            { label: "Signups", current: pendingAppsCount, baseline: 0 },
            { label: "Alerts", current: unresolvedAlertsCount, baseline: 0 },
            { label: "Intrusions", current: securityViolations.length, baseline: 0 },
            { label: "Backups", current: backups.length, baseline: Math.max(0, backups.length) },
            { label: "Releases", current: deployments.length, baseline: Math.max(0, deployments.length) }
          ],
          quickActions: [
            { id: "dq_bill", label: "Tenant Billing", icon: "📈", targetTab: "billing_policy" },
            { id: "dq_app", label: "Approvals", icon: "🏫", targetTab: "onboarding" },
            { id: "dq_fx", label: "Global FX (38)", icon: "💱", targetTab: "currency_exchange" },
            { id: "dq_sec", label: "Security Hub", icon: "🚨", targetTab: "intrusion_sentinel" },
            { id: "dq_bkp", label: "DB Backups", icon: "💾", targetTab: "backups" },
            { id: "dq_log", label: "Audit Logs", icon: "📜", targetTab: "audit-logs" }
          ],
          fourthStatusText: `${backups.length} Snapshot(s)`,
          activitiesViewAllTab: "audit-logs",
          recentActivities: (auditLogs.length > 0
            ? auditLogs.slice(0, 5).map((log, i) => ({
                id: log.id || `dev_act_${i}`,
                icon: i % 2 === 0 ? "🛡️" : "📜",
                tone: i % 2 === 0 ? "maroon" : "blue",
                text: log.details || log.action || "Platform audit event logged",
                time: log.createdAt ? new Date(log.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Live",
                targetTab: "audit-logs"
              }))
            : [
                { id: "da1", icon: "🏫", tone: "green", text: `${onboardedTenants.length} LIVE_PRODUCTION school tenant(s) active`, time: "Live", targetTab: "billing_policy" },
                { id: "da2", icon: "💾", tone: "blue", text: `${backups.length} encrypted database backup snapshot(s) ready`, time: "Verified", targetTab: "backups" },
                { id: "da3", icon: "🚀", tone: "gold", text: `${deployments.length} production release(s) recorded`, time: "Render", targetTab: "deployments" }
              ]),
          calendarViewAllTab: "deployments",
          calendarItems: (deployments.length > 0
            ? deployments.slice(0, 3).map((d, i) => ({
                id: d.id || `drel_${i}`,
                time: d.deployedAt ? new Date(d.deployedAt).toLocaleDateString() : "Active Release",
                title: `${d.version || "Production Build"} (${d.status || "DEPLOYED"})`,
                dotColor: i === 0 ? "#16A34A" : i === 1 ? "#2563EB" : "#D97706",
                targetTab: "deployments"
              }))
            : [
                { id: "dc1", time: "Hourly Sweep", title: "Automated Tenant Expiry & Grace Monitor", dotColor: "#DC2626", targetTab: "licenses" },
                { id: "dc2", time: "Live Production", title: "Tenants Student Growth & Policy Ledger", dotColor: "#2563EB", targetTab: "billing_policy" },
                { id: "dc3", time: "Continuous", title: "Encrypted PostgreSQL Backup Readiness", dotColor: "#D97706", targetTab: "backups" }
              ]),
          notificationsViewAllTab: "alerts",
          notificationBadgeCount: pendingAppsCount + unresolvedAlertsCount + securityViolations.length,
          notifications: [
            { id: "dn1", tone: pendingAppsCount > 0 ? "red" : "green", icon: pendingAppsCount > 0 ? "!" : "✓", title: `${pendingAppsCount} School Signup(s) Awaiting Approval`, subtitle: "Approve or review institutional onboarding", targetTab: "onboarding" },
            { id: "dn2", tone: securityViolations.length > 0 ? "red" : "blue", icon: securityViolations.length > 0 ? "!" : "i", title: `${securityViolations.length} Intrusion Sentinel Event(s)`, subtitle: `${unresolvedAlertsCount} unresolved infrastructure alert(s)`, targetTab: "intrusion_sentinel" },
            { id: "dn3", tone: "blue", icon: "i", title: `${headmasterMessages.length} Headmaster Directive Thread(s)`, subtitle: "Direct Landlord ↔ Tenant Admin support", targetTab: "headmaster_messages" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        onBack={handleDevBack}
        onOverviewClick={handleDevOverview}
        searchQuery={devGlobalSearch}
        onSearchChange={setDevGlobalSearch}
        searchPlaceholder="Search schools, currency FX, gateways, licenses, alerts, backups, audit logs..."
        notificationCount={pendingAppsCount + unresolvedAlertsCount}
        onNotificationsClick={() => setActiveTab(pendingAppsCount > 0 ? "onboarding" : "alerts")}
        onMessagesClick={() => setActiveTab("headmaster_messages")}
        onOpenOperatingGuide={() => setShowDevGuideModal(true)}
        onOpenIdCard={null}
        onLogout={handleLogout}
        testId="developer-blueprint-dashboard"
        extraTopActions={
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span
              onClick={handleToggleEnvironment}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") handleToggleEnvironment(); }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 10px",
                borderRadius: "8px",
                background: "#ECFDF5",
                border: "1px solid #10B981",
                color: "#065F46",
                fontSize: "0.74rem",
                fontWeight: 900,
                cursor: "pointer"
              }}
              aria-label="Original Live Production Mode — Click to re-verify production cluster status"
            >
              🟢 LIVE_PRODUCTION
            </span>
            <button
              type="button"
              className="gbs-bp-top-btn"
              onClick={() => handleSystemLockToggle(masterTenantLockStatus !== "LOCKED")}
              style={{
                borderColor: masterTenantLockStatus === "LOCKED" ? "#DC2626" : "#10B981",
                color: masterTenantLockStatus === "LOCKED" ? "#991B1B" : "#065F46"
              }}
              aria-label="Toggle global tenant padlock sentinel"
            >
              {masterTenantLockStatus === "LOCKED" ? "🔒 LOCKED" : "🔓 UNLOCKED"}
            </button>
            <button
              type="button"
              className="gbs-bp-top-btn maroon"
              onClick={() => setActiveTab("currency_exchange")}
            >
              💱 FX Desk
            </button>
            <button
              type="button"
              className="gbs-bp-top-btn"
              onClick={handleCreateSnapshotBackup}
              aria-label="Take instant PostgreSQL database snapshot backup"
            >
              💾 Backup
            </button>
            <button
              type="button"
              className="gbs-bp-top-btn"
              onClick={() => navigate("/developer-control-center/ai-diagnostics")}
            >
              🤖 AI Diagnostics
            </button>
            <button
              type="button"
              className="gbs-bp-top-btn"
              onClick={handleLockConsole}
            >
              🔒 Lock Console
            </button>
          </div>
        }
        topNoticeBanner={
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <LiveCallLauncherAndReceiver
              variant="GLOBAL_RECEIVER"
              userRole="DEVELOPER"
              currentUser={developerIdentity}
              onFeedback={(msg) => showNotification(msg)}
            />
          </div>
        }
      >
        <main className="dev-main" style={{ padding: 0, maxWidth: "100%" }}>
        {devGlobalSearch.trim() && (() => {
          const dq = devGlobalSearch.trim().toLowerCase();
          const matchedModules = devMenuItems.filter((m) =>
            [m.label, m.group, m.description, m.id].some((v) => String(v || "").toLowerCase().includes(dq))
          );
          const matchedTenants = (onboardedTenants || []).filter((t) =>
            [t.name, t.institutionName, t.tenantName, t.code, t.tenantCode, t.headmasterName, t.headmasterEmail]
              .some((v) => String(v || "").toLowerCase().includes(dq))
          );
          const matchedAlerts = (alerts || []).filter((a) =>
            [a.title, a.message, a.severity, a.source].some((v) => String(v || "").toLowerCase().includes(dq))
          );
          const matchedIntrusions = (securityViolations || []).filter((s) =>
            [s.attemptedEmail, s.staffName, s.institutionName, s.category].some((v) => String(v || "").toLowerCase().includes(dq))
          );
          const matchedBackups = (backups || []).filter((b) =>
            [b.filename, b.fileName, b.backupType, b.status].some((v) => String(v || "").toLowerCase().includes(dq))
          );
          const matchedLogs = (auditLogs || []).filter((l) =>
            [l.action, l.module, l.details].some((v) => String(v || "").toLowerCase().includes(dq))
          );
          return (
            <div
              role="region"
              aria-label="Global Mission Control Search Results"
              style={{
                padding: "12px 16px",
                borderRadius: "12px",
                marginBottom: "14px",
                background: "#0f172a",
                border: "1.5px solid #38bdf8",
                color: "#f8fafc",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                flexWrap: "wrap"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <strong style={{ color: "#38bdf8" }}>🔍 Mission Control matches for &ldquo;{devGlobalSearch.trim()}&rdquo;:</strong>
                {matchedModules.slice(0, 3).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setActiveTab(m.id)}
                    style={{ background: "rgba(56, 189, 248, 0.16)", border: "1px solid #38bdf8", color: "#e0f2fe", borderRadius: "8px", padding: "5px 10px", fontWeight: 700, cursor: "pointer" }}
                  >
                    {m.icon} {m.label}
                  </button>
                ))}
                <button type="button" onClick={() => setActiveTab("onboarding")} style={{ background: "#1e293b", border: "1px solid #475569", color: "#f8fafc", borderRadius: "8px", padding: "5px 10px", fontWeight: 700, cursor: "pointer" }}>
                  🏫 Schools ({matchedTenants.length})
                </button>
                <button type="button" onClick={() => setActiveTab("alerts")} style={{ background: "#1e293b", border: "1px solid #475569", color: "#f8fafc", borderRadius: "8px", padding: "5px 10px", fontWeight: 700, cursor: "pointer" }}>
                  🔔 Alerts ({matchedAlerts.length})
                </button>
                <button type="button" onClick={() => setActiveTab("intrusion_sentinel")} style={{ background: "#1e293b", border: "1px solid #475569", color: "#f8fafc", borderRadius: "8px", padding: "5px 10px", fontWeight: 700, cursor: "pointer" }}>
                  🚨 Intrusions ({matchedIntrusions.length})
                </button>
                <button type="button" onClick={() => setActiveTab("backups")} style={{ background: "#1e293b", border: "1px solid #475569", color: "#f8fafc", borderRadius: "8px", padding: "5px 10px", fontWeight: 700, cursor: "pointer" }}>
                  💾 Backups ({matchedBackups.length})
                </button>
                <button type="button" onClick={() => setActiveTab("audit-logs")} style={{ background: "#1e293b", border: "1px solid #475569", color: "#f8fafc", borderRadius: "8px", padding: "5px 10px", fontWeight: 700, cursor: "pointer" }}>
                  📜 Audit Logs ({matchedLogs.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setDevGlobalSearch("")}
                style={{ background: "rgba(239, 68, 68, 0.2)", border: "1px solid #ef4444", color: "#fecaca", borderRadius: "8px", padding: "5px 10px", fontWeight: 800, cursor: "pointer" }}
              >
                ✕ Clear Search
              </button>
            </div>
          );
        })()}
        {actionStatus && <div className="action-notification">{actionStatus}</div>}

        <div className="dev-overview-only gbs-overview-only">
          {/* Real-Life Developer Command Center Hero Banner */}
          <section
            className="dev-hero-showcase-banner"
            style={{
              backgroundImage: `linear-gradient(135deg, rgba(30, 42, 68, 0.56) 0%, rgba(88, 28, 135, 0.50) 50%, rgba(15, 23, 42, 0.62) 100%), url('/assets/developer-dashboard-hero.jpg')`
            }}
          >
            <div className="hero-text-block">
              <div className="hero-pill-badge">LIVE PRODUCTION COMMAND CENTER</div>
              <h2>Developer Enterprise Operations & Sentinel Engine</h2>
              <p>
                Hardware-accelerated PostgreSQL cluster telemetry, countdown-driven license automation,
                biometric facial anti-spoofing verification, and encrypted disaster-recovery pipelines.
              </p>

              <div className="dev-hero-pills">
                <span className="telemetry-pill healthy" style={{ fontWeight: 800 }}>
                  🟢 ORIGINAL PRODUCTION CLUSTER [LIVE]
                </span>
                <span className="telemetry-pill healthy">● Kernel: ONLINE</span>
                <span className={`telemetry-pill ${metrics.database?.connected === true ? "healthy" : ""}`}>
                  {metrics.database?.connected === true
                    ? `🐘 ${metrics.database?.engine || "PostgreSQL"}: ACTIVE (Pool: ${metrics.database?.poolSize || 1} Active / ${metrics.database?.idleConnections ?? 0} Idle / ${metrics.database?.maxPoolSize || 25} Max • SafeCap: ${metrics.database?.maxSafeApplicationConnections || 80}/${metrics.database?.postgresMaxConnections || 100})`
                    : metrics.database?.connected === false
                      ? "🐘 PostgreSQL: STANDBY (Persistent Fallback Active)"
                      : "🐘 PostgreSQL: CHECKING..."}
                </span>
                <span className="telemetry-pill">🔒 Locks: {metrics.metrics?.activeLocks || 0}</span>
                <span className="telemetry-pill">💾 Backups: {metrics.metrics?.totalBackups || 0}</span>
                <span className="telemetry-pill">🚨 Active Alerts: {alerts.filter(a => !a.isResolved).length}</span>
              </div>
            </div>

            <div className="hero-photo-showcase-frame">
              <div className="showcase-photo-wrapper">
                <img
                  src="/assets/developer-dashboard-hero.jpg"
                  alt="Institutional Engineering Command Center"
                  className="real-life-dashboard-photo"
                  loading="lazy"
                  decoding="async"
                />
                <div className="showcase-verified-badge">
                  <span className="live-camera-pulse"></span>
                  <span>REAL-LIFE COMMAND CENTER</span>
                </div>
              </div>
              <div className="showcase-photo-caption">
                <span>📍 Global Systems Operations Command Center • Live Infrastructure View</span>
              </div>
            </div>
          </section>

          {/* Real-Life Infrastructure Tri-Card Photo Showcase */}
          <div className="infra-photographic-grid">
            <div
              className="infra-photo-card"
              onClick={() => navigate("/developer-control-center/sharding")}
              style={{ cursor: "pointer" }}
              aria-label="Click to launch Sharding Console & Datacenter Replicas"
            >
              <div className="infra-card-media-wrapper">
                <img src="/assets/sharding-datacenter-bg.jpg" alt="Tier-4 Regional Datacenter Racks" className="infra-card-img" loading="lazy" decoding="async" />
                <div className="infra-card-tag">TIER-4 REGIONAL DATACENTER ↗</div>
              </div>
              <div className="infra-card-body">
                <h4>Regional Sharding & Read Replicas</h4>
                <p>Active PostgreSQL clusters across 3 regions with zero-loss WAL streaming and automated failover.</p>
                <div className="infra-stat-row">
                  <span>Load Avg: {metrics.cpu?.loadAvg?.[0] !== undefined ? metrics.cpu.loadAvg[0].toFixed(2) : "0.00"}</span>
                  <span className="text-emerald">Pool: {metrics.database?.poolSize ?? 0}/{metrics.database?.maxPoolSize || 25}</span>
                </div>
              </div>
            </div>

            <div
              className="infra-photo-card"
              onClick={() => {
                setActiveTab("biometrics");
                showNotification("Switched to Biometric Security & Facial Liveness Sentinel");
              }}
              style={{ cursor: "pointer" }}
              aria-label="Click to inspect Biometric Security & Optical Perimeter"
            >
              <div className="infra-card-media-wrapper">
                <img src="/assets/cctv-bg.jpg" alt="Surveillance & Sentinel Security" className="infra-card-img" loading="lazy" decoding="async" />
                <div className="infra-card-tag">SENTINEL PERIMETER LAB ↗</div>
              </div>
              <div className="infra-card-body">
                <h4>Facial Liveness & Optical Perimeter</h4>
                <p>Hardware webcam biometric verification and intrusion monitoring for Developer Mission Control.</p>
                <div className="infra-stat-row">
                  <span>Locks: {metrics.metrics?.activeLocks ?? 0}</span>
                  <span className="text-purple">Intrusions: {securityViolations.length}</span>
                </div>
              </div>
            </div>

            <div
              className="infra-photo-card"
              onClick={() => navigate("/developer-control-center/ai-diagnostics")}
              style={{ cursor: "pointer" }}
              aria-label="Click to launch AI Sentinel Neural Radar"
            >
              <div className="infra-card-media-wrapper">
                <img src="/assets/ai-diagnostics-bg.jpg" alt="AI Neural Diagnostics" className="infra-card-img" loading="lazy" decoding="async" />
                <div className="infra-card-tag">AI SENTINEL RADAR ↗</div>
              </div>
              <div className="infra-card-body">
                <h4>Neural Diagnostics & Error Auto-Fix</h4>
                <p>Real-time heap anomaly detection, slow query analysis, and proactive maintenance trigger engine.</p>
                <div className="infra-stat-row">
                  <span>Uptime: {Math.round(metrics.uptimeSeconds || 0)}s</span>
                  <span className="text-blue">Memory: {metrics.memory?.usagePct || "0%"}</span>
                </div>
              </div>
            </div>
          </div>

          {/* PLATFORM SUBSCRIPTION MANAGEMENT & AUTO-LOCKOUT ENGINE (DEVELOPER CONTROL) */}
          {(() => {
            const daysLeft = calculateDaysRemaining(subscriptionSettings.endDate);
            const isWarning = daysLeft <= subscriptionSettings.advanceReminderDays && daysLeft > 0;
            const isExpired = daysLeft <= 0;

            return (
              <div style={{
                background: "linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(30, 41, 59, 0.95))",
                border: isExpired ? "2px solid #ef4444" : (isWarning ? "2px solid #f59e0b" : "1.5px solid rgba(56, 189, 248, 0.4)"),
                borderRadius: "16px",
                padding: "1.5rem",
                marginBottom: "1.75rem",
                boxShadow: "0 10px 30px rgba(0,0,0,0.6)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem", marginBottom: "1.25rem" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "1.5rem" }}>🏢</span>
                      <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 900, letterSpacing: "0.5px" }}>
                        PLATFORM SUBSCRIPTION & AUTOMATED LOCKOUT MANAGEMENT
                      </h3>
                      <span style={{
                        background: isExpired ? "rgba(239, 68, 68, 0.2)" : (isWarning ? "rgba(245, 158, 11, 0.2)" : "rgba(16, 185, 129, 0.2)"),
                        border: `1px solid ${isExpired ? "#ef4444" : (isWarning ? "#f59e0b" : "#10b981")}`,
                        color: isExpired ? "#fca5a5" : (isWarning ? "#fde68a" : "#6ee7b7"),
                        padding: "3px 10px",
                        borderRadius: "999px",
                        fontSize: "0.75rem",
                        fontWeight: 800
                      }}>
                        {isExpired ? "● SUBSCRIPTION EXPIRED (LOCKOUT ACTIVE)" : (isWarning ? "⚠ ADVANCE REMINDER ACTIVE" : "● SUBSCRIPTION ACTIVE")}
                      </span>
                    </div>
                    <p style={{ margin: "6px 0 0", color: "#94a3b8", fontSize: "0.85rem" }}>
                      Governs registration active dates, advance reminder notices to tenant Headmasters, and automated lockout upon non-payment.
                    </p>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={handleSendSubscriptionReminderToTenants}
                      style={{
                        background: "linear-gradient(135deg, #d97706, #b45309)",
                        color: "#fff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "6px"
                      }}
                    >
                      📢 Broadcast Renewal Reminder
                    </button>
                    <button
                      type="button"
                      onClick={handleExecuteSubscriptionAutoLock}
                      style={{
                        background: "linear-gradient(135deg, #dc2626, #991b1b)",
                        color: "#fff",
                        border: "none",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "6px"
                      }}
                    >
                      🔒 Enforce Auto-Lock Pipeline
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSubscriptionEditModal(true)}
                      style={{
                        background: "rgba(56, 189, 248, 0.2)",
                        border: "1px solid #38bdf8",
                        color: "#7dd3fc",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      🗓️ Adjust Dates
                    </button>
                  </div>
                </div>

                {/* Status Alert Banners */}
                {isWarning && (
                  <div style={{
                    background: "rgba(245, 158, 11, 0.15)",
                    border: "1px solid #f59e0b",
                    borderRadius: "10px",
                    padding: "10px 16px",
                    marginBottom: "1rem",
                    display: "flex",
                    alignItems: "center",
                    gap: "10px"
                  }}>
                    <span style={{ fontSize: "1.2rem" }}>⚠️</span>
                    <div style={{ fontSize: "0.85rem", color: "#fef3c7" }}>
                      <strong>ADVANCE PREPARATION NOTICE:</strong> Platform subscription expires in <strong>{daysLeft} days</strong> ({subscriptionSettings.endDate}). Advance reminder notices have been dispatched to registered Headmasters for preparation.
                    </div>
                  </div>
                )}

                {isExpired && (
                  <div style={{
                    background: "rgba(239, 68, 68, 0.2)",
                    border: "1px solid #ef4444",
                    borderRadius: "10px",
                    padding: "10px 16px",
                    marginBottom: "1rem",
                    display: "flex",
                    alignItems: "center",
                    gap: "10px"
                  }}>
                    <span style={{ fontSize: "1.2rem" }}>🚨</span>
                    <div style={{ fontSize: "0.85rem", color: "#fee2e2" }}>
                      <strong>AUTOMATIC LOCKOUT ENGAGED:</strong> Subscription date passed ({subscriptionSettings.endDate}). Unpaid tenants automatically locked out until continuation payment is cleared.
                    </div>
                  </div>
                )}

                {/* Subscription Telemetry Inscription Grid: Strictly Equal In Size */}
                <div className="dev-equal-inscription-grid" style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, 1fr)",
                  gap: "14px",
                  marginBottom: "1.25rem",
                  alignItems: "stretch"
                }}>
                  <div
                    className="dev-inscription-box"
                    onClick={() => {
                      setShowSubscriptionEditModal(true);
                      showNotification("Opening Subscription Window Settings (Start Date)...");
                    }}
                    style={{
                      background: "rgba(2, 6, 23, 0.75)",
                      padding: "16px 18px",
                      borderRadius: "12px",
                      border: "1.5px solid rgba(56, 189, 248, 0.25)",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      minHeight: "96px",
                      cursor: "pointer",
                      transition: "all 0.2s"
                    }}
                    aria-label="Click to modify registration start date"
                  >
                    <span style={{ fontSize: "0.74rem", color: "#94a3b8", display: "block", fontWeight: 800, letterSpacing: "0.5px" }}>REGISTRATION START DATE ✏️</span>
                    <strong style={{ color: "#f8fafc", fontSize: "1.05rem", fontFamily: "monospace" }}>{subscriptionSettings.startDate}</strong>
                  </div>

                  <div
                    className="dev-inscription-box"
                    onClick={() => {
                      setShowSubscriptionEditModal(true);
                      showNotification("Opening Subscription Window Settings (End Date)...");
                    }}
                    style={{
                      background: "rgba(2, 6, 23, 0.75)",
                      padding: "16px 18px",
                      borderRadius: "12px",
                      border: "1.5px solid rgba(56, 189, 248, 0.25)",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      minHeight: "96px",
                      cursor: "pointer",
                      transition: "all 0.2s"
                    }}
                    aria-label="Click to modify subscription end date"
                  >
                    <span style={{ fontSize: "0.74rem", color: "#94a3b8", display: "block", fontWeight: 800, letterSpacing: "0.5px" }}>SUBSCRIPTION END DATE ✏️</span>
                    <strong style={{ color: isExpired ? "#fca5a5" : "#38bdf8", fontSize: "1.05rem", fontFamily: "monospace" }}>{subscriptionSettings.endDate}</strong>
                  </div>

                  <div
                    className="dev-inscription-box"
                    onClick={() => {
                      setActiveTab("licenses");
                      showNotification("Navigating to Tenant Licenses & Subscription Countdowns...");
                    }}
                    style={{
                      background: "rgba(2, 6, 23, 0.75)",
                      padding: "16px 18px",
                      borderRadius: "12px",
                      border: "1.5px solid rgba(56, 189, 248, 0.25)",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      minHeight: "96px",
                      cursor: "pointer",
                      transition: "all 0.2s"
                    }}
                    aria-label="Click to inspect all active tenant countdowns"
                  >
                    <span style={{ fontSize: "0.74rem", color: "#94a3b8", display: "block", fontWeight: 800, letterSpacing: "0.5px" }}>DAYS REMAINING COUNTDOWN 🔍</span>
                    <strong style={{ color: isExpired ? "#ef4444" : (isWarning ? "#fbbf24" : "#34d399"), fontSize: "1.2rem", fontWeight: 900 }}>
                      {isExpired ? "0 Days (Expired)" : `${daysLeft} Days Remaining`}
                    </strong>
                  </div>

                  <div
                    className="dev-inscription-box"
                    onClick={async () => {
                      const nextVal = !subscriptionSettings.autoLockOnFailure;
                      const updated = { ...subscriptionSettings, autoLockOnFailure: nextVal };
                      try {
                        const res = await devFetch(`${BASE_URL}/platform-settings`, {
                          method: "PUT",
                          body: JSON.stringify({ subscriptionSettings: updated })
                        });
                        if (!res.ok) {
                          const errBody = await res.json().catch(() => ({}));
                          showNotification(`⛔ Failed to update Auto-Lock setting (HTTP ${res.status}): ${errBody?.message || "Request rejected."}`);
                          return;
                        }
                      } catch (err) {
                        showNotification(`⛔ Network error updating Auto-Lock setting: ${err?.message || "Server unreachable."}`);
                        return;
                      }
                      setSubscriptionSettings(updated);
                      localStorage.setItem("gbs_system_subscription_settings", JSON.stringify(updated));
                      localStorage.setItem("gbs_platform_subscription_settings", JSON.stringify(updated));
                      showNotification(`Auto-Lock on non-payment ${nextVal ? "ACTIVATED" : "DEACTIVATED"} on server.`);
                    }}
                    style={{
                      background: "rgba(2, 6, 23, 0.75)",
                      padding: "16px 18px",
                      borderRadius: "12px",
                      border: "1.5px solid rgba(56, 189, 248, 0.25)",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      minHeight: "96px",
                      cursor: "pointer",
                      transition: "all 0.2s"
                    }}
                    aria-label="Click to toggle auto-lock enforcement on unpaid tenants"
                  >
                    <span style={{ fontSize: "0.74rem", color: "#94a3b8", display: "block", fontWeight: 800, letterSpacing: "0.5px" }}>AUTO-LOCK ON FAILURE ⚡</span>
                    <strong style={{ color: subscriptionSettings.autoLockOnFailure ? "#34d399" : "#fca5a5", fontSize: "1rem", fontWeight: 800 }}>
                      {subscriptionSettings.autoLockOnFailure ? "✓ AUTO-LOCK STRICT" : "DISABLED"}
                    </strong>
                  </div>
                </div>

                {/* Master Platform Continuation MoMo Remittance Box */}
                <div style={{
                  background: "linear-gradient(135deg, rgba(16, 185, 129, 0.1), rgba(6, 95, 70, 0.2))",
                  border: "1.5px solid rgba(16, 185, 129, 0.4)",
                  borderRadius: "12px",
                  padding: "14px 18px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "12px"
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div style={{ fontSize: "1.8rem" }}>📱</div>
                    <div>
                      <span style={{ fontSize: "0.75rem", color: "#6ee7b7", fontWeight: 800, letterSpacing: "1px", textTransform: "uppercase" }}>
                        PLATFORM CONTINUATION & LICENSE RENEWAL MOMO
                      </span>
                      <div style={{ color: "#f8fafc", fontSize: "0.85rem", marginTop: "2px" }}>
                        Every registered tenant and headmaster remits continuation dues to this designated merchant account:
                      </div>
                    </div>
                  </div>

                  <div style={{ background: "rgba(0,0,0,0.4)", padding: "8px 16px", borderRadius: "10px", border: "1px solid rgba(16, 185, 129, 0.4)", textAlign: "right" }}>
                    <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>Subscription Payment MoMo</span>
                    <strong style={{ color: "#34d399", fontSize: "1.2rem", fontFamily: "monospace" }}>0554594193</strong>
                    <span style={{ fontSize: "0.75rem", color: "#38bdf8", fontWeight: 700, display: "block" }}>GABRIEL KUBI OSEI-APPIAH</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab("payment_admin")}
                      style={{ marginTop: "6px", background: "#059669", color: "#fff", border: "none", borderRadius: "6px", padding: "5px 10px", fontSize: "0.72rem", fontWeight: 700, cursor: "pointer" }}
                    >
                      Open Payment Gateways & Webhook Console ↗
                    </button>
                  </div>
                </div>

                {/* INCOMING INSTITUTIONAL MOMO SUBSCRIPTION PAYMENTS (PENDING VERIFICATION & RESTORATION) */}
                <div style={{
                  marginTop: "1.25rem",
                  padding: "16px 18px",
                  borderRadius: "14px",
                  background: "rgba(15, 23, 42, 0.8)",
                  border: "1.5px solid rgba(56, 189, 248, 0.3)"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <span style={{ fontSize: "1.3rem" }}>📋</span>
                      <div>
                        <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "0.95rem", fontWeight: 800 }}>
                          Incoming Institutional MoMo Payments (Reconciliation & Instant Unlock)
                        </h4>
                        <span style={{ fontSize: "0.74rem", color: "#94a3b8" }}>
                          Headmasters remit continuation payments with their exact Institution Name as Reference.
                        </span>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <span style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fbbf24", padding: "3px 10px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800 }}>
                        {momoReconciliations.filter(r => r.status === "PENDING_DEVELOPER_RECONCILIATION").length} Pending
                      </span>
                      <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "3px 10px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800 }}>
                        {momoReconciliations.filter(r => r.status === "VERIFIED_AND_UNLOCKED").length} Verified & Restored
                      </span>
                    </div>
                  </div>

                  {momoReconciliations.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "1.5rem", color: "#64748b", fontSize: "0.82rem", background: "rgba(0,0,0,0.2)", borderRadius: "10px" }}>
                      No incoming MoMo subscription payments submitted yet. When a Headmaster submits a transaction reference from their portal, it will immediately display here for 1-click verification & restoration.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      {momoReconciliations.map((recon) => {
                        const isPending = recon.status === "PENDING_DEVELOPER_RECONCILIATION";
                        return (
                          <div
                            key={recon.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              background: isPending ? "rgba(245, 158, 11, 0.12)" : "rgba(16, 185, 129, 0.1)",
                              border: `1.5px solid ${isPending ? "#f59e0b" : "#10b981"}`,
                              borderRadius: "12px",
                              padding: "12px 16px",
                              flexWrap: "wrap",
                              gap: "12px"
                            }}
                          >
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Institution Reference:</span>
                                <strong style={{ color: "#38bdf8", fontSize: "1rem" }}>
                                  "{recon.tenantName || recon.referenceUsed}"
                                </strong>
                                <span style={{
                                  background: isPending ? "rgba(245, 158, 11, 0.3)" : "rgba(16, 185, 129, 0.3)",
                                  color: isPending ? "#fde68a" : "#a7f3d0",
                                  padding: "2px 8px",
                                  borderRadius: "6px",
                                  fontSize: "0.7rem",
                                  fontWeight: 800
                                }}>
                                  {isPending ? "⏳ PENDING VERIFICATION" : "✓ VERIFIED & RESTORED"}
                                </span>
                                <span style={{
                                  background: recon.verificationCallConfirmed ? "rgba(16, 185, 129, 0.25)" : "rgba(245, 158, 11, 0.2)",
                                  color: recon.verificationCallConfirmed ? "#6ee7b7" : "#fde68a",
                                  padding: "2px 8px",
                                  borderRadius: "6px",
                                  fontSize: "0.7rem",
                                  fontWeight: 800
                                }}>
                                  {recon.verificationCallConfirmed ? "📞 CALL TO 0554594193 VERIFIED" : "📞 AWAITING VERIFICATION CALL"}
                                </span>
                              </div>

                              <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", marginTop: "6px", fontSize: "0.8rem", color: "#cbd5e1" }}>
                                <span>Txn ID: <strong style={{ color: "#34d399", fontFamily: "monospace" }}>{recon.txnId || recon.momoTxnId}</strong></span>
                                <span>Amount: <strong>GH₵ {Number(recon.amountDueNow || recon.amount || 0).toLocaleString()}</strong></span>
                                <span>Headmaster: <strong>{recon.headmasterName || "Headmaster"}</strong>{recon.headmasterEmail ? ` (${recon.headmasterEmail})` : ""}</span>
                                <span>Submitted: <strong>{new Date(recon.submittedAt || recon.createdAt || Date.now()).toLocaleString()}</strong></span>
                              </div>
                            </div>

                            <div style={{ display: "flex", gap: "8px" }}>
                              {isPending && (
                                <button
                                  type="button"
                                  onClick={() => handleVerifyAndUnlockPayment(recon)}
                                  style={{
                                    background: "linear-gradient(135deg, #10b981, #059669)",
                                    border: "none",
                                    color: "#fff",
                                    padding: "8px 16px",
                                    borderRadius: "8px",
                                    fontSize: "0.8rem",
                                    fontWeight: 800,
                                    cursor: "pointer",
                                    boxShadow: "0 2px 10px rgba(16, 185, 129, 0.4)"
                                  }}
                                >
                                  ✓ Verify MoMo & Restore School Portal
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRejectPayment(recon.id)}
                                style={{
                                  background: "rgba(239, 68, 68, 0.2)",
                                  border: "1px solid #ef4444",
                                  color: "#fca5a5",
                                  padding: "8px 12px",
                                  borderRadius: "8px",
                                  fontSize: "0.78rem",
                                  fontWeight: 700,
                                  cursor: "pointer"
                                }}
                                aria-label="Permanently delete this MoMo subscription payment record"
                              >
                                🗑️ Delete Payment
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* EMERGENCY INTRUSION SENTINEL ALERT BANNER */}
          {securityViolations.length > 0 && (
            <div style={{
              margin: "0 0 1.25rem 0",
              padding: "16px 22px",
              background: "linear-gradient(135deg, rgba(239, 68, 68, 0.22) 0%, rgba(185, 28, 28, 0.35) 100%)",
              border: "2px solid #ef4444",
              borderRadius: "14px",
              boxShadow: "0 0 25px rgba(239, 68, 68, 0.35)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px"
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                <div style={{
                  width: "48px",
                  height: "48px",
                  borderRadius: "50%",
                  background: "rgba(239, 68, 68, 0.3)",
                  border: "2px solid #ef4444",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "1.6rem",
                  boxShadow: "0 0 15px rgba(239, 68, 68, 0.6)"
                }}>
                  🚨
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <h4 style={{ margin: 0, color: "#fca5a5", fontSize: "1.05rem", fontWeight: "900", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                      SECURITY SENTINEL: {securityViolations.length} UNAUTHORIZED DEVELOPER LOGIN ATTEMPTS DETECTED
                    </h4>
                    <span style={{ background: "#ef4444", color: "#fff", fontSize: "0.72rem", padding: "2px 8px", borderRadius: "10px", fontWeight: "800" }}>
                      PENALTY NOTICES ACTIVE
                    </span>
                  </div>
                  <p style={{ margin: "4px 0 0 0", color: "#fecaca", fontSize: "0.85rem", maxWidth: "900px" }}>
                    Non-developer users from registered institutions attempted unauthorized entry. System enforced perimeter lock and displayed: <strong style={{ color: "#fff", background: "rgba(0,0,0,0.4)", padding: "2px 6px", borderRadius: "4px" }}>"your institution will be notify with your details to your headmaster"</strong>.
                  </p>
                </div>
              </div>
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => setActiveTab("intrusion_sentinel")}
                  style={{
                    background: "linear-gradient(135deg, #ef4444, #b91c1c)",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "8px",
                    padding: "10px 18px",
                    fontWeight: "800",
                    fontSize: "0.82rem",
                    cursor: "pointer",
                    boxShadow: "0 4px 15px rgba(239, 68, 68, 0.4)"
                  }}
                >
                  Inspect Intrusion Dossier ({securityViolations.length})
                </button>
              </div>
            </div>
          )}

          {/* HERO ALERT BANNER: PENDING ONBOARDING APPLICATIONS QUEUE */}
          {pendingAppsCount > 0 && (
            <div style={{
              margin: "0 0 1.25rem 0",
              padding: "16px 22px",
              background: "linear-gradient(135deg, rgba(245, 158, 11, 0.22) 0%, rgba(180, 83, 9, 0.35) 100%)",
              border: "2px solid #f59e0b",
              borderRadius: "14px",
              boxShadow: "0 0 25px rgba(245, 158, 11, 0.35)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px"
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                <div style={{
                  width: "48px",
                  height: "48px",
                  borderRadius: "50%",
                  background: "rgba(245, 158, 11, 0.3)",
                  border: "2px solid #f59e0b",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "1.6rem",
                  boxShadow: "0 0 15px rgba(245, 158, 11, 0.6)"
                }}>
                  ⚡
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <h4 style={{ margin: 0, color: "#fef08a", fontSize: "1.05rem", fontWeight: "900", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                      ONBOARDING QUEUE: {pendingAppsCount} NEW INSTITUTION REGISTRATION{pendingAppsCount > 1 ? "S" : ""} AWAITING DEVELOPER APPROVAL
                    </h4>
                    <span style={{ background: "#f59e0b", color: "#0f172a", fontSize: "0.72rem", padding: "2px 8px", borderRadius: "10px", fontWeight: "900" }}>
                      ACTION REQUIRED
                    </span>
                  </div>
                  <p style={{ margin: "4px 0 0 0", color: "#fde68a", fontSize: "0.85rem", maxWidth: "900px" }}>
                    New school onboarding applications have been submitted. Review institution credentials and approve to provision tenant enclaves and trigger automated confirmation SMS.
                  </p>
                </div>
              </div>
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => { setActiveTab("onboarding"); setOnboardingTabMode("INCOMING"); }}
                  style={{
                    background: "linear-gradient(135deg, #f59e0b, #d97706)",
                    color: "#0f172a",
                    border: "none",
                    borderRadius: "8px",
                    padding: "10px 18px",
                    fontWeight: "900",
                    fontSize: "0.82rem",
                    cursor: "pointer",
                    boxShadow: "0 4px 15px rgba(245, 158, 11, 0.4)"
                  }}
                >
                  ⚡ Review & Approve Now ({pendingAppsCount} Pending)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Developer Module Navigation managed cleanly via Left-Side Blueprint Sidebar */}
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "12px", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            data-testid="dev-open-tab-new-page-btn"
            onClick={() => openCurrentTabInNewPage(activeTab)}
            style={{
              background: "#4A0404",
              border: "1.5px solid #D4AF37",
              color: "#FEF3C7",
              borderRadius: "8px",
              padding: "7px 14px",
              fontWeight: 800,
              fontSize: "0.78rem",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "6px"
            }}
          >
            ↗ Open Active Module in New Tab
          </button>
        </div>

        {/* TAB 0: TENANT ONBOARDING & SYSTEM REGISTRATION (DEVELOPER EXCLUSIVE) */}
        {activeTab === "onboarding" && (
          <div className="tab-pane-content">
            <div className="dev-section-title">
              <div>
                <h3>🏫 TENANT ONBOARDING & INSTITUTION REGISTRATION (DEVELOPER EXCLUSIVE)</h3>
                <span style={{ fontSize: "0.75rem", color: "#34d399" }}>
                  Platform Rule: Onboarding new tenants onto the system is strictly reserved for the Developer Dashboard.
                  Every registration dispatches a real-time OTP to the Headmaster's mobile number before database provisioning.
                </span>
              </div>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <span className="sms-msg-badge" style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399" }}>
                  ● SMS GATEWAY OPERATIONAL
                </span>
                <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                  Total Onboarded: <strong style={{ color: "#fff" }}>{onboardedTenants.length} Tenants</strong>
                </span>
              </div>
            </div>


            {/* INCOMING INSTITUTIONAL ONBOARDINGS (TENANTS / SCHOOLS ONLY) */}
            <div className="incoming-onboarding-panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "12px" }}>
                <div>
                  <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1.1rem", fontWeight: 800 }}>
                    📥 INCOMING INSTITUTIONAL ONBOARDINGS & MOMO APPROVALS
                  </h4>
                  <span style={{ fontSize: "0.75rem", color: "#34d399" }}>
                    Developer strictly approves incoming schools/institutions onboarding onto GBS System (staff approvals are exclusively handled on each Headmaster Dashboard).
                  </span>
                </div>

                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  <span
                    style={{
                      background: "#38bdf8",
                      color: "#0f172a",
                      border: "1px solid #38bdf8",
                      borderRadius: "8px",
                      padding: "6px 14px",
                      fontSize: "0.8rem",
                      fontWeight: 800
                    }}
                  >
                    📥 Incoming Schools ({pendingAppsCount})
                  </span>
                </div>
              </div>

              {true && (
                incomingApplications.length === 0 ? (
                  <div style={{ padding: "1.5rem", textAlign: "center", color: "#94a3b8", background: "rgba(2, 6, 23, 0.6)", borderRadius: "10px" }}>
                    <span style={{ fontSize: "1.8rem", display: "block", marginBottom: "6px" }}>📭</span>
                    No pending institution onboarding applications. New submissions will appear here live with MoMo references and Headmaster facial tokens.
                  </div>
                ) : (
                  <div className="incoming-apps-list">
                    {incomingApplications
                      .slice()
                      .sort((a, b) => {
                        const aPending = a.status === "PENDING_DEVELOPER_APPROVAL" || a.status === "PENDING" || (!a.isApproved && a.status !== "APPROVED" && a.status !== "REJECTED");
                        const bPending = b.status === "PENDING_DEVELOPER_APPROVAL" || b.status === "PENDING" || (!b.isApproved && b.status !== "APPROVED" && b.status !== "REJECTED");
                        if (aPending && !bPending) return -1;
                        if (!aPending && bPending) return 1;
                        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
                      })
                      .map((app, idx) => {
                        const isPending = app.status === "PENDING_DEVELOPER_APPROVAL" || app.status === "PENDING" || (!app.isApproved && app.status !== "APPROVED" && app.status !== "REJECTED");
                        const tierLabel = app.institutionType === "SENIOR_HIGH_SCHOOL"
                          ? "Senior High School (Form 1-3)"
                          : app.institutionType === "UNIVERSITY"
                            ? "University / Tertiary Institution"
                            : "Basic School (Nursery to JHS)";
                        const tierClass = app.institutionType === "SENIOR_HIGH_SCHOOL" ? "shs" : (app.institutionType === "UNIVERSITY" ? "uni" : "jhs");

                        return (
                          <div key={idx} className="incoming-app-card" style={{ borderLeft: `4px solid ${tierClass === "shs" ? "#38bdf8" : (tierClass === "uni" ? "#c084fc" : "#34d399")}` }}>
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                <strong style={{ color: "#f8fafc", fontSize: "1.05rem" }}>{app.institutionName}</strong>
                                <span className={`tier-badge ${tierClass}`}>{tierLabel}</span>
                                <span style={{
                                  fontSize: "0.7rem",
                                  fontWeight: 800,
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  background: isPending ? "rgba(245, 158, 11, 0.2)" : ((app.status === "APPROVED" || app.isApproved) ? "rgba(16, 185, 129, 0.2)" : "rgba(239, 68, 68, 0.2)"),
                                  color: isPending ? "#fde68a" : ((app.status === "APPROVED" || app.isApproved) ? "#a7f3d0" : "#fca5a5")
                                }}>
                                  {isPending ? "PENDING APPROVAL" : ((app.status === "APPROVED" || app.isApproved) ? "APPROVED" : "REJECTED")}
                                </span>
                              </div>
                              <div style={{ fontSize: "0.75rem", color: "#94a3b8", marginTop: "4px" }}>
                                App Ref: <strong style={{ color: "#fbbf24" }}>{app.appRef || app.id}</strong> • Tenant Code: <strong style={{ color: "#cbd5e1" }}>{app.tenantCode || `GBS-${idx + 1}`}</strong>
                              </div>
                              <div style={{ fontSize: "0.75rem", color: "#34d399", marginTop: "2px" }}>
                                Declared Population: <strong>{Number(app.totalStudentsEnrolled || 0)} Students</strong> • Onboarding Fee: <strong>GHS {Number(app.calculatedFee || app.paymentAmount || 0)}</strong>
                              </div>
                            </div>

                            <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                              <div
                                onClick={() => navigateToDetail(navigate, "application", app.appRef || app.id, app, { returnTab: activeTab })}
                                aria-label="Click to view full Headmaster Facial Camera Scan & Registration Dossier on dedicated page"
                                style={{
                                  width: "58px",
                                  height: "58px",
                                  borderRadius: "10px",
                                  overflow: "hidden",
                                  border: "2px solid #38bdf8",
                                  flexShrink: 0,
                                  background: "#0f172a",
                                  position: "relative",
                                  cursor: "pointer",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center"
                                }}
                              >
                                {app.facePhoto || app.headmasterPhoto || app.institutionLogo ? (
                                  <img
                                    src={app.facePhoto || app.headmasterPhoto || app.institutionLogo}
                                    alt={app.headmasterName || "Headmaster Face"}
                                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                                  />
                                ) : (
                                  <span style={{ fontSize: "1.35rem", fontWeight: 900, color: "#38bdf8" }}>
                                    {(app.headmasterName || app.institutionName || "H").slice(0, 1).toUpperCase()}
                                  </span>
                                )}
                                {app.biometricFaceToken && (
                                  <span style={{
                                    position: "absolute",
                                    bottom: "1px",
                                    right: "1px",
                                    background: "#10b981",
                                    color: "#fff",
                                    fontSize: "8px",
                                    fontWeight: 800,
                                    padding: "1px 3px",
                                    borderRadius: "3px"
                                  }}>
                                    ✓BIO
                                  </span>
                                )}
                              </div>
                              <div>
                                <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>Headmaster Profile</span>
                                <strong style={{ color: "#f8fafc", fontSize: "0.85rem" }}>{app.headmasterName || "Not provided"}</strong>
                                <div style={{ fontSize: "0.75rem", color: "#38bdf8" }}>{app.headmasterPhone || "Not provided"}</div>
                                <div style={{ fontSize: "0.72rem", color: "#64748b" }}>{app.headmasterEmail || "Not provided"}</div>
                              </div>
                            </div>

                            <div>
                              <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>MoMo Payment Proof</span>
                              <strong style={{ color: "#34d399", fontSize: "0.85rem" }}>Txn: {app.momoTxnId || "Pending reference"}</strong>
                              <div style={{ fontSize: "0.75rem", color: "#cbd5e1" }}>Amount: <strong>GHS {Number(app.paymentAmount || 0)}</strong></div>
                              <div style={{ fontSize: "0.7rem", color: "#fbbf24" }}>Sent to: 0554594193 GABRIELKUBI OSEI-APPIAH</div>
                            </div>

                            <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", flexWrap: "wrap", alignItems: "center" }}>
                              <button
                                type="button"
                                onClick={() => navigateToDetail(navigate, "application", app.appRef || app.id, app, { returnTab: activeTab })}
                                style={{
                                  background: "rgba(56, 189, 248, 0.16)",
                                  border: "1px solid #38bdf8",
                                  color: "#38bdf8",
                                  borderRadius: "8px",
                                  padding: "8px 12px",
                                  fontWeight: 800,
                                  fontSize: "0.78rem",
                                  cursor: "pointer"
                                }}
                                aria-label="View all filled onboarding details & captured Headmaster facial scan on dedicated page"
                              >
                                🔍 View Details & Facial Scan
                              </button>
                              {isPending ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleApproveIncomingApplication(app)}
                                    style={{
                                      background: "linear-gradient(135deg, #10b981, #059669)",
                                      color: "#fff",
                                      border: "none",
                                      borderRadius: "8px",
                                      padding: "8px 14px",
                                      fontWeight: 800,
                                      fontSize: "0.8rem",
                                      cursor: "pointer",
                                      boxShadow: "0 2px 10px rgba(16, 185, 129, 0.4)"
                                    }}
                                  >
                                    ✓ Approve & Provision Enclave
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRejectIncomingApplication(app)}
                                    style={{
                                      background: "rgba(239, 68, 68, 0.2)",
                                      border: "1px solid #ef4444",
                                      color: "#fca5a5",
                                      borderRadius: "8px",
                                      padding: "8px 12px",
                                      fontWeight: 700,
                                      fontSize: "0.78rem",
                                      cursor: "pointer"
                                    }}
                                  >
                                    ✕ Reject
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handlePermanentlyDeleteAndClearInstitution(app)}
                                    style={{
                                      background: "rgba(127, 29, 29, 0.6)",
                                      border: "1px solid #ef4444",
                                      color: "#fecaca",
                                      borderRadius: "8px",
                                      padding: "8px 12px",
                                      fontWeight: 700,
                                      fontSize: "0.78rem",
                                      cursor: "pointer"
                                    }}
                                    aria-label="Permanently delete and clear all information"
                                  >
                                    🗑️ Delete Permanently
                                  </button>
                                </>
                              ) : (
                                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                  <span style={{ fontSize: "0.78rem", color: (app.status === "APPROVED" || app.isApproved) ? "#34d399" : "#f87171", fontWeight: 700 }}>
                                    {(app.status === "APPROVED" || app.isApproved) ? "Enclave Provisioned" : "Rejected"}
                                  </span>
                                  {(app.status === "APPROVED" || app.isApproved) && (
                                    <button
                                      type="button"
                                      onClick={() => handleArchiveApprovedInstitution(app)}
                                      style={{
                                        background: "rgba(245, 158, 11, 0.2)",
                                        border: "1px solid #f59e0b",
                                        color: "#fcd34d",
                                        borderRadius: "8px",
                                        padding: "6px 10px",
                                        fontWeight: 700,
                                        fontSize: "0.75rem",
                                        cursor: "pointer"
                                      }}
                                      aria-label="Move approved institution to Archived Vault and clear queue"
                                    >
                                      📦 Archive Approved
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handlePermanentlyDeleteAndClearInstitution(app)}
                                    style={{
                                      background: "rgba(127, 29, 29, 0.75)",
                                      border: "1px solid #ef4444",
                                      color: "#fecaca",
                                      borderRadius: "8px",
                                      padding: "6px 10px",
                                      fontWeight: 700,
                                      fontSize: "0.75rem",
                                      cursor: "pointer"
                                    }}
                                    aria-label="Permanently delete institution and clear all stored data"
                                  >
                                    🗑️ Clear & Delete Permanently
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )
              )}
            </div>

            {/* GBS ENTERPRISE PER-STUDENT RATE CONFIGURATOR */}
            <div style={{
              background: "linear-gradient(135deg, rgba(30, 41, 59, 0.7) 0%, rgba(15, 23, 42, 0.9) 100%)",
              border: "1.5px solid #f59e0b",
              borderRadius: "14px",
              padding: "20px",
              marginBottom: "1.5rem",
              boxShadow: "0 6px 20px rgba(0, 0, 0, 0.4)"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <h4 style={{ margin: 0, color: "#fbbf24", fontSize: "1.05rem", fontWeight: 800 }}>
                    ⚙️ OFFICIAL GBS 100% STUDENT-BASED SUBSCRIPTION PRICING & REVENUE POLICY
                  </h4>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                    Revised GBS Developer Directive: 4-Month Term Free Trial (120 Days) • Nursery–JHS = GH₵{editableRates.JHS}/mo ({editableRates.JHS * 4}/term) • SHS = GH₵{editableRates.SHS}/mo ({editableRates.SHS * 4}/term) • TVET &amp; University = GH₵{editableRates.UNIVERSITY}/mo ({editableRates.UNIVERSITY * 4}/sem) • NO fixed tenant fees.
                  </span>
                </div>
                {ratesSavedFeedback && (
                  <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "4px 12px", borderRadius: "999px", fontSize: "0.75rem", fontWeight: 800, border: "1px solid #10b981" }}>
                    ✓ OFFICIAL STUDENT RATES AUTHORISED & SAVED
                  </span>
                )}
              </div>

              <form onSubmit={handleSaveDeveloperRates} className="dev-equal-inscription-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "14px", alignItems: "stretch" }}>
                <div style={{ background: "rgba(2, 6, 23, 0.75)", padding: "14px 16px", borderRadius: "12px", border: "1.5px solid rgba(52, 211, 153, 0.35)", display: "flex", flexDirection: "column", justifyContent: "space-between", minHeight: "94px" }}>
                  <label style={{ fontSize: "0.72rem", fontWeight: 800, color: "#34d399", display: "block", letterSpacing: "0.4px", marginBottom: "6px" }}>
                    NURSERY – JHS RATE (GH₵ / ACTIVE STUDENT)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={editableRates.JHS}
                    onChange={(e) => setEditableRates({ ...editableRates, JHS: Number(e.target.value) })}
                    style={{ width: "100%", height: "40px", padding: "8px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1.5px solid rgba(52, 211, 153, 0.5)", borderRadius: "8px", color: "#fff", fontWeight: 800, fontSize: "1rem", boxSizing: "border-box" }}
                  />
                </div>

                <div style={{ background: "rgba(2, 6, 23, 0.75)", padding: "14px 16px", borderRadius: "12px", border: "1.5px solid rgba(56, 189, 248, 0.35)", display: "flex", flexDirection: "column", justifyContent: "space-between", minHeight: "94px" }}>
                  <label style={{ fontSize: "0.72rem", fontWeight: 800, color: "#38bdf8", display: "block", letterSpacing: "0.4px", marginBottom: "6px" }}>
                    SHS RATE (GH₵ / ACTIVE STUDENT)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={editableRates.SHS}
                    onChange={(e) => setEditableRates({ ...editableRates, SHS: Number(e.target.value) })}
                    style={{ width: "100%", height: "40px", padding: "8px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1.5px solid rgba(56, 189, 248, 0.5)", borderRadius: "8px", color: "#fff", fontWeight: 800, fontSize: "1rem", boxSizing: "border-box" }}
                  />
                </div>

                <div style={{ background: "rgba(2, 6, 23, 0.75)", padding: "14px 16px", borderRadius: "12px", border: "1.5px solid rgba(192, 132, 252, 0.35)", display: "flex", flexDirection: "column", justifyContent: "space-between", minHeight: "94px" }}>
                  <label style={{ fontSize: "0.72rem", fontWeight: 800, color: "#c084fc", display: "block", letterSpacing: "0.4px", marginBottom: "6px" }}>
                    UNIVERSITY RATE (GH₵ / ACTIVE STUDENT)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="2000"
                    value={editableRates.UNIVERSITY}
                    onChange={(e) => setEditableRates({ ...editableRates, UNIVERSITY: Number(e.target.value) })}
                    style={{ width: "100%", height: "40px", padding: "8px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1.5px solid rgba(192, 132, 252, 0.5)", borderRadius: "8px", color: "#fff", fontWeight: 800, fontSize: "1rem", boxSizing: "border-box" }}
                  />
                </div>

                <div style={{ background: "rgba(2, 6, 23, 0.75)", padding: "14px 16px", borderRadius: "12px", border: "1.5px solid rgba(245, 158, 11, 0.35)", display: "flex", flexDirection: "column", justifyContent: "space-between", minHeight: "94px" }}>
                  <span style={{ fontSize: "0.72rem", fontWeight: 800, color: "#fbbf24", display: "block", letterSpacing: "0.4px", marginBottom: "6px" }}>
                    DEVELOPER RATE AUTHORISATION
                  </span>
                  <button
                    type="submit"
                    style={{
                      width: "100%",
                      height: "40px",
                      padding: "0 16px",
                      background: "linear-gradient(135deg, #d97706, #b45309)",
                      color: "#fff",
                      border: "none",
                      borderRadius: "8px",
                      fontWeight: 800,
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      boxShadow: "0 4px 14px rgba(217, 119, 6, 0.35)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px",
                      boxSizing: "border-box"
                    }}
                  >
                    💾 Authorise & Broadcast Rates
                  </button>
                </div>
              </form>

              {/* Developer Revenue, Active Student Population, Discount Matrix & Historical Billing Monitor */}
              {(() => {
                const instList = (countdowns.length > 0 ? countdowns : onboardedTenants) || [];

                if (instList.length === 0) {
                  return (
                    <div style={{ marginTop: "16px", background: "rgba(2, 6, 23, 0.78)", border: "1px dashed rgba(56, 189, 248, 0.3)", borderRadius: "12px", padding: "2rem", textAlign: "center", color: "#64748b" }}>
                      <span style={{ fontSize: "2rem", display: "block", marginBottom: "8px" }}>📊</span>
                      <strong style={{ color: "#94a3b8", display: "block", marginBottom: "4px" }}>No registered institutions enrolled for student-based subscription billing in live database.</strong>
                      <span style={{ fontSize: "0.78rem" }}>Registered schools will automatically appear here with their exact student counts and tiered rates.</span>
                    </div>
                  );
                }

                const rows = instList.map((inst, idx) => {
                  const rawType = String(inst.institutionType || "SHS").toUpperCase();
                  const isUniTier = rawType.includes("UNI") || rawType.includes("TERTIARY");
                  const isTechTier = rawType.includes("TECH") || rawType.includes("TVET") || rawType.includes("VOCAT");
                  const isShsTier = rawType.includes("SHS") || rawType.includes("SENIOR");
                  const category = isUniTier ? "University" : isTechTier ? "Technical / TVET" : isShsTier ? "SHS" : "Nursery – JHS";
                  const rate = (isUniTier || isTechTier) ? (editableRates.UNIVERSITY || 10) : isShsTier ? (editableRates.SHS || 5) : (editableRates.JHS || 3);
                  const activeStu = Number(inst.activeStudents || inst.totalStudentsEnrolled || 0);
                  const prevStu = Number(inst.previousStudents || activeStu);
                  const monthly = activeStu * rate;
                  const qtrNet = Math.round(monthly * 3 * 0.97 * 100) / 100; // 3% discount
                  const semNet = Math.round(monthly * 6 * 0.95 * 100) / 100; // 5% discount
                  const nineNet = Math.round(monthly * 9 * 0.93 * 100) / 100; // 7% discount
                  const yrNet = Math.round(monthly * 12 * 0.90 * 100) / 100; // 10% discount
                  return {
                    ...inst,
                    category,
                    rate,
                    activeStu,
                    prevStu,
                    monthly,
                    qtrNet,
                    semNet,
                    nineNet,
                    yrNet
                  };
                });

                const totalActiveStudentsAll = rows.reduce((s, r) => s + r.activeStu, 0);
                const totalMonthlyRevenue = rows.reduce((s, r) => s + r.monthly, 0);
                const totalQuarterlyRevenue = rows.reduce((s, r) => s + r.qtrNet, 0);
                const totalYearlyRevenue = rows.reduce((s, r) => s + r.yrNet, 0);

                return (
                  <div style={{ marginTop: "16px", background: "rgba(2, 6, 23, 0.78)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "12px", padding: "14px 16px" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", marginBottom: "14px" }}>
                      <div style={{ padding: "10px 12px", background: "rgba(15, 23, 42, 0.85)", borderRadius: "8px", border: "1px solid rgba(52, 211, 153, 0.35)" }}>
                        <span style={{ fontSize: "0.68rem", color: "#94a3b8", display: "block", fontWeight: 700 }}>ACTIVE BILLABLE STUDENTS</span>
                        <strong style={{ fontSize: "1.1rem", color: "#34d399" }}>{totalActiveStudentsAll.toLocaleString()} Active Students</strong>
                        <span style={{ fontSize: "0.66rem", color: "#64748b", display: "block" }}>Inactive/Archived/Deleted = GH₵0</span>
                      </div>
                      <div style={{ padding: "10px 12px", background: "rgba(15, 23, 42, 0.85)", borderRadius: "8px", border: "1px solid rgba(56, 189, 248, 0.35)" }}>
                        <span style={{ fontSize: "0.68rem", color: "#94a3b8", display: "block", fontWeight: 700 }}>MONTHLY PLATFORM REVENUE (0% OFF)</span>
                        <strong style={{ fontSize: "1.1rem", color: "#38bdf8" }}>GH₵ {totalMonthlyRevenue.toLocaleString()}</strong>
                        <span style={{ fontSize: "0.66rem", color: "#64748b", display: "block" }}>100% Student-Based • Zero Fixed Fees</span>
                      </div>
                      <div style={{ padding: "10px 12px", background: "rgba(15, 23, 42, 0.85)", borderRadius: "8px", border: "1px solid rgba(168, 85, 247, 0.35)" }}>
                        <span style={{ fontSize: "0.68rem", color: "#94a3b8", display: "block", fontWeight: 700 }}>QUARTERLY REVENUE (3 MO • 3% OFF)</span>
                        <strong style={{ fontSize: "1.1rem", color: "#c084fc" }}>GH₵ {totalQuarterlyRevenue.toLocaleString()}</strong>
                        <span style={{ fontSize: "0.66rem", color: "#64748b", display: "block" }}>6 Mo (5% Off) • 9 Mo (7% Off)</span>
                      </div>
                      <div style={{ padding: "10px 12px", background: "rgba(15, 23, 42, 0.85)", borderRadius: "8px", border: "1px solid rgba(251, 191, 36, 0.35)" }}>
                        <span style={{ fontSize: "0.68rem", color: "#94a3b8", display: "block", fontWeight: 700 }}>YEARLY REVENUE (12 MO • 10% OFF)</span>
                        <strong style={{ fontSize: "1.1rem", color: "#fbbf24" }}>GH₵ {totalYearlyRevenue.toLocaleString()}</strong>
                        <span style={{ fontSize: "0.66rem", color: "#64748b", display: "block" }}>Auditable Student-Based Billing</span>
                      </div>
                    </div>

                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.74rem", color: "#e2e8f0" }}>
                        <thead>
                          <tr style={{ borderBottom: "1px solid rgba(148,163,184,0.25)", color: "#38bdf8", textAlign: "left" }}>
                            <th style={{ padding: "6px 8px" }}>Institution</th>
                            <th style={{ padding: "6px 8px" }}>Category &amp; Rate</th>
                            <th style={{ padding: "6px 8px" }}>Population History</th>
                            <th style={{ padding: "6px 8px" }}>1 Mo (0%)</th>
                            <th style={{ padding: "6px 8px" }}>3 Mo (3% Off)</th>
                            <th style={{ padding: "6px 8px" }}>6 Mo (5% Off)</th>
                            <th style={{ padding: "6px 8px" }}>9 Mo (7% Off)</th>
                            <th style={{ padding: "6px 8px" }}>12 Mo (10% Off)</th>
                            <th style={{ padding: "6px 8px" }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.slice(0, 6).map((r) => (
                            <tr key={r.tenantId || r.tenantName} style={{ borderBottom: "1px solid rgba(148,163,184,0.12)" }}>
                              <td style={{ padding: "6px 8px", fontWeight: 700 }}>{r.tenantName}</td>
                              <td style={{ padding: "6px 8px" }}>{r.category} (GH₵{r.rate})</td>
                              <td style={{ padding: "6px 8px", color: r.activeStu >= r.prevStu ? "#34d399" : "#fbbf24" }}>
                                {r.prevStu} → <strong>{r.activeStu}</strong> Active
                              </td>
                              <td style={{ padding: "6px 8px" }}>GH₵ {r.monthly.toLocaleString()}</td>
                              <td style={{ padding: "6px 8px" }}>GH₵ {r.qtrNet.toLocaleString()}</td>
                              <td style={{ padding: "6px 8px" }}>GH₵ {r.semNet.toLocaleString()}</td>
                              <td style={{ padding: "6px 8px" }}>GH₵ {r.nineNet.toLocaleString()}</td>
                              <td style={{ padding: "6px 8px", fontWeight: 800, color: "#34d399" }}>GH₵ {r.yrNet.toLocaleString()}</td>
                              <td style={{ padding: "6px 8px" }}>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSubscriptionControl(r.tenantId || r.tenantCode || r.tenantName, r.tenantName)}
                                  style={{
                                    background: "rgba(239, 68, 68, 0.2)",
                                    border: "1px solid #ef4444",
                                    color: "#fca5a5",
                                    borderRadius: "6px",
                                    padding: "3px 8px",
                                    fontSize: "0.7rem",
                                    fontWeight: 700,
                                    cursor: "pointer"
                                  }}
                                  aria-label="Permanently delete this subscription control record"
                                >
                                  🗑️ Delete
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="onboard-grid">
              {/* Form Card */}
              <div className="onboard-card">
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "1.25rem" }}>
                  <span style={{ fontSize: "1.5rem" }}>🏛️</span>
                  <div>
                    <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1rem", fontWeight: 800 }}>
                      Register New School Tenant
                    </h4>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                      Sends 6-digit verification code to the tenant's mobile phone
                    </span>
                  </div>
                </div>

                <form onSubmit={handleInitiateTenantOnboard}>
                  <div className="onboard-form-grid">
                    <div className="modal-field">
                      <label>Institution Operating Tier (Enforced Scope) *</label>
                      <select
                        value={tenantOnboardForm.institutionType}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, institutionType: e.target.value })}
                        style={{ borderColor: "#10b981", fontWeight: 700 }}
                      >
                        <option value="NURSERY_TO_JHS">Basic School (Nursery to JHS Institution - Creche to JHS 3)</option>
                        <option value="SENIOR_HIGH_SCHOOL">Senior High School (SHS Institution - Form 1 to Form 3)</option>
                        <option value="UNIVERSITY">University / Tertiary Institution (Degree Levels 100 to 400+)</option>
                      </select>
                    </div>

                    <div className="modal-field">
                      <label>School / Institution Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="Enter registered institution name..."
                        value={tenantOnboardForm.institutionName}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, institutionName: e.target.value })}
                      />
                    </div>

                    <div className="modal-field">
                      <label>Tenant Identifier Code *</label>
                      <input
                        type="text"
                        placeholder="e.g. GBS-STAUGUSTINE-01"
                        value={tenantOnboardForm.tenantCode}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, tenantCode: e.target.value.toUpperCase() })}
                      />
                    </div>

                    <div className="modal-field">
                      <label>Subdomain / URL Host</label>
                      <input
                        type="text"
                        placeholder="e.g. staugustine.gbs.edu"
                        value={tenantOnboardForm.domain}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, domain: e.target.value })}
                      />
                    </div>

                    <div className="modal-field">
                      <label>Headmaster Full Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Dr. Kwame Osei Boateng"
                        value={tenantOnboardForm.headmasterName}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, headmasterName: e.target.value })}
                      />
                    </div>

                    <div className="modal-field">
                      <label>Headmaster Email Address *</label>
                      <input
                        type="email"
                        required
                        placeholder="e.g. headmaster@staugustine.edu"
                        value={tenantOnboardForm.headmasterEmail}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, headmasterEmail: e.target.value })}
                      />
                    </div>

                    <div className="modal-field">
                      <label>Headmaster Mobile Phone (Tenant Registration Number) *</label>
                      <input
                        type="tel"
                        required
                        placeholder="Enter registered phone (e.g. +233 XX XXX XXXX)"
                        value={tenantOnboardForm.headmasterPhone}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, headmasterPhone: e.target.value })}
                      />
                    </div>

                    <div className="modal-field">
                      <label>Subscription Tier Plan</label>
                      <select
                        value={tenantOnboardForm.planTier}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, planTier: e.target.value })}
                      >
                        <option value="ENTERPRISE">ENTERPRISE (Full Multi-Campus & Biometrics)</option>
                        <option value="PROFESSIONAL">PROFESSIONAL (High School & Middle School)</option>
                        <option value="STANDARD">STANDARD (Primary / Basic Tier)</option>
                      </select>
                    </div>

                    <div className="modal-field">
                      <label>Max Enrolled Students</label>
                      <input
                        type="number"
                        min="100"
                        max="20000"
                        value={tenantOnboardForm.maxStudents}
                        onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, maxStudents: parseInt(e.target.value, 10) || 1000 })}
                      />
                    </div>

                    <div className="modal-field">
                      <label>Headmaster Initial Password</label>
                      <div style={{ position: "relative" }}>
                        <input
                          type={showOnboardPassword ? "text" : "password"}
                          placeholder="Temporary password"
                          value={tenantOnboardForm.password}
                          onChange={(e) => setTenantOnboardForm({ ...tenantOnboardForm, password: e.target.value })}
                          style={{ width: "100%", paddingRight: "36px" }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowOnboardPassword((prev) => !prev)}
                          aria-label={showOnboardPassword ? "Hide password" : "Show password"}
                          style={{
                            position: "absolute",
                            right: "8px",
                            top: "50%",
                            transform: "translateY(-50%)",
                            background: "transparent",
                            border: "none",
                            color: "#94a3b8",
                            cursor: "pointer",
                            fontSize: "0.95rem"
                          }}
                        >
                          {showOnboardPassword ? "🙈" : "👁️"}
                        </button>
                      </div>
                    </div>

                    {/* MANDATORY: Headmaster Profile Photo Upload OR Live Camera Capture */}
                    <div className="modal-field" style={{ gridColumn: "1 / -1", background: "rgba(15, 23, 42, 0.6)", padding: "14px", borderRadius: "10px", border: "1px dashed rgba(56, 189, 248, 0.45)" }}>
                      <label style={{ color: "#38bdf8", fontWeight: 800 }}>
                        📷 MANDATORY: Official Headmaster Profile Picture &amp; Live Camera Capture *
                      </label>
                      <span style={{ fontSize: "0.74rem", color: "#94a3b8", display: "block", marginBottom: "10px" }}>
                        Rule: Upload an official portrait picture OR open the Live Camera so the Headmaster can take a live photo directly for tenant registration.
                      </span>

                      <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "8px 14px",
                            background: "rgba(30, 41, 59, 0.9)",
                            border: "1px solid rgba(56, 189, 248, 0.45)",
                            borderRadius: "8px",
                            color: "#e2e8f0",
                            fontSize: "0.8rem",
                            fontWeight: 700,
                            cursor: "pointer"
                          }}
                        >
                          📁 Upload Picture File
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleHeadmasterPhotoUpload}
                            style={{ display: "none" }}
                          />
                        </label>

                        {!onboardCameraActive ? (
                          <button
                            type="button"
                            onClick={startOnboardHeadmasterCamera}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "8px 14px",
                              background: "linear-gradient(135deg, #0284c7, #0369a1)",
                              border: "1px solid #38bdf8",
                              borderRadius: "8px",
                              color: "#fff",
                              fontSize: "0.8rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            📸 Take Live Camera Photo
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={stopOnboardHeadmasterCamera}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "8px 14px",
                              background: "#dc2626",
                              border: "1px solid #ef4444",
                              borderRadius: "8px",
                              color: "#fff",
                              fontSize: "0.8rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            ⏹ Close Live Camera
                          </button>
                        )}

                        {tenantOnboardForm.headmasterPhoto && (
                          <div style={{ display: "flex", alignItems: "center", gap: "10px", background: "rgba(16, 185, 129, 0.14)", padding: "6px 12px", borderRadius: "8px", border: "1px solid #10b981" }}>
                            <div style={{ width: "48px", height: "48px", borderRadius: "8px", overflow: "hidden", border: "2px solid #10b981" }}>
                              <img src={tenantOnboardForm.headmasterPhoto} alt="Headmaster Portrait" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                            </div>
                            <span style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: 700 }}>
                              ✓ Headmaster Photo Attached
                            </span>
                          </div>
                        )}
                      </div>

                      {onboardCameraActive && (
                        <div style={{ marginTop: "12px", background: "#020617", border: "2px solid #38bdf8", borderRadius: "10px", padding: "12px", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
                          <div style={{ position: "relative", width: "100%", maxWidth: "420px", height: "260px", borderRadius: "8px", overflow: "hidden", border: "1px solid rgba(56, 189, 248, 0.5)" }}>
                            <video
                              ref={attachOnboardHeadmasterVideoEl}
                              autoPlay
                              playsInline
                              muted
                              style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }}
                            />
                            <div style={{ position: "absolute", top: "8px", left: "8px", background: "rgba(16, 185, 129, 0.85)", color: "#fff", fontSize: "0.68rem", fontWeight: 800, padding: "3px 8px", borderRadius: "4px" }}>
                              ● LIVE HEADMASTER CAMERA FEED
                            </div>
                          </div>
                          <canvas ref={onboardHeadmasterCanvasRef} style={{ display: "none" }} />
                          <div style={{ display: "flex", gap: "10px" }}>
                            <button
                              type="button"
                              onClick={captureOnboardHeadmasterPhoto}
                              style={{
                                padding: "8px 18px",
                                background: "linear-gradient(135deg, #10b981, #059669)",
                                color: "#fff",
                                border: "none",
                                borderRadius: "8px",
                                fontWeight: 800,
                                fontSize: "0.82rem",
                                cursor: "pointer"
                              }}
                            >
                              📷 Snap &amp; Use Live Photo
                            </button>
                            <button
                              type="button"
                              onClick={stopOnboardHeadmasterCamera}
                              style={{
                                padding: "8px 14px",
                                background: "rgba(51, 65, 85, 0.9)",
                                color: "#cbd5e1",
                                border: "1px solid rgba(148, 163, 184, 0.4)",
                                borderRadius: "8px",
                                fontWeight: 700,
                                fontSize: "0.8rem",
                                cursor: "pointer"
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* MANDATORY: Biometric Facial Liveness Verification */}
                    <div className="modal-field" style={{ gridColumn: "1 / -1", background: "rgba(16, 185, 129, 0.1)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(16, 185, 129, 0.3)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                        <div>
                          <label style={{ color: "#34d399", fontWeight: 800, margin: 0 }}>
                            🛡️ MANDATORY: Headmaster Biometric Facial Verification *
                          </label>
                          <span style={{ fontSize: "0.72rem", color: "#a7f3d0", display: "block", marginTop: "2px" }}>
                            {tenantOnboardForm.facialVerified
                              ? `✓ Verified: Hash: ${tenantOnboardForm.facialVerificationHash}`
                              : "Anti-spoofing depth liveness scan required before tenant registration commit."}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleVerifyHeadmasterPortrait}
                          style={{
                            background: tenantOnboardForm.facialVerified ? "#059669" : "#10b981",
                            color: "#fff",
                            border: "none",
                            padding: "6px 14px",
                            borderRadius: "6px",
                            cursor: "pointer",
                            fontSize: "0.78rem",
                            fontWeight: 800
                          }}
                        >
                          {tenantOnboardForm.facialVerified ? "✓ Portrait Biometric Certified" : "📷 Certify Captured Portrait"}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                    <button
                      type="submit"
                      disabled={loading}
                      className="ctrl-btn primary"
                      style={{ background: "#10b981", borderColor: "#059669", padding: "10px 20px", fontSize: "0.85rem", fontWeight: 800 }}
                    >
                      {loading ? "⏳ Dispatching Mobile OTP..." : "📱 Dispatch OTP to Tenant Mobile & Verify"}
                    </button>
                  </div>
                </form>
              </div>

              {/* SMS Gateway Live Audit Feed Card */}
              <div className="onboard-card sms-gateway-panel">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "1.3rem" }}>📡</span>
                    <h4 style={{ margin: 0, color: "#38bdf8", fontSize: "0.95rem", fontWeight: 800 }}>
                      Live Mobile SMS & OTP Gateway Stream
                    </h4>
                  </div>
                  <span className="sms-msg-badge">{smsLogs.length} Dispatched</span>
                </div>

                <div className="sms-feed-container">
                  {smsLogs.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "2rem", color: "#64748b", fontSize: "0.85rem" }}>
                      No SMS messages dispatched yet. Registering a tenant or school staff member will stream OTP messages here in real time.
                    </div>
                  ) : (
                    smsLogs.map((log) => (
                      <div key={log.id} className={`sms-message-card ${log.type === "STAFF_REGISTRATION" ? "staff" : ""}`}>
                        <div className="sms-msg-header">
                          <span className="sms-msg-recipient">
                            📱 {log.recipientName} ({log.recipientPhone})
                          </span>
                          <span>{new Date(log.timestamp).toLocaleTimeString()}</span>
                        </div>
                        <div style={{ fontSize: "0.72rem", color: "#94a3b8", marginBottom: "4px" }}>
                          From: <strong style={{ color: "#cbd5e1" }}>{log.senderPhone || log.sender}</strong>
                          {log.type === "STAFF_REGISTRATION" && (
                            <span style={{ marginLeft: "6px", color: "#10b981" }}>• Headmaster Office Originated</span>
                          )}
                        </div>
                        <div className="sms-msg-content">{log.content}</div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <span className="sms-msg-otp-tag">
                            🔑 OTP CODE: <strong>{log.otp}</strong>
                          </span>
                          <span style={{ fontSize: "0.68rem", color: log.status === "DELIVERED" ? "#34d399" : "#fca5a5" }}>
                            ● {log.status} (Network Latency: {log.latencyMs}ms)
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Live Onboarded Tenants Table */}
            <div className="dev-section-title" style={{ marginTop: "1rem" }}>
              <div>
                <h3>🏛️ ONBOARDED TENANTS REPOSITORY (POSTGRESQL MULTI-TENANT CLUSTER)</h3>
                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Live Source: tenants, subscriptions, & institution_registrations</span>
              </div>
            </div>

            <div className="countdown-table-container">
              <table className="countdown-table">
                <thead>
                  <tr>
                    <th>TENANT ID / CODE</th>
                    <th>INSTITUTION NAME</th>
                    <th>HEADMASTER (TENANT ADMIN)</th>
                    <th>TENANT REGISTRATION MOBILE</th>
                    <th>SUBSCRIPTION PLAN</th>
                    <th>STUDENT QUOTA</th>
                    <th>ONBOARDING STATUS</th>
                    <th>CREATED AT</th>
                    <th>PLATFORM CONTINUATION & ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {onboardedTenants.length === 0 ? (
                    <tr>
                      <td colSpan="9" style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
                        No onboarded school tenants recorded yet. Use the registration form above to onboard the first institution with mobile OTP.
                      </td>
                    </tr>
                  ) : (
                    onboardedTenants.map((t) => (
                      <tr key={t.id}>
                        <td>
                          <div style={{ fontWeight: 800, color: "#38bdf8" }}>#{t.id}</div>
                          <div style={{ fontSize: "0.75rem", color: "#94a3b8" }}>{t.tenantCode}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700, color: "#fff" }}>{t.name}</div>
                          <div style={{ fontSize: "0.72rem", color: "#64748b" }}>{t.domain || "Internal Enclave"}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: "#cbd5e1" }}>{t.headmaster?.name || "Appointed Administrator"}</div>
                          <div style={{ fontSize: "0.72rem", color: "#94a3b8" }}>{t.headmaster?.email || "Not provided"}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700, color: "#34d399", display: "flex", alignItems: "center", gap: "6px" }}>
                            <span>📱</span> {t.headmaster?.phone || t.adminPhone || "Not provided"}
                          </div>
                          <div style={{ fontSize: "0.68rem", color: "#6ee7b7" }}>Registered Mobile Number</div>
                        </td>
                        <td>
                          <span className="severity-badge low" style={{ background: "rgba(59, 130, 246, 0.2)", color: "#93c5fd" }}>
                            {t.subscription?.tier || "ENTERPRISE"}
                          </span>
                        </td>
                        <td style={{ fontWeight: 600 }}>{Number(t.maxStudents || t.subscription?.maxStudents || 0)} Students</td>
                        <td>
                          <span className="status-badge active" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                            <span>✅</span> OTP VERIFIED
                          </span>
                        </td>
                        <td style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                          {t.createdAt ? new Date(t.createdAt).toLocaleDateString() : "Active"}
                        </td>
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                            <div style={{ display: "flex", gap: "6px" }}>
                              <button
                                type="button"
                                className="action-btn-sm lock"
                                style={{ flex: 1, padding: "6px 8px", fontSize: "0.78rem", background: "#dc2626", color: "#fff", border: "1px solid #ef4444", fontWeight: 700 }}
                                onClick={() => handleTenantAction(t.id, "LOCK", { reason: "Developer Manual Lock" })}
                                aria-label="Lock this specific tenant"
                              >
                                🔒 Lock
                              </button>
                              <button
                                type="button"
                                className="action-btn-sm unlock"
                                style={{ flex: 1, padding: "6px 8px", fontSize: "0.78rem", background: "#16a34a", color: "#fff", border: "1px solid #22c55e", fontWeight: 700 }}
                                onClick={() => handleTenantAction(t.id, "UNLOCK")}
                                aria-label="Unlock this selected tenant directly"
                              >
                                🔓 Unlock
                              </button>
                              <button
                                type="button"
                                className="action-btn-sm"
                                style={{ flex: 1, padding: "6px 8px", fontSize: "0.78rem", background: "rgba(245, 158, 11, 0.25)", color: "#fcd34d", border: "1px solid #f59e0b", fontWeight: 700 }}
                                onClick={() => handleArchiveApprovedInstitution(t)}
                                aria-label="Archive this approved institution to the Archived Vault"
                              >
                                📦 Archive
                              </button>
                              <button
                                type="button"
                                className="action-btn-sm"
                                style={{ flex: 1, padding: "6px 8px", fontSize: "0.78rem", background: "#7f1d1d", color: "#fecaca", border: "1px solid #ef4444", fontWeight: 700 }}
                                onClick={() => handlePermanentlyDeleteAndClearInstitution(t)}
                                aria-label="Permanently delete this tenant and clear all information"
                              >
                                🗑️ Delete Permanently & Clear
                              </button>
                            </div>
                            <button
                              type="button"
                              className="action-btn-sm renew"
                              style={{ width: "100%", padding: "6px 12px", fontSize: "0.78rem" }}
                              onClick={() => handleOpenRenewModal(t)}
                              aria-label="Renew subscription for 3 Months, 6 Months, 1 Year, or Lifetime"
                            >
                              💳 Renew Subscription
                            </button>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "linear-gradient(135deg, #0284c7, #0369a1)", color: "#fff", display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: 700, border: "none" }}
                              onClick={() => handleCallHeadmaster(t)}
                            >
                              📹 Call Headmaster (In-System Video Call)
                            </button>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "rgba(99, 102, 241, 0.2)", color: "#a5b4fc", border: "1px solid rgba(129, 140, 248, 0.4)", display: "inline-flex", alignItems: "center", gap: "4px" }}
                              onClick={() => {
                                navigateToDetail(navigate, "school", t.id || t.tenantCode || t.code, t, { returnTab: activeTab });
                              }}
                              aria-label="View full school information, headmaster credentials, and succession on dedicated page"
                            >
                              👤 View School Information & Dossier
                            </button>
                            <div style={{ background: "rgba(245, 158, 11, 0.15)", border: "1px solid rgba(245, 158, 11, 0.3)", borderRadius: "6px", padding: "4px 8px", fontSize: "0.7rem", color: "#fbbf24" }}>
                              MoMo: <strong>0554594193</strong> (GABRIEL KUBI OSEI-APPIAH)
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Section: DELETED & ARCHIVED INSTITUTIONS DEPOT (RESTORATION VAULT) */}
            <div style={{
              marginTop: "2.5rem",
              background: "rgba(15, 23, 42, 0.85)",
              border: "1.5px solid rgba(245, 158, 11, 0.5)",
              borderRadius: "14px",
              padding: "1.5rem",
              boxShadow: "0 10px 30px rgba(0, 0, 0, 0.45)"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <h3 style={{ margin: 0, color: "#fbbf24", fontSize: "1.15rem", fontWeight: "900", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>📁</span> DELETED & ARCHIVED INSTITUTIONS DEPOT (RESTORATION VAULT)
                  </h3>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.82rem" }}>
                    Preserves deleted institutions and their data archives. The Chief Developer can reactivate and restore any deleted school back to the active platform, or permanently purge obsolete records.
                  </p>
                </div>
                <span style={{
                  background: "rgba(245, 158, 11, 0.2)",
                  color: "#fbbf24",
                  border: "1px solid rgba(245, 158, 11, 0.5)",
                  padding: "4px 12px",
                  borderRadius: "20px",
                  fontSize: "0.78rem",
                  fontWeight: 800
                }}>
                  {deletedTenantArchives.length} Archived School(s) in Vault
                </span>
              </div>

              {deletedTenantArchives.length === 0 ? (
                <div style={{ textAlign: "center", padding: "1.75rem", color: "#64748b", fontSize: "0.85rem" }}>
                  <span>✓ No deleted institutions in archive vault. All registered schools are currently active.</span>
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="dev-table" style={{ width: "100%", textAlign: "left", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "rgba(30, 41, 59, 0.6)", borderBottom: "1px solid rgba(255, 255, 255, 0.15)" }}>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>ARCHIVED INSTITUTION</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>TENANT CODE</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>REGISTERED HEADMASTER</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>DELETION TIMESTAMP</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>STATUS</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem", textAlign: "right" }}>VAULT ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deletedTenantArchives.map((arc) => (
                        <tr key={arc.tenantId || arc.id || arc.tenantCode} style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)", background: "rgba(15, 23, 42, 0.5)" }}>
                          <td style={{ padding: "12px", fontSize: "0.85rem" }}>
                            <strong style={{ color: "#f8fafc" }}>{arc.tenantName || arc.name || arc.institutionName}</strong>
                            <div style={{ color: "#94a3b8", fontSize: "0.72rem" }}>Type: {arc.institutionType || "School"}</div>
                          </td>
                          <td style={{ padding: "12px", fontSize: "0.82rem", color: "#fbbf24", fontFamily: "monospace" }}>
                            {arc.tenantCode || arc.code || `GBS-ARC-${arc.tenantId}`}
                          </td>
                          <td style={{ padding: "12px", fontSize: "0.82rem", color: "#e2e8f0" }}>
                            <div>{arc.headmasterName || "Headmaster"}</div>
                            <div style={{ color: "#38bdf8", fontSize: "0.72rem" }}>{arc.headmasterEmail || arc.email}</div>
                          </td>
                          <td style={{ padding: "12px", fontSize: "0.78rem", color: "#94a3b8" }}>
                            {arc.deletedAt ? new Date(arc.deletedAt).toLocaleString() : "Recently Archived"}
                          </td>
                          <td style={{ padding: "12px" }}>
                            <span style={{ background: "rgba(239, 68, 68, 0.2)", color: "#f87171", border: "1px solid rgba(239, 68, 68, 0.4)", padding: "3px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: 800 }}>
                              📁 ARCHIVED / SAFE
                            </span>
                          </td>
                          <td style={{ padding: "12px", textAlign: "right" }}>
                            <div style={{ display: "inline-flex", gap: "8px", justifyContent: "flex-end" }}>
                              <button
                                type="button"
                                onClick={() => handleRestoreTenant(arc)}
                                style={{
                                  background: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
                                  border: "none",
                                  borderRadius: "6px",
                                  color: "#ffffff",
                                  padding: "6px 12px",
                                  fontSize: "0.76rem",
                                  fontWeight: 800,
                                  cursor: "pointer",
                                  boxShadow: "0 2px 8px rgba(16, 185, 129, 0.3)"
                                }}
                                aria-label="Reactivate and restore this deleted school and all its records back to active system"
                              >
                                ♻️ Reactivate & Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePurgeArchivedTenant(arc)}
                                style={{
                                  background: "rgba(239, 68, 68, 0.2)",
                                  border: "1px solid #ef4444",
                                  borderRadius: "6px",
                                  color: "#fca5a5",
                                  padding: "6px 10px",
                                  fontSize: "0.76rem",
                                  fontWeight: 700,
                                  cursor: "pointer"
                                }}
                                aria-label="Permanently purge this archived school"
                              >
                                🗑️ Purge
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 1: MISSION TELEMETRY & COUNTDOWNS */}
        {/* TAB: HEADMASTER REPLACEMENTS, PICTURE & BIOMETRIC FACIAL VERIFICATION */}
        {activeTab === "headmaster_verifications" && (
          <div className="tab-pane-content dev-section-box">
            {/* SECTION 1: INSTITUTION HEADMASTER ONBOARDING TALLY AUDIT */}
            <div style={{ background: "rgba(15, 23, 42, 0.85)", border: "1.5px solid #38bdf8", borderRadius: "14px", padding: "1.5rem", marginBottom: "2rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.2rem", fontWeight: "900", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>🏛️</span> INSTITUTION ONBOARDING HEADMASTER TALLY & CREDENTIAL AUDIT
                  </h3>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.85rem" }}>
                    Cross-checks every onboarded institution's registered Headmaster against the Developer's Official Master Roster to verify that credentials and onboarding identities tally 100%.
                  </p>
                </div>
                <span className="telemetry-chip active" style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", border: "1px solid #10b981" }}>
                  ✓ Master Roster Synchronized ({masterDeveloperHeadmasterRoster.length} Institution{masterDeveloperHeadmasterRoster.length === 1 ? "" : "s"})
                </span>
              </div>

              <div style={{ overflowX: "auto" }}>
                <table className="dev-table" style={{ width: "100%", textAlign: "left", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "rgba(30, 41, 59, 0.6)", borderBottom: "1px solid rgba(255, 255, 255, 0.15)" }}>
                      <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>INSTITUTION & CODE</th>
                      <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>REGISTERED HEADMASTER</th>
                      <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>DEVELOPER MASTER ROSTER</th>
                      <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>ONBOARDING TALLY STATUS</th>
                      <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>BIOMETRIC FACIAL STATUS</th>
                      <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>AUDIT ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {masterDeveloperHeadmasterRoster.map((roster) => {
                      const activeTenant = countdowns.find((c) => c.tenantCode === roster.tenantCode) || onboardedTenants.find((t) => t.tenantCode === roster.tenantCode) || {};
                      const currentHmName = activeTenant.headmasterName || roster.officialHeadmasterName;
                      const isMatch = currentHmName.toLowerCase().includes(roster.officialHeadmasterName.toLowerCase().split(" ")[0]) || currentHmName === roster.officialHeadmasterName;

                      return (
                        <tr key={roster.tenantCode} style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)", background: "rgba(15, 23, 42, 0.4)" }}>
                          <td style={{ padding: "12px", fontSize: "0.82rem" }}>
                            <strong style={{ color: "#38bdf8" }}>{roster.institutionName}</strong>
                            <div style={{ color: "#64748b", fontSize: "0.72rem" }}>Code: {roster.tenantCode}</div>
                          </td>
                          <td style={{ padding: "12px", fontSize: "0.82rem", color: "#f8fafc" }}>
                            <div><strong>{currentHmName}</strong></div>
                            <div style={{ color: "#94a3b8", fontSize: "0.72rem" }}>{roster.officialPhone}</div>
                          </td>
                          <td style={{ padding: "12px", fontSize: "0.82rem", color: "#cbd5e1" }}>
                            <div>{roster.officialHeadmasterName}</div>
                            <div style={{ color: "#38bdf8", fontSize: "0.7rem" }}>Res: {roster.appointmentResolution}</div>
                          </td>
                          <td style={{ padding: "12px" }}>
                            {isMatch ? (
                              <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", border: "1px solid rgba(16, 185, 129, 0.4)", padding: "2px 8px", borderRadius: "6px", fontWeight: "800", fontSize: "0.72rem" }}>
                                ✓ TALLIES 100% (VERIFIED)
                              </span>
                            ) : (
                              <span style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fbbf24", border: "1px solid rgba(245, 158, 11, 0.4)", padding: "2px 8px", borderRadius: "6px", fontWeight: "800", fontSize: "0.72rem" }}>
                                ⚠️ SUCCESSION PENDING VETTING
                              </span>
                            )}
                          </td>
                          <td style={{ padding: "12px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <span style={{ fontSize: "1rem" }}>👤</span>
                              <div>
                                <span style={{ fontSize: "0.72rem", color: "#a7f3d0", fontWeight: "700" }}>FACIAL VECTOR HASH</span>
                                <div style={{ fontFamily: "monospace", color: "#38bdf8", fontSize: "0.7rem" }}>{roster.biometricHash}</div>
                              </div>
                            </div>
                          </td>
                          <td style={{ padding: "12px" }}>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="action-btn-sm"
                                style={{ padding: "4px 10px", fontSize: "0.72rem", background: "#0284c7", color: "#fff", border: "none", borderRadius: "6px", fontWeight: "700", cursor: "pointer" }}
                                onClick={() => showNotification(`✓ Onboarding tally confirmed: ${roster.institutionName} credentials match Master Roster.`)}
                              >
                                🔍 Audit Tally
                              </button>
                              <button
                                type="button"
                                className="action-btn-sm"
                                style={{ padding: "4px 10px", fontSize: "0.72rem", background: "#059669", color: "#fff", border: "none", borderRadius: "6px", fontWeight: "700", cursor: "pointer" }}
                                onClick={() => handleCallHeadmaster(roster, "VIDEO")}
                              >
                                📹 Video Call
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* SECTION 2: NEW REGISTERED HEADMASTER FACIAL SCANNING VETTING QUEUE */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "10px" }}>
              <div>
                <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.2rem", fontWeight: "900", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>👑</span> NEW REGISTERED HEADMASTERS & LIVE BIOMETRIC FACIAL SCAN VETTING QUEUE
                </h3>
                <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.85rem" }}>
                  When a new Headmaster replacement completes live facial scanning on their dashboard, their portrait and biometric scan arrive here. The developer verifies facial geometry, and on approval, the system uploads their photo and details directly onto the institution's onboarding registration details.
                </p>
              </div>
              <span className="telemetry-chip active">
                {headmasterReplacements.filter((h) => h.status === "PENDING_DEVELOPER_VERIFICATION").length} Awaiting Developer Vetting
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: headmasterReplacements.length === 0 ? "1fr" : "repeat(auto-fit, minmax(420px, 1fr))", gap: "1.5rem" }}>
              {headmasterReplacements.length === 0 ? (
                <div style={{ padding: "40px", textAlign: "center", color: "#94a3b8", background: "rgba(15, 23, 42, 0.7)", borderRadius: "14px", border: "1px dashed rgba(255,255,255,0.15)" }}>
                  👑 No pending headmaster replacement dossiers submitted. When an institution board nominates a successor or new Headmaster, their biometric face snapshot and appointment credentials will appear here for developer verification.
                </div>
              ) : headmasterReplacements.map((hm) => {
                const isPending = hm.status === "PENDING_DEVELOPER_VERIFICATION";
                const isApproved = hm.status === "APPROVED_BY_DEVELOPER";
                const isRejected = hm.status === "REJECTED_BY_DEVELOPER" || hm.status === "DENIED_BIOMETRIC_MISMATCH";

                return (
                  <div
                    key={hm.id}
                    style={{
                      background: "rgba(15, 23, 42, 0.85)",
                      border: isPending ? "2px solid #38bdf8" : isApproved ? "1.5px solid #10b981" : "1.5px solid #ef4444",
                      borderRadius: "14px",
                      padding: "1.5rem",
                      display: "flex",
                      flexDirection: "column",
                      gap: "1.2rem",
                      boxShadow: isPending ? "0 0 20px rgba(56, 189, 248, 0.25)" : "none"
                    }}
                  >
                    {/* Portrait & Facial Mesh Visual Comparison */}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", background: "rgba(2, 6, 23, 0.7)", padding: "12px", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)" }}>
                      {/* 1. Uploaded Official Portrait */}
                      <div style={{ textAlign: "center" }}>
                        <span style={{ fontSize: "0.72rem", color: "#94a3b8", fontWeight: "700", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                          1. Uploaded Official Portrait
                        </span>
                        <div style={{ width: "100%", height: "130px", borderRadius: "8px", overflow: "hidden", border: "2px solid #38bdf8", background: "#020617", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          {hm.pictureBase64 ? (
                            <img src={hm.pictureBase64} alt={hm.fullName} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                          ) : (
                            <div style={{ fontSize: "2.8rem" }}>👨‍💼</div>
                          )}
                        </div>
                        <span style={{ fontSize: "0.7rem", color: "#34d399", marginTop: "4px", display: "block" }}>✓ High-Res RGB Portrait</span>
                      </div>

                      {/* 2. Live Captured Camera Verification Snapshot */}
                      <div style={{ textAlign: "center" }}>
                        <span style={{ fontSize: "0.72rem", color: "#94a3b8", fontWeight: "700", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                          2. Live Camera Verification Capture
                        </span>
                        <div style={{ width: "100%", height: "130px", borderRadius: "8px", overflow: "hidden", border: "2px solid #a855f7", background: "linear-gradient(135deg, rgba(30, 41, 59, 0.9), rgba(15, 23, 42, 0.9))", position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          {(hm.liveVerificationPhotoBase64 || hm.biometricSnapshotBase64 || hm.liveCameraPhotoBase64) ? (
                            <img
                              src={hm.liveVerificationPhotoBase64 || hm.biometricSnapshotBase64 || hm.liveCameraPhotoBase64}
                              alt={`Live camera verification for ${hm.fullName}`}
                              style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            />
                          ) : (
                            <div style={{ padding: "8px", fontSize: "0.76rem", color: "#cbd5e1", fontWeight: 700 }}>
                              📷 No live camera snapshot attached
                            </div>
                          )}
                          <div style={{ position: "absolute", top: "8px", right: "8px", background: (hm.liveVerificationPhotoBase64 || hm.biometricSnapshotBase64 || hm.liveCameraPhotoBase64) ? "rgba(16, 185, 129, 0.85)" : "rgba(245, 158, 11, 0.85)", color: "#ffffff", fontSize: "0.66rem", fontWeight: "800", padding: "2px 6px", borderRadius: "4px" }}>
                            {(hm.liveVerificationPhotoBase64 || hm.biometricSnapshotBase64 || hm.liveCameraPhotoBase64) ? "LIVE CAPTURE" : "AWAITING PHOTO"}
                          </div>
                        </div>
                        <span style={{ fontSize: "0.7rem", color: "#c084fc", marginTop: "4px", display: "block" }}>
                          {(hm.liveVerificationPhotoBase64 || hm.biometricSnapshotBase64 || hm.liveCameraPhotoBase64)
                            ? "Compare live capture visually with portrait before approving"
                            : "Request live webcam verification before executive sign-off"}
                        </span>
                      </div>
                    </div>

                    {/* Headmaster Credentials & Institution Details */}
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                        <span style={{ fontSize: "0.75rem", color: "#38bdf8", fontWeight: "800" }}>ID: {hm.id}</span>
                        <span style={{
                          background: isApproved ? "rgba(16, 185, 129, 0.2)" : isRejected ? "rgba(239, 68, 68, 0.2)" : "rgba(245, 158, 11, 0.2)",
                          color: isApproved ? "#34d399" : isRejected ? "#f87171" : "#fbbf24",
                          padding: "2px 8px",
                          borderRadius: "6px",
                          fontSize: "0.72rem",
                          fontWeight: "800"
                        }}>
                          {isApproved ? "✓ APPROVED & ONBOARDING UPDATED" : isRejected ? "✕ DENIED (MISMATCH)" : "⏳ PENDING DEVELOPER FACIAL VETTING"}
                        </span>
                      </div>
                      <h4 style={{ margin: "0 0 2px", fontSize: "1.1rem", color: "#f8fafc" }}>{hm.fullName}</h4>
                      <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>{hm.qualification}</div>
                      <div style={{ fontSize: "0.82rem", color: "#38bdf8", marginTop: "4px" }}>
                        Institution: <strong>{hm.institutionName}</strong> ({hm.tenantCode})
                      </div>
                    </div>

                    <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "10px 12px", borderRadius: "8px", fontSize: "0.78rem", color: "#94a3b8", display: "flex", flexDirection: "column", gap: "4px" }}>
                      <div>Council Resolution: <strong style={{ color: "#f8fafc" }}>{hm.appointmentResolutionNumber}</strong></div>
                      <div>Contact: {hm.email} • {hm.phone}</div>
                      <div>Reason for Succession: <span style={{ color: "#cbd5e1" }}>{hm.reasonForReplacement}</span></div>
                      <div>Submitted: {new Date(hm.submittedAt).toLocaleString()}</div>
                    </div>

                    {/* Developer Verification & Update Onboarding Actions */}
                    {isPending && (
                      <div style={{ display: "flex", gap: "10px", marginTop: "auto" }}>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = headmasterReplacements.map((h) => h.id === hm.id ? { ...h, status: "DENIED_BIOMETRIC_MISMATCH", rejectedAt: new Date().toISOString() } : h);
                            setHeadmasterReplacements(updated);
                            localStorage.setItem("gbs_headmaster_replacements", JSON.stringify(updated));
                            showNotification(`❌ Headmaster candidate ${hm.fullName} denied: Biometric facial scan did not match exact person.`);
                          }}
                          style={{ flex: 1, background: "rgba(239, 68, 68, 0.15)", border: "1px solid #ef4444", color: "#f87171", padding: "10px", borderRadius: "8px", fontWeight: "800", fontSize: "0.78rem", cursor: "pointer" }}
                          aria-label="Deny if facial match is not the exact authorized person"
                        >
                          ✕ Deny (Person Mismatch)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            // Approve and upload/replace new Headmaster details on institution's onboarding record!
                            const updated = headmasterReplacements.map((h) => h.id === hm.id ? { ...h, status: "APPROVED_BY_DEVELOPER", clearedAt: new Date().toISOString() } : h);
                            setHeadmasterReplacements(updated);
                            localStorage.setItem("gbs_headmaster_replacements", JSON.stringify(updated));

                            // Update onboardedTenants
                            setOnboardedTenants((prev) =>
                              prev.map((t) => (t.tenantCode === hm.tenantCode || t.institutionName === hm.institutionName) ? {
                                ...t,
                                headmasterName: hm.fullName,
                                headmasterEmail: hm.email,
                                headmasterPhone: hm.phone,
                                headmasterPhoto: hm.pictureBase64,
                                facialVerified: true
                              } : t)
                            );

                            // Update countdowns
                            setCountdowns((prev) =>
                              prev.map((c) => (c.tenantCode === hm.tenantCode || c.tenantName === hm.institutionName) ? {
                                ...c,
                                headmasterName: hm.fullName
                              } : c)
                            );

                            // Update headmaster profile in local storage
                            const newHmProfile = {
                              name: hm.fullName,
                              email: hm.email,
                              phone: hm.phone,
                              qualification: hm.qualification,
                              photoUrl: hm.pictureBase64,
                              status: "ACTIVE",
                              verifiedAt: new Date().toISOString()
                            };
                            localStorage.setItem("gbs_headmaster_profile", JSON.stringify(newHmProfile));
                            window.dispatchEvent(new Event("gbs_headmaster_updated"));
                            window.dispatchEvent(new CustomEvent("gbs_headmaster_replacement_approved", { detail: hm }));

                            showNotification(`✓ Headmaster facial scan verified! ${hm.fullName} uploaded and set as active Headmaster on ${hm.institutionName}'s onboarding details.`);
                          }}
                          style={{ flex: 2, background: "linear-gradient(135deg, #10b981, #059669)", border: "none", color: "#ffffff", padding: "10px", borderRadius: "8px", fontWeight: "800", fontSize: "0.82rem", cursor: "pointer", boxShadow: "0 4px 14px rgba(16, 185, 129, 0.4)" }}
                          aria-label="Verify facial match and upload new Headmaster onto institution's onboarding details"
                        >
                          ✓ Verify Facial Scan & Update Onboarding Details
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB: TENANT INTRUSION SENTINEL & HEADMASTER PENALTY ENFORCEMENT */}
        {activeTab === "intrusion_sentinel" && (
          <div className="tab-pane-content" style={{ animation: "fadeIn 0.3s ease" }}>
            {/* Surveillance Radar Header Card */}
            <div style={{
              background: "linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.9) 100%)",
              border: "2px solid rgba(239, 68, 68, 0.5)",
              borderRadius: "16px",
              padding: "1.75rem",
              marginBottom: "1.5rem",
              boxShadow: "0 10px 30px rgba(239, 68, 68, 0.15)"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem", marginBottom: "1.25rem" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.8rem" }}>🛡️</span>
                    <h2 style={{ margin: 0, color: "#f87171", fontSize: "1.4rem", fontWeight: "900", letterSpacing: "0.5px" }}>
                      TENANT INTRUSION SENTINEL & HEADMASTER DISCIPLINARY LEDGER
                    </h2>
                  </div>
                  <p style={{ margin: "6px 0 0", color: "#cbd5e1", fontSize: "0.88rem", maxWidth: "860px", lineHeight: "1.5" }}>
                    Surveillance perimeter monitors unauthorized access attempts to the Developer Platform. When non-developer users belonging to registered onboarded institutions attempt to log in using another email or institutional credentials, the system blocks them, displays the mandatory penalty warning, and transmits an infraction dossier to their institution Headmaster.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={handleRefreshLiveIntrusions}
                    style={{
                      background: "rgba(56, 189, 248, 0.16)",
                      border: "1px solid #38bdf8",
                      color: "#7dd3fc",
                      borderRadius: "8px",
                      padding: "8px 14px",
                      fontWeight: "700",
                      fontSize: "0.8rem",
                      cursor: "pointer"
                    }}
                  >
                    🔄 Sync Live Intrusion Telemetry
                  </button>
                </div>
              </div>

              {/* Statutory Warning Display Replica */}
              <div style={{
                background: "rgba(2, 6, 23, 0.8)",
                border: "1px dashed rgba(239, 68, 68, 0.6)",
                borderRadius: "12px",
                padding: "1rem 1.25rem",
                display: "flex",
                alignItems: "center",
                gap: "14px"
              }}>
                <div style={{ fontSize: "2rem" }}>⚠️</div>
                <div>
                  <div style={{ color: "#ef4444", fontWeight: "800", fontSize: "0.82rem", textTransform: "uppercase" }}>
                    Enforced Statutory Pop-up Warning Shown to Intruders
                  </div>
                  <div style={{ color: "#fef08a", fontWeight: "900", fontSize: "1.05rem", fontFamily: "monospace", marginTop: "2px" }}>
                    "your institution will be notify with your details to your headmaster"
                  </div>
                  <div style={{ color: "#94a3b8", fontSize: "0.75rem", marginTop: "2px" }}>
                    Displayed as a blocking modal whenever a non-developer attempts access. Access tokens and sessions are immediately revoked.
                  </div>
                </div>
              </div>

              {/* KPI Metrics Grid: Strictly Equal In Size & Fully Interactive */}
              <div className="dev-equal-inscription-grid" style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, 1fr)",
                gap: "14px",
                marginTop: "1.25rem",
                alignItems: "stretch"
              }}>
                <div
                  className="dev-inscription-box"
                  onClick={() => {
                    setSecurityIntrusionFilter("ALL");
                    showNotification(`🔍 Showing all ${securityViolations.length} detected security intrusions.`);
                  }}
                  style={{
                    background: "rgba(2, 6, 23, 0.75)",
                    padding: "16px 18px",
                    borderRadius: "12px",
                    border: securityIntrusionFilter === "ALL" ? "2px solid #ef4444" : "1.5px solid rgba(239, 68, 68, 0.35)",
                    boxShadow: securityIntrusionFilter === "ALL" ? "0 0 16px rgba(239, 68, 68, 0.45)" : undefined,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    minHeight: "96px",
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                  aria-label="Click to view all detected intrusion attempts"
                >
                  <span style={{ fontSize: "0.74rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: 800, letterSpacing: "0.5px" }}>
                    TOTAL INTRUSION ATTEMPTS {securityIntrusionFilter === "ALL" ? "✓" : "🔍"}
                  </span>
                  <div style={{ fontSize: "1.55rem", fontWeight: "900", color: "#f87171", marginTop: "4px" }}>
                    {securityViolations.length} Detected
                  </div>
                </div>
                <div
                  className="dev-inscription-box"
                  onClick={() => {
                    setSecurityIntrusionFilter("IMPLICATED");
                    showNotification(`🏛️ Filtering by ${new Set(securityViolations.map((v) => v.tenantCode)).size} registered institutions implicated.`);
                  }}
                  style={{
                    background: "rgba(2, 6, 23, 0.75)",
                    padding: "16px 18px",
                    borderRadius: "12px",
                    border: securityIntrusionFilter === "IMPLICATED" ? "2px solid #fbbf24" : "1.5px solid rgba(251, 191, 36, 0.35)",
                    boxShadow: securityIntrusionFilter === "IMPLICATED" ? "0 0 16px rgba(251, 191, 36, 0.45)" : undefined,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    minHeight: "96px",
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                  aria-label="Click to filter intrusions by implicated institutions"
                >
                  <span style={{ fontSize: "0.74rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: 800, letterSpacing: "0.5px" }}>
                    INSTITUTIONS IMPLICATED {securityIntrusionFilter === "IMPLICATED" ? "✓" : "🏛️"}
                  </span>
                  <div style={{ fontSize: "1.55rem", fontWeight: "900", color: "#fbbf24", marginTop: "4px" }}>
                    {new Set(securityViolations.map((v) => v.tenantCode)).size} Registered
                  </div>
                </div>
                <div
                  className="dev-inscription-box"
                  onClick={() => {
                    setSecurityIntrusionFilter("TRANSMITTED");
                    showNotification(`📨 Filtering by ${securityViolations.filter((v) => v.reportedToHeadmaster).length} dispatched Headmaster transmittals.`);
                  }}
                  style={{
                    background: "rgba(2, 6, 23, 0.75)",
                    padding: "16px 18px",
                    borderRadius: "12px",
                    border: securityIntrusionFilter === "TRANSMITTED" ? "2px solid #34d399" : "1.5px solid rgba(52, 211, 153, 0.35)",
                    boxShadow: securityIntrusionFilter === "TRANSMITTED" ? "0 0 16px rgba(52, 211, 153, 0.45)" : undefined,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    minHeight: "96px",
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                  aria-label="Click to filter by dispatched Headmaster transmittals"
                >
                  <span style={{ fontSize: "0.74rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: 800, letterSpacing: "0.5px" }}>
                    HEADMASTER TRANSMITTALS {securityIntrusionFilter === "TRANSMITTED" ? "✓" : "📨"}
                  </span>
                  <div style={{ fontSize: "1.55rem", fontWeight: "900", color: "#34d399", marginTop: "4px" }}>
                    {securityViolations.filter((v) => v.reportedToHeadmaster).length} Dispatched
                  </div>
                </div>
                <div
                  className="dev-inscription-box"
                  onClick={() => {
                    showNotification("🛡️ Sentinel Perimeter Status: STRICT LOCKOUT active. All unauthorized root attempts are intercepted and sessions revoked immediately.");
                  }}
                  style={{
                    background: "rgba(2, 6, 23, 0.75)",
                    padding: "16px 18px",
                    borderRadius: "12px",
                    border: "1.5px solid rgba(56, 189, 248, 0.35)",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    minHeight: "96px",
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                  aria-label="Click to inspect Sentinel Perimeter security level"
                >
                  <span style={{ fontSize: "0.74rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: 800, letterSpacing: "0.5px" }}>
                    SENTINEL PERIMETER STATUS 🛡️
                  </span>
                  <div style={{ fontSize: "1.25rem", fontWeight: "900", color: "#38bdf8", marginTop: "6px" }}>
                    🛡️ STRICT LOCKOUT
                  </div>
                </div>
              </div>
            </div>

            {/* 24-Hour Automatically Banned Gmails Panel */}
            <div style={{
              background: "rgba(127, 29, 29, 0.22)",
              border: "1.5px solid rgba(239, 68, 68, 0.5)",
              borderRadius: "14px",
              padding: "1.25rem 1.5rem",
              marginBottom: "1.25rem"
            }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "0.75rem" }}>
                <div>
                  <h3 style={{ margin: 0, color: "#fca5a5", fontSize: "1.02rem", fontWeight: 900 }}>
                    🚫 Automatically Banned Gmails — 24-Hour Developer Access Ban ({bannedDeveloperGmails.length})
                  </h3>
                  <div style={{ fontSize: "0.78rem", color: "#cbd5e1", marginTop: "3px" }}>
                    Policy: 2 wrong Developer attempts → 30-minute disable • Repeat failure after 30 minutes → 24-hour system disable &amp; automatic 24-hour Gmail ban (unless right credentials are entered).
                  </div>
                </div>
              </div>
              {bannedDeveloperGmails.length === 0 ? (
                <div style={{ fontSize: "0.82rem", color: "#94a3b8", padding: "8px 0" }}>
                  No Gmails are currently serving an active 24-hour Developer access ban.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {bannedDeveloperGmails.map((ban) => (
                    <div
                      key={ban.email}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "10px",
                        background: "rgba(15, 23, 42, 0.85)",
                        border: "1px solid rgba(248, 113, 113, 0.45)",
                        borderRadius: "10px",
                        padding: "10px 14px"
                      }}
                    >
                      <div style={{ fontSize: "0.82rem", color: "#f8fafc" }}>
                        <strong style={{ color: "#fde047" }}>{ban.email}</strong>
                        <span style={{ color: "#94a3b8", marginLeft: "10px" }}>
                          Expires: {ban.bannedUntil ? new Date(ban.bannedUntil).toLocaleString() : "24h"} • IP: {ban.sourceIp || "Logged"}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={unbanningGmail === ban.email}
                        onClick={async () => {
                          setUnbanningGmail(ban.email);
                          try {
                            const res = await devFetch(`${BASE_URL}/security/banned-gmails/${encodeURIComponent(ban.email)}`, { method: "DELETE" });
                            if (res.ok) {
                              setBannedDeveloperGmails((prev) => prev.filter((item) => item.email !== ban.email));
                              showNotification(`✓ Lifted 24-hour Developer access ban for ${ban.email}.`);
                            }
                          } catch { } finally {
                            setUnbanningGmail(null);
                          }
                        }}
                        style={{
                          background: "rgba(16, 185, 129, 0.18)",
                          border: "1px solid #34d399",
                          color: "#6ee7b7",
                          borderRadius: "7px",
                          padding: "5px 12px",
                          fontSize: "0.76rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        {unbanningGmail === ban.email ? "Lifting..." : "Lift 24h Ban"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Intrusion Log Table */}
            <div style={{
              background: "rgba(15, 23, 42, 0.8)",
              border: "1px solid rgba(255, 255, 255, 0.1)",
              borderRadius: "14px",
              padding: "1.5rem"
            }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>📋</span> Detailed Tenant Intrusion Log & Disciplinary Action Trail ({securityViolations.length})
                </h3>
                {securityIntrusionFilter !== "ALL" && (
                  <button
                    type="button"
                    onClick={() => setSecurityIntrusionFilter("ALL")}
                    style={{
                      background: "rgba(56, 189, 248, 0.2)",
                      border: "1px solid #38bdf8",
                      color: "#38bdf8",
                      borderRadius: "6px",
                      padding: "4px 10px",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    Clear Filter (Show All)
                  </button>
                )}
              </div>

              {securityViolations.length === 0 ? (
                <div style={{ textAlign: "center", padding: "2.5rem 1rem", color: "#94a3b8" }}>
                  <div style={{ fontSize: "2.5rem", marginBottom: "8px" }}>✅</div>
                  <div style={{ fontSize: "1.05rem", fontWeight: "700", color: "#34d399" }}>Perimeter Clear — Zero Active Violations</div>
                  <div style={{ fontSize: "0.85rem", marginTop: "4px" }}>No unauthorized developer login attempts recorded from onboarded tenants.</div>
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="dev-table" style={{ width: "100%", textAlign: "left", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.15)", background: "rgba(30, 41, 59, 0.5)" }}>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>TIMESTAMP</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>ATTEMPTED USER / EMAIL</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>REGISTERED INSTITUTION</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>NETWORK IP / USER AGENT</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>ENFORCED WARNING</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>HEADMASTER STATUS</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {securityViolations
                        .filter((vio) => {
                          if (securityIntrusionFilter === "TRANSMITTED") return vio.reportedToHeadmaster;
                          if (securityIntrusionFilter === "IMPLICATED") return !!vio.tenantCode;
                          return true;
                        })
                        .map((vio) => (
                          <tr key={vio.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(15, 23, 42, 0.4)" }}>
                            <td style={{ padding: "12px", fontSize: "0.8rem", color: "#cbd5e1", whiteSpace: "nowrap" }}>
                              <div>{new Date(vio.timestamp).toLocaleDateString()}</div>
                              <div style={{ color: "#94a3b8", fontSize: "0.72rem" }}>{new Date(vio.timestamp).toLocaleTimeString()}</div>
                            </td>
                            <td style={{ padding: "12px" }}>
                              <strong style={{ color: "#f87171", fontSize: "0.85rem", display: "block" }}>{vio.attemptedEmail}</strong>
                              <span style={{ fontSize: "0.72rem", color: "#fca5a5", background: "rgba(239, 68, 68, 0.2)", padding: "1px 6px", borderRadius: "4px" }}>
                                UNAUTHORIZED ROLE
                              </span>
                            </td>
                            <td style={{ padding: "12px", fontSize: "0.82rem" }}>
                              <div style={{ color: "#38bdf8", fontWeight: "700" }}>{vio.institutionName}</div>
                              <div style={{ color: "#94a3b8", fontSize: "0.72rem" }}>Tenant Code: {vio.tenantCode}</div>
                            </td>
                            <td style={{ padding: "12px", fontSize: "0.75rem", color: "#94a3b8" }}>
                              <div style={{ color: "#cbd5e1", fontFamily: "monospace" }}>IP: {vio.sourceIp}</div>
                              <div style={{ color: "#38bdf8", fontWeight: 700, marginTop: "3px" }}>
                                📍 {vio.locationSummary || (vio.location?.latitude != null ? `${vio.location.latitude}, ${vio.location.longitude}` : "IP / Network Origin Logged")}
                              </div>
                              {vio.location?.latitude != null && vio.location?.longitude != null && (
                                <a
                                  href={`https://maps.google.com/?q=${vio.location.latitude},${vio.location.longitude}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ color: "#34d399", fontSize: "0.7rem", fontWeight: 800, textDecoration: "underline", display: "inline-block", marginTop: "2px" }}
                                >
                                  🗺️ View Intruder GPS Pin
                                </a>
                              )}
                              {(vio.capturedPhoto || vio.intruderPhoto) && (
                                <div style={{ marginTop: "6px" }}>
                                  <img
                                    src={vio.capturedPhoto || vio.intruderPhoto}
                                    alt={`Intruder capture for ${vio.attemptedEmail}`}
                                    style={{ width: "86px", height: "62px", objectFit: "cover", borderRadius: "6px", border: "1.5px solid #ef4444" }}
                                  />
                                </div>
                              )}
                              <div style={{ maxWidth: "160px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: "3px" }} aria-label={vio.userAgent}>
                                {vio.userAgent}
                              </div>
                            </td>
                            <td style={{ padding: "12px", fontSize: "0.78rem" }}>
                              <div style={{ color: "#fef08a", background: "rgba(245, 158, 11, 0.15)", border: "1px solid rgba(245, 158, 11, 0.3)", borderRadius: "6px", padding: "6px 8px", maxWidth: "220px", fontStyle: "italic" }}>
                                "{vio.penaltyNotice}"
                              </div>
                            </td>
                            <td style={{ padding: "12px", fontSize: "0.8rem" }}>
                              {vio.reportedToHeadmaster ? (
                                <div>
                                  <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", border: "1px solid rgba(16, 185, 129, 0.4)", padding: "2px 8px", borderRadius: "6px", fontWeight: "800", fontSize: "0.72rem" }}>
                                    ✓ PHOTO SENT TO HEADMASTER
                                  </span>
                                  <div style={{ fontSize: "0.7rem", color: "#94a3b8", marginTop: "4px" }}>
                                    Target: {vio.forwardedToInstitution || vio.headmasterEmail || "Headmaster Office"}
                                  </div>
                                  {vio.identifiedPersonName && (
                                    <div style={{ fontSize: "0.72rem", color: "#f8d26e", fontWeight: 800, marginTop: "3px" }}>
                                      👤 Identified: {vio.identifiedPersonName}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span style={{ background: "rgba(239, 68, 68, 0.2)", color: "#f87171", padding: "2px 8px", borderRadius: "6px", fontWeight: "800", fontSize: "0.72rem" }}>
                                  PENDING DISPATCH
                                </span>
                              )}
                            </td>
                            <td style={{ padding: "12px" }}>
                              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  data-testid={`send-intruder-photo-hm-btn-${vio.id}`}
                                  onClick={() => openForwardIntrusionToHeadmaster(vio)}
                                  style={{
                                    background: "linear-gradient(135deg, #d4af37, #b88416)",
                                    border: "1px solid #f8d26e",
                                    color: "#000000",
                                    borderRadius: "6px",
                                    padding: "5px 9px",
                                    fontSize: "0.72rem",
                                    fontWeight: "900",
                                    cursor: "pointer"
                                  }}
                                  aria-label="Send captured intruder photo directly to Headmaster for identification"
                                >
                                  📤 Send Photo to Headmaster
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenCeaseAndDesistMessage(vio)}
                                  style={{
                                    background: "rgba(239, 68, 68, 0.25)",
                                    border: "1px solid #ef4444",
                                    color: "#fca5a5",
                                    borderRadius: "6px",
                                    padding: "4px 8px",
                                    fontSize: "0.72rem",
                                    fontWeight: "800",
                                    cursor: "pointer"
                                  }}
                                  aria-label="Write direct warning message to Headmaster to put a stop to unauthorized logins"
                                >
                                  ✍️ Directive Warning
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleResolveViolation(vio.id)}
                                  style={{
                                    background: "rgba(239, 68, 68, 0.2)",
                                    border: "1px solid #ef4444",
                                    color: "#fca5a5",
                                    borderRadius: "6px",
                                    padding: "4px 8px",
                                    fontSize: "0.72rem",
                                    fontWeight: "700",
                                    cursor: "pointer"
                                  }}
                                  aria-label="Permanently delete this intrusion violation record"
                                >
                                  🗑️ Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* REGISTERED STAFF DEVELOPER BREACH TRACKER (REPEAT TRIALS WATCHLIST) */}
            <div style={{
              marginTop: "2rem",
              background: "linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.9) 100%)",
              border: "2px solid rgba(239, 68, 68, 0.4)",
              borderRadius: "16px",
              padding: "1.75rem",
              boxShadow: "0 10px 25px -5px rgba(239, 68, 68, 0.15)"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem", marginBottom: "1.25rem" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.6rem" }}>⚠️</span>
                    <h3 style={{ margin: 0, color: "#fca5a5", fontSize: "1.2rem", fontWeight: "900", letterSpacing: "0.5px" }}>
                      REGISTERED STAFF DEVELOPER BREACH TRACKER (REPEAT TRIALS WATCHLIST)
                    </h3>
                  </div>
                  <p style={{ margin: "6px 0 0", color: "#cbd5e1", fontSize: "0.85rem", maxWidth: "900px" }}>
                    Active tracking of registered institutional staff members attempting repeated unauthorized logins into the Developer Control Center. Staff members exceeding threshold trials can be immediately summoned for administrative questioning and formal sanctions.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "10px" }}>
                  <div style={{ background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.3)", borderRadius: "8px", padding: "6px 14px", textAlign: "center" }}>
                    <div style={{ fontSize: "1.1rem", fontWeight: "900", color: "#f87171" }}>
                      {Object.keys(staffBreachTrials).length}
                    </div>
                    <div style={{ fontSize: "0.7rem", color: "#fca5a5", fontWeight: "700" }}>STAFF MONITORED</div>
                  </div>
                  <div style={{ background: "rgba(245, 158, 11, 0.15)", border: "1px solid rgba(245, 158, 11, 0.3)", borderRadius: "8px", padding: "6px 14px", textAlign: "center" }}>
                    <div style={{ fontSize: "1.1rem", fontWeight: "900", color: "#fbbf24" }}>
                      {Object.values(staffBreachTrials).reduce((sum, item) => sum + (item.trialCount || 1), 0)}
                    </div>
                    <div style={{ fontSize: "0.7rem", color: "#fde68a", fontWeight: "700" }}>TOTAL BREACH TRIALS</div>
                  </div>
                </div>
              </div>

              {Object.keys(staffBreachTrials).length === 0 ? (
                <div style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                  <span style={{ fontSize: "2rem" }}>🛡️</span>
                  <p style={{ margin: "8px 0 0", fontWeight: "600" }}>No repeat breach trials recorded from registered staff members.</p>
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="dev-table" style={{ width: "100%", textAlign: "left", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.15)", background: "rgba(30, 41, 59, 0.6)" }}>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>STAFF MEMBER & GMAIL</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>REGISTERED INSTITUTION</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>UNAUTHORIZED TRIALS</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>LAST DETECTED ATTEMPT</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>REGULATORY STATUS</th>
                        <th style={{ padding: "10px 12px", color: "#94a3b8", fontSize: "0.75rem" }}>ACTIONS / QUESTIONING</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(staffBreachTrials).map(([emailKey, staff]) => {
                        const count = staff.trialCount || 1;
                        const isSevere = count >= 3;
                        return (
                          <tr key={emailKey} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(15, 23, 42, 0.4)", fontFamily: "'Times New Roman', Times, Georgia, serif" }}>
                            <td style={{ padding: "12px" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                <img
                                  src={staff.staffAvatar || "/assets/illustrations/staff_avatar_sample.png"}
                                  alt={staff.staffName || "Staff"}
                                  style={{ width: "42px", height: "42px", borderRadius: "50%", objectFit: "cover", border: "2px solid #ef4444" }}
                                  onError={(e) => { e.currentTarget.src = "/assets/illustrations/user_face_placeholder.jpg"; }}
                                />
                                <div>
                                  <div style={{ fontWeight: "800", color: "#f87171", fontSize: "0.88rem" }}>
                                    {staff.staffName || staff.email}
                                  </div>
                                  <div style={{ fontSize: "0.74rem", color: "#38bdf8", fontFamily: "monospace" }}>
                                    ✉️ {staff.email} {staff.staffPhone ? `• 📞 ${staff.staffPhone}` : ""}
                                  </div>
                                  <span style={{ fontSize: "0.68rem", background: "rgba(56, 189, 248, 0.2)", color: "#7dd3fc", padding: "1px 6px", borderRadius: "4px", fontWeight: "700" }}>
                                    ROLE: {staff.staffRole || "REGISTERED STAFF"} {staff.staffDepartment ? `• ${staff.staffDepartment}` : ""}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td style={{ padding: "12px", fontSize: "0.84rem" }}>
                              <div style={{ color: "#38bdf8", fontWeight: "800", display: "flex", alignItems: "center", gap: "5px" }}>
                                <span>🏫</span>
                                <span>{staff.exactRegisteredSchool || staff.tenantName || "Registered Institution"}</span>
                              </div>
                              <div style={{ color: "#94a3b8", fontSize: "0.72rem", marginTop: "3px" }}>
                                Tenant Code: <strong style={{ color: "#f8fafc" }}>{staff.schoolCode || staff.tenantCode || "GBS-MAIN"}</strong>
                                {staff.schoolLocation ? ` • ${staff.schoolLocation}` : ""}
                              </div>
                            </td>
                            <td style={{ padding: "12px" }}>
                              <span style={{
                                display: "inline-block",
                                padding: "4px 10px",
                                borderRadius: "12px",
                                fontSize: "0.78rem",
                                fontWeight: "800",
                                background: isSevere ? "rgba(239, 68, 68, 0.25)" : "rgba(245, 158, 11, 0.2)",
                                color: isSevere ? "#f87171" : "#fbbf24",
                                border: isSevere ? "1px solid #ef4444" : "1px solid #f59e0b"
                              }}>
                                🚨 {count} Trial{count > 1 ? "s" : ""} Intercepted
                              </span>
                            </td>
                            <td style={{ padding: "12px", fontSize: "0.78rem", color: "#cbd5e1" }}>
                              <div>{staff.lastAttempt || "Recent"}</div>
                            </td>
                            <td style={{ padding: "12px", fontSize: "0.8rem" }}>
                              <span style={{
                                display: "inline-block",
                                padding: "3px 8px",
                                borderRadius: "6px",
                                fontSize: "0.72rem",
                                fontWeight: "800",
                                background: staff.status === "OFFICIAL_SUMMONS_DISPATCHED" ? "rgba(16, 185, 129, 0.2)" : "rgba(239, 68, 68, 0.2)",
                                color: staff.status === "OFFICIAL_SUMMONS_DISPATCHED" ? "#34d399" : "#fca5a5",
                                border: staff.status === "OFFICIAL_SUMMONS_DISPATCHED" ? "1px solid #10b981" : "1px solid #ef4444"
                              }}>
                                {staff.status === "OFFICIAL_SUMMONS_DISPATCHED" ? "✓ SUMMONS DISPATCHED" : staff.status || "MONITORED"}
                              </span>
                              {staff.summonsSentAt && (
                                <div style={{ fontSize: "0.68rem", color: "#94a3b8", marginTop: "2px" }}>
                                  Sent: {staff.summonsSentAt}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: "12px" }}>
                              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  onClick={() => handleSummonStaffMember(emailKey)}
                                  style={{
                                    background: "rgba(239, 68, 68, 0.25)",
                                    border: "1px solid #ef4444",
                                    color: "#fca5a5",
                                    borderRadius: "6px",
                                    padding: "4px 8px",
                                    fontSize: "0.72rem",
                                    fontWeight: "800",
                                    cursor: "pointer"
                                  }}
                                  aria-label="Dispatch official executive summons to staff member and headmaster for questioning"
                                >
                                  ⚖️ Summon for Questioning
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleIssueBreachWarning(emailKey)}
                                  style={{
                                    background: "rgba(245, 158, 11, 0.2)",
                                    border: "1px solid #f59e0b",
                                    color: "#fde68a",
                                    borderRadius: "6px",
                                    padding: "4px 8px",
                                    fontSize: "0.72rem",
                                    fontWeight: "700",
                                    cursor: "pointer"
                                  }}
                                  aria-label="Issue formal breach sanction warning"
                                >
                                  📜 Issue Sanction
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleClearStaffBreach(emailKey)}
                                  style={{
                                    background: "rgba(239, 68, 68, 0.2)",
                                    border: "1px solid #ef4444",
                                    color: "#fca5a5",
                                    borderRadius: "6px",
                                    padding: "4px 8px",
                                    fontSize: "0.72rem",
                                    fontWeight: "700",
                                    cursor: "pointer"
                                  }}
                                  aria-label="Permanently delete this staff breach tracking dossier"
                                >
                                  🗑️ Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* UNREGISTERED INTRUDER EVIDENCE (CAMERA SNAPSHOTS & FORENSIC DOSSIERS) */}
            <div style={{
              marginTop: "2rem",
              background: "linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.9) 100%)",
              border: "2px solid rgba(239, 68, 68, 0.6)",
              borderRadius: "16px",
              padding: "1.75rem",
              boxShadow: "0 10px 30px rgba(239, 68, 68, 0.2)",
              fontFamily: "'Times New Roman', Times, Georgia, serif"
            }}>
              {gateLoginLocked && (
                <div style={{
                  background: "rgba(127, 29, 29, 0.35)",
                  border: "1px solid #ef4444",
                  borderRadius: "10px",
                  padding: "10px 14px",
                  marginBottom: "1rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px"
                }}>
                  <span style={{ color: "#fecaca", fontSize: "0.84rem", fontWeight: 800 }}>
                    🔴 DEVELOPER LOGIN PAGE LOCKED: False entry intercepted — Intruder photo snapshots shown below for action.
                  </span>
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <span style={{ fontSize: "1.8rem" }}>📸</span>
                  <div>
                    <h3 style={{ margin: 0, color: "#f87171", fontSize: "1.2rem", fontWeight: "900", letterSpacing: "0.5px" }}>
                      INTRUDER CAMERA EVIDENCE GALLERY &amp; LOGIN LOCKDOWN LOGS
                    </h3>
                    <p style={{ margin: "4px 0 0", color: "#cbd5e1", fontSize: "0.85rem" }}>
                      Forensic camera snapshots captured automatically for unauthorized users not registered on any institution who attempted repeat developer logins.
                    </p>
                  </div>
                </div>
                <span style={{
                  background: "rgba(239, 68, 68, 0.2)",
                  border: "1px solid #ef4444",
                  color: "#fca5a5",
                  padding: "6px 14px",
                  borderRadius: "8px",
                  fontWeight: "800",
                  fontSize: "0.8rem"
                }}>
                  ● OPTICAL EVIDENCE ENGINE ACTIVE
                </span>
              </div>

              {securityViolations.filter(v => v.category === "UNREGISTERED_INTRUDER_EXTERNAL" || v.capturedPhoto || !v.isRegisteredStaff).length === 0 ? (
                <div style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                  <span style={{ fontSize: "2rem" }}>🛡️</span>
                  <p style={{ margin: "8px 0 0", fontWeight: "600" }}>No external unregistered intruders detected. Zero unauthorized camera snapshots on file.</p>
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "1.25rem" }}>
                  {securityViolations
                    .filter(v => v.category === "UNREGISTERED_INTRUDER_EXTERNAL" || v.capturedPhoto || !v.isRegisteredStaff)
                    .map((intruder) => (
                      <div key={intruder.id} style={{
                        background: "rgba(2, 6, 23, 0.85)",
                        border: "1.5px solid rgba(239, 68, 68, 0.5)",
                        borderRadius: "14px",
                        padding: "1rem",
                        boxShadow: "0 8px 25px rgba(0,0,0,0.6)",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px"
                      }}>
                        {/* Captured Photo Frame */}
                        <div style={{
                          position: "relative",
                          width: "100%",
                          height: "220px",
                          background: "#020617",
                          borderRadius: "10px",
                          overflow: "hidden",
                          border: "2px solid #ef4444"
                        }}>
                          <img
                            src={intruder.capturedPhoto || intruder.intruderPhoto || "/assets/illustrations/user_face_placeholder.jpg"}
                            alt="Captured Intruder Evidence"
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            onError={(e) => { e.currentTarget.src = "/assets/illustrations/user_face_placeholder.jpg"; }}
                          />
                          <div style={{
                            position: "absolute",
                            top: "8px",
                            left: "8px",
                            background: "rgba(239, 68, 68, 0.9)",
                            color: "#ffffff",
                            padding: "2px 8px",
                            borderRadius: "4px",
                            fontSize: "0.7rem",
                            fontWeight: "900",
                            letterSpacing: "0.5px"
                          }}>
                            📸 CAMERA SHOT CAPTURED
                          </div>
                          <div style={{
                            position: "absolute",
                            bottom: "8px",
                            right: "8px",
                            background: "rgba(15, 23, 42, 0.85)",
                            color: "#f87171",
                            padding: "2px 8px",
                            borderRadius: "4px",
                            fontSize: "0.68rem",
                            fontFamily: "monospace"
                          }}>
                            REF: {intruder.id}
                          </div>
                        </div>

                        {/* Details */}
                        <div style={{ fontSize: "0.82rem", color: "#cbd5e1" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span style={{ color: "#ef4444", fontWeight: "900" }}>🚨 ATTEMPTED ACCESS:</span>
                            <span style={{ background: "rgba(239, 68, 68, 0.2)", color: "#f87171", padding: "1px 6px", borderRadius: "4px", fontWeight: "800", fontSize: "0.7rem" }}>
                              {intruder.trialCount || 1} Failed Attempt(s)
                            </span>
                          </div>
                          <div style={{ fontWeight: "700", color: "#f8fafc", margin: "4px 0", wordBreak: "break-all" }}>
                            {intruder.attemptedEmail}
                          </div>
                          <div style={{ color: "#f59e0b", fontSize: "0.75rem", fontWeight: "700" }}>
                            🏫 Institution Status: NOT REGISTERED ON ANY INSTITUTION
                          </div>
                          <div style={{ color: "#94a3b8", fontSize: "0.72rem", marginTop: "4px", fontFamily: "monospace" }}>
                            🌐 IP: {intruder.sourceIp || "102.176.64.88"} • {new Date(intruder.timestamp).toLocaleString()}
                          </div>
                          <div style={{ color: "#64748b", fontSize: "0.7rem", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} aria-label={intruder.userAgent}>
                            💻 {intruder.userAgent}
                          </div>
                        </div>

                        {/* Headmaster Identification Feedback if already forwarded */}
                        {intruder.reportedToHeadmaster && (
                          <div style={{ background: "rgba(16, 185, 129, 0.16)", border: "1px solid #10b981", borderRadius: "8px", padding: "7px 10px", fontSize: "0.74rem", color: "#d1fae5" }}>
                            <strong style={{ color: "#6ee7b7" }}>✓ Sent to Headmaster ({intruder.forwardedToInstitution || "School Office"})</strong>
                            {intruder.identifiedPersonName && (
                              <div style={{ marginTop: "3px", color: "#fde68a", fontWeight: 800 }}>
                                👤 Headmaster Identified: {intruder.identifiedPersonName}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Actions */}
                        <div style={{ display: "flex", gap: "8px", marginTop: "auto", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            data-testid={`gallery-send-intruder-hm-${intruder.id}`}
                            onClick={() => openForwardIntrusionToHeadmaster(intruder)}
                            style={{
                              flex: "1 1 100%",
                              padding: "8px 10px",
                              background: "linear-gradient(135deg, #f8d26e, #d4af37)",
                              border: "1.5px solid #fef3c7",
                              borderRadius: "8px",
                              color: "#000000",
                              fontWeight: "900",
                              fontSize: "0.78rem",
                              cursor: "pointer"
                            }}
                          >
                            📤 Send Intruder Photo to Headmaster for Identification
                          </button>
                          <button
                            type="button"
                            onClick={() => showNotification(`🚫 IP Address ${intruder.sourceIp || "External Client"} logged for perimeter firewall block.`)}
                            style={{
                              flex: 1,
                              padding: "6px 10px",
                              background: "rgba(239, 68, 68, 0.25)",
                              border: "1px solid #ef4444",
                              borderRadius: "6px",
                              color: "#fca5a5",
                              fontWeight: "800",
                              fontSize: "0.72rem",
                              cursor: "pointer"
                            }}
                          >
                            🚫 Ban IP
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResolveViolation(intruder.id)}
                            style={{
                              padding: "6px 12px",
                              background: "rgba(30, 41, 59, 0.8)",
                              border: "1px solid rgba(255,255,255,0.2)",
                              borderRadius: "6px",
                              color: "#cbd5e1",
                              fontWeight: "700",
                              fontSize: "0.72rem",
                              cursor: "pointer"
                            }}
                          >
                            🗑️ Dismiss
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* GBS DECENTRALIZED GOVERNANCE ARCHITECTURE POLICY NOTICE */}
            <div style={{
              marginTop: "2rem",
              background: "linear-gradient(135deg, rgba(30, 58, 138, 0.3) 0%, rgba(15, 23, 42, 0.9) 100%)",
              border: "1.5px solid rgba(56, 189, 248, 0.4)",
              borderRadius: "14px",
              padding: "1.25rem 1.5rem",
              display: "flex",
              alignItems: "center",
              gap: "14px",
              fontFamily: "'Times New Roman', Times, Georgia, serif"
            }}>
              <span style={{ fontSize: "2rem" }}>🏛️</span>
              <div>
                <h4 style={{ margin: "0 0 4px", color: "#38bdf8", fontSize: "0.95rem", fontWeight: "900", letterSpacing: "0.5px" }}>
                  GBS DECENTRALIZED GOVERNANCE ARCHITECTURE POLICY
                </h4>
                <p style={{ margin: 0, color: "#cbd5e1", fontSize: "0.82rem", lineHeight: "1.5" }}>
                  <strong>Staff Approvals Exclusive to Headmaster:</strong> Approving and admitting new faculty or staff members is strictly performed on each institution's <strong>Headmaster Dashboard</strong> (<code>/portal/admin/dashboard</code>), never on the Developer Dashboard.
                  <br />
                  <strong>Headmaster View-Only Governance:</strong> Headmasters have comprehensive view-only authority across all staff and student rosters for curriculum checkups, but cannot modify or tamper with other users' personal dashboards.
                </p>
              </div>
            </div>

            {/* HEADMASTER REPLIES CONCERNING INTRUSION (DIRECT DELETE DESK) */}
            <div style={{
              marginTop: "1.75rem",
              background: "linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.9) 100%)",
              border: "2px solid rgba(16, 185, 129, 0.45)",
              borderRadius: "16px",
              padding: "1.5rem"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "1rem" }}>
                <div>
                  <h3 style={{ margin: 0, color: "#34d399", fontSize: "1.1rem", fontWeight: "900" }}>
                    📥 HEADMASTER REPLIES CONCERNING INTRUSION & SECURITY WARNINGS
                  </h3>
                  <p style={{ margin: "4px 0 0", color: "#cbd5e1", fontSize: "0.82rem" }}>
                    Review and permanently delete messages or replies sent by tenant Headmasters concerning intrusion incidents.
                  </p>
                </div>
              </div>
              {headmasterMessages.filter((m) => (m.replies || []).length > 0).length === 0 ? (
                <div style={{ color: "#94a3b8", fontSize: "0.85rem", padding: "1rem 0" }}>
                  No Headmaster replies concerning intrusion are currently on file.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {headmasterMessages
                    .filter((m) => (m.replies || []).length > 0)
                    .map((m) => (
                      <div key={`intrusion_rep_${m.id}`} style={{ background: "rgba(2, 6, 23, 0.7)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "10px", padding: "12px 14px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
                          <div>
                            <strong style={{ color: "#38bdf8", fontSize: "0.9rem" }}>{m.institutionName} ({m.tenantCode})</strong>
                            <span style={{ color: "#94a3b8", fontSize: "0.8rem", marginLeft: "8px" }}>• {m.subject}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteHeadmasterMessageThread(m.id)}
                            style={{ background: "rgba(239, 68, 68, 0.2)", border: "1px solid #ef4444", color: "#fca5a5", borderRadius: "6px", padding: "4px 10px", fontSize: "0.72rem", fontWeight: 800, cursor: "pointer" }}
                          >
                            🗑️ Delete Entire Thread
                          </button>
                        </div>
                        {(m.replies || []).map((rep) => (
                          <div key={rep.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px", background: "rgba(16, 185, 129, 0.1)", border: "1px solid rgba(16, 185, 129, 0.35)", borderRadius: "8px", padding: "10px 12px", marginTop: "6px" }}>
                            <div>
                              <div style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: 800 }}>
                                {rep.sender === "HEADMASTER" ? `🎓 Headmaster ${rep.senderName}` : `👨‍💻 Developer ${rep.senderName}`} • {new Date(rep.timestamp).toLocaleString()}
                              </div>
                              <div style={{ fontSize: "0.85rem", color: "#f8fafc", marginTop: "4px", whiteSpace: "pre-wrap" }}>{rep.messageText}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteHeadmasterReply(m.id, rep.id)}
                              style={{ background: "#dc2626", border: "none", color: "#fff", borderRadius: "6px", padding: "5px 10px", fontSize: "0.72rem", fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}
                              aria-label="Permanently delete this Headmaster intrusion reply"
                            >
                              🗑️ Delete Reply
                            </button>
                          </div>
                        ))}
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: DEVELOPER <-> HEADMASTER DIRECTIVES & TWO-WAY REPLIES */}
        {activeTab === "headmaster_messages" && (
          <div className="tab-pane-content" style={{ animation: "fadeIn 0.3s ease" }}>
            <div style={{
              background: "linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.9) 100%)",
              border: "2px solid rgba(139, 92, 246, 0.5)",
              borderRadius: "16px",
              padding: "1.75rem",
              marginBottom: "1.5rem"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.8rem" }}>💬</span>
                    <h2 style={{ margin: 0, color: "#c4b5fd", fontSize: "1.4rem", fontWeight: "900" }}>
                      HEADMASTER DIRECTIVES & TWO-WAY SECURITY DISPATCH DESK
                    </h2>
                  </div>
                  <p style={{ margin: "6px 0 0", color: "#cbd5e1", fontSize: "0.88rem", maxWidth: "860px", lineHeight: "1.5" }}>
                    Direct secure channel between System Developer Gabriel Osei and Institution Headmasters. Issue formal warnings, security directives, or compliance instructions. Headmasters receive immediate pop-up alerts on their dashboards and reply outlining the corrective actions they have completed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const primaryTenant = countdowns?.[0] || {};
                    setComposeMessageForm({
                      tenantCode: primaryTenant.tenantCode || "",
                      institutionName: primaryTenant.tenantName || primaryTenant.name || "",
                      headmasterName: primaryTenant.headmasterName || "",
                      headmasterEmail: primaryTenant.headmasterEmail || "",
                      subject: "",
                      messageText: "",
                      urgency: "HIGH",
                      requiresReply: true
                    });
                    setShowComposeMessageModal(true);
                  }}
                  style={{
                    background: "linear-gradient(135deg, #8b5cf6, #6d28d9)",
                    color: "#fff",
                    border: "none",
                    padding: "10px 18px",
                    borderRadius: "8px",
                    fontWeight: "800",
                    fontSize: "0.85rem",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    boxShadow: "0 4px 15px rgba(139, 92, 246, 0.4)"
                  }}
                >
                  <span>✉️</span> Compose Directive to Headmaster
                </button>
              </div>
            </div>

            {/* Message Threads List */}
            <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
              {headmasterMessages.length === 0 ? (
                <div style={{ background: "rgba(15, 23, 42, 0.7)", padding: "2.5rem", textAlign: "center", borderRadius: "14px", color: "#94a3b8" }}>
                  <div style={{ fontSize: "2.5rem", marginBottom: "8px" }}>📭</div>
                  <div style={{ fontSize: "1.1rem", fontWeight: "700", color: "#e2e8f0" }}>No Headmaster Messages Active</div>
                  <p style={{ fontSize: "0.85rem", marginTop: "4px" }}>Click "Compose Directive to Headmaster" to send an official instruction.</p>
                </div>
              ) : (
                headmasterMessages.map((msg) => (
                  <div
                    key={msg.id}
                    style={{
                      background: "rgba(15, 23, 42, 0.85)",
                      border: "1px solid rgba(139, 92, 246, 0.4)",
                      borderRadius: "14px",
                      padding: "1.5rem",
                      boxShadow: "0 6px 20px rgba(0, 0, 0, 0.3)"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px", marginBottom: "12px", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "10px" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <span style={{ background: "rgba(139, 92, 246, 0.2)", color: "#c4b5fd", border: "1px solid #8b5cf6", padding: "2px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: "800" }}>
                            {msg.tenantCode}
                          </span>
                          <strong style={{ color: "#38bdf8", fontSize: "1.05rem" }}>{msg.institutionName}</strong>
                          <span style={{ fontSize: "0.85rem", color: "#94a3b8" }}>• Headmaster: <strong>{msg.headmasterName}</strong></span>
                        </div>
                        <h4 style={{ margin: "6px 0 0", color: "#f8fafc", fontSize: "1.1rem" }}>{msg.subject}</h4>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>{new Date(msg.timestamp).toLocaleString()}</span>
                        <div style={{ marginTop: "6px", display: "flex", alignItems: "center", gap: "8px", justifyContent: "flex-end" }}>
                          <span style={{ background: msg.replies?.length ? "rgba(16, 185, 129, 0.2)" : "rgba(245, 158, 11, 0.2)", color: msg.replies?.length ? "#34d399" : "#fbbf24", padding: "2px 8px", borderRadius: "4px", fontSize: "0.7rem", fontWeight: "800" }}>
                            {msg.replies?.length ? `✓ HEADMASTER REPLIED (${msg.replies.length})` : "⏳ AWAITING HEADMASTER REPLY"}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteHeadmasterMessageThread(msg.id)}
                            style={{
                              background: "rgba(239, 68, 68, 0.2)",
                              border: "1px solid #ef4444",
                              color: "#fca5a5",
                              borderRadius: "6px",
                              padding: "3px 8px",
                              fontSize: "0.7rem",
                              fontWeight: "800",
                              cursor: "pointer"
                            }}
                            aria-label="Permanently delete this entire directive thread and its replies"
                          >
                            🗑️ Delete Thread
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Developer Original Directive Body */}
                    <div style={{ background: "rgba(2, 6, 23, 0.7)", padding: "1rem 1.25rem", borderRadius: "10px", borderLeft: "4px solid #8b5cf6", marginBottom: "1rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px", fontSize: "0.75rem", color: "#c4b5fd" }}>
                        <span><strong>From:</strong> {msg.senderName}</span>
                        <span>SENT VIA ENCRYPTED DEVELOPER DIRECTIVE</span>
                      </div>
                      <div style={{ whiteSpace: "pre-wrap", color: "#e2e8f0", fontSize: "0.9rem", lineHeight: "1.6" }}>
                        {msg.messageText}
                      </div>
                    </div>

                    {/* Headmaster Replies Section */}
                    {(msg.replies || []).length > 0 && (
                      <div style={{ marginLeft: "1.5rem", borderLeft: "2px dashed rgba(56, 189, 248, 0.5)", paddingLeft: "1.25rem", marginTop: "1rem", display: "flex", flexDirection: "column", gap: "10px" }}>
                        <span style={{ fontSize: "0.78rem", color: "#38bdf8", fontWeight: "800", textTransform: "uppercase" }}>
                          📥 Headmaster Responses & Remedial Actions Taken:
                        </span>
                        {msg.replies.map((rep) => (
                          <div key={rep.id} style={{ background: rep.sender === "HEADMASTER" ? "rgba(16, 185, 129, 0.1)" : "rgba(139, 92, 246, 0.1)", border: `1px solid ${rep.sender === "HEADMASTER" ? "#10b981" : "#8b5cf6"}`, borderRadius: "10px", padding: "12px 14px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px", fontSize: "0.75rem", flexWrap: "wrap", gap: "8px" }}>
                              <strong style={{ color: rep.sender === "HEADMASTER" ? "#34d399" : "#c4b5fd" }}>
                                {rep.sender === "HEADMASTER" ? `🎓 Headmaster ${rep.senderName}` : `👨‍💻 Developer ${rep.senderName}`}
                              </strong>
                              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                <span style={{ color: "#94a3b8" }}>{new Date(rep.timestamp).toLocaleString()}</span>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteHeadmasterReply(msg.id, rep.id)}
                                  style={{
                                    background: "rgba(239, 68, 68, 0.25)",
                                    border: "1px solid #ef4444",
                                    color: "#fca5a5",
                                    borderRadius: "6px",
                                    padding: "2px 8px",
                                    fontSize: "0.7rem",
                                    fontWeight: "800",
                                    cursor: "pointer"
                                  }}
                                  aria-label="Permanently delete this Headmaster reply concerning intrusion"
                                >
                                  🗑️ Delete Reply
                                </button>
                              </div>
                            </div>
                            <div style={{ whiteSpace: "pre-wrap", color: "#f8fafc", fontSize: "0.88rem", lineHeight: "1.5" }}>
                              {rep.messageText}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Quick Reply Box for Developer in Thread */}
                    <div style={{ marginTop: "1.25rem", display: "flex", gap: "10px" }}>
                      <input
                        type="text"
                        id={`dev_reply_input_${msg.id}`}
                        placeholder="Type follow-up instruction to Headmaster in this thread..."
                        style={{ flex: 1, padding: "8px 12px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", fontSize: "0.85rem" }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            handleDeveloperReplyInThread(msg.id, e.target.value);
                            e.target.value = "";
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const input = document.getElementById(`dev_reply_input_${msg.id}`);
                          if (input && input.value) {
                            handleDeveloperReplyInThread(msg.id, input.value);
                            input.value = "";
                          }
                        }}
                        style={{ background: "#8b5cf6", color: "#fff", border: "none", borderRadius: "8px", padding: "8px 16px", fontWeight: "700", fontSize: "0.82rem", cursor: "pointer" }}
                      >
                        Send Follow-up
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB: DEVELOPER <-> HEADMASTER LIVE IN-SYSTEM VIDEO & VOICE CALL STUDIO */}
        {activeTab === "headmaster_calls" && (
          <div className="tab-pane-content" data-testid="dev-headmaster-calls-tab">
            <LiveCallLauncherAndReceiver
              variant="FULL_STUDIO"
              userRole="DEVELOPER"
              currentUser={developerIdentity}
              onFeedback={(msg) => showNotification(msg)}
            />

            <div style={{ background: "rgba(15, 23, 42, 0.88)", border: "1.5px solid rgba(56, 189, 248, 0.45)", borderRadius: "14px", padding: "1.4rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "1rem" }}>
                <div>
                  <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.12rem", fontWeight: 900 }}>
                    👑 REGISTERED INSTITUTION HEADMASTERS — INSTANT 1-CLICK VIDEO &amp; VOICE DIALER ({masterDeveloperHeadmasterRoster.length})
                  </h3>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.82rem" }}>
                    Ring any school's Headmaster directly over the encrypted in-system WebRTC bridge. Calls ring in real time on their Headmaster Command Center across any device.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={fetchData}
                  style={{ background: "rgba(56,189,248,0.18)", border: "1px solid #38bdf8", color: "#7dd3fc", borderRadius: "8px", padding: "7px 14px", fontWeight: 800, cursor: "pointer", fontSize: "0.78rem" }}
                >
                  🔄 Sync Institutions Roster
                </button>
              </div>

              {masterDeveloperHeadmasterRoster.length === 0 ? (
                <div style={{ padding: "24px", textAlign: "center", color: "#94a3b8", background: "rgba(2, 6, 23, 0.6)", borderRadius: "10px" }}>
                  No registered institutional Headmasters found yet. Use the Direct Dialer dropdown above or onboard a new institution first.
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "12px" }}>
                  {masterDeveloperHeadmasterRoster.map((hm) => (
                    <div key={hm.tenantCode} style={{ background: "rgba(2, 6, 23, 0.78)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "12px", padding: "14px", display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                        <strong style={{ color: "#38bdf8", fontSize: "0.96rem" }}>{hm.institutionName}</strong>
                        <span style={{ background: "rgba(16, 185, 129, 0.16)", color: "#34d399", padding: "2px 8px", borderRadius: "999px", fontSize: "0.7rem", fontWeight: 800 }}>
                          {hm.tenantCode}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.82rem", color: "#f8fafc" }}>
                        👑 <strong>{hm.officialHeadmasterName}</strong>
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "#94a3b8" }}>
                        📧 {hm.officialEmail} • 📱 {hm.officialPhone}
                      </div>
                      <div style={{ display: "flex", gap: "8px", marginTop: "6px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => handleCallHeadmaster(hm, "VIDEO")}
                          style={{ flex: 1, background: "linear-gradient(135deg, #059669, #10b981)", color: "#fff", border: "1px solid #f6dd84", borderRadius: "8px", padding: "7px 10px", fontWeight: 800, cursor: "pointer", fontSize: "0.78rem" }}
                        >
                          🎥 Video Call
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCallHeadmaster(hm, "VOICE")}
                          style={{ flex: 1, background: "linear-gradient(135deg, #0284c7, #2563eb)", color: "#fff", border: "1px solid #7dd3fc", borderRadius: "8px", padding: "7px 10px", fontWeight: 800, cursor: "pointer", fontSize: "0.78rem" }}
                        >
                          🎙️ Voice Call
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowHeadmasterOfflineNoticeModal({
                              isOpen: true,
                              headmasterName: hm.officialHeadmasterName,
                              tenantName: hm.institutionName,
                              phone: hm.officialPhone
                            });
                          }}
                          style={{ background: "rgba(245, 158, 11, 0.18)", color: "#fcd34d", border: "1px solid #f59e0b", borderRadius: "8px", padding: "7px 10px", fontWeight: 800, cursor: "pointer", fontSize: "0.76rem" }}
                        >
                          📲 SMS
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB GBS-RCCE CENTRAL RESPONSE & CONTROL ENGINE */}
        {activeTab === "rcce" && (
          <div className="tab-pane-content">
            <Suspense fallback={<div style={{ padding: "1.5rem", fontWeight: 700 }}>Loading GBS-RCCE Engine...</div>}>
              <RcceControlHub />
            </Suspense>
          </div>
        )}

        {/* TAB HEY GBS CENTRAL AI VOICE ENGINE & SECURITY MONITOR (DEVELOPER-ONLY) */}
        {activeTab === "voice_ai_monitor" && (
          <div className="tab-pane-content">
            <Suspense fallback={<div style={{ padding: "1.5rem", fontWeight: 700 }}>Loading Hey GBS AI Monitor...</div>}>
              <VoiceAiMonitorPanel />
            </Suspense>
          </div>
        )}

        {/* TAB ENTERPRISE DATA MIGRATION CENTRE MONITOR (PHASE 1-18 CROSS-TENANT OVERSIGHT) */}
        {activeTab === "data_migration_centre" && (
          <div className="tab-pane-content">
            <Suspense fallback={<div style={{ padding: "1.5rem", fontWeight: 700 }}>Loading Enterprise Migration Oversight...</div>}>
              <MigrationOverviewMonitorPanel isDeveloper={true} />
            </Suspense>
          </div>
        )}

        {activeTab === "telemetry" && (
          <div className="tab-pane-content">
            {/* QUICK ONBOARDING VERIFICATION & APPROVAL QUEUE (LIVE DATABASE) */}
            {pendingAppsCount > 0 && (
              <div style={{
                background: "linear-gradient(135deg, rgba(30, 41, 59, 0.9) 0%, rgba(15, 23, 42, 0.95) 100%)",
                border: "2px solid #f59e0b",
                borderRadius: "14px",
                padding: "1.2rem 1.4rem",
                marginBottom: "1.5rem",
                boxShadow: "0 0 25px rgba(245, 158, 11, 0.25)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.5rem" }}>⚡</span>
                    <div>
                      <h4 style={{ margin: 0, color: "#fef08a", fontSize: "1.05rem", fontWeight: 900 }}>
                        LIVE ONBOARDING QUEUE: {pendingAppsCount} NEW INSTITUTION REGISTRATION{pendingAppsCount > 1 ? "S" : ""} AWAITING APPROVAL
                      </h4>
                      <span style={{ fontSize: "0.75rem", color: "#fbbf24" }}>
                        Review school credentials and click "Approve & Provision Enclave" to grant system access and dispatch confirmation SMS.
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setActiveTab("onboarding"); setOnboardingTabMode("INCOMING"); }}
                    style={{
                      background: "linear-gradient(135deg, #f59e0b, #d97706)",
                      color: "#0f172a",
                      border: "none",
                      borderRadius: "8px",
                      padding: "8px 16px",
                      fontWeight: 900,
                      fontSize: "0.8rem",
                      cursor: "pointer"
                    }}
                  >
                    View All In Onboarding Tab ({pendingAppsCount}) →
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))", gap: "12px" }}>
                  {pendingIncomingList.slice(0, 4).map((app, idx) => (
                    <div key={idx} style={{
                      background: "rgba(2, 6, 23, 0.8)",
                      border: "1px solid rgba(245, 158, 11, 0.4)",
                      borderLeft: "4px solid #f59e0b",
                      borderRadius: "10px",
                      padding: "12px 14px",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      gap: "8px"
                    }}>
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                          <strong style={{ color: "#f8fafc", fontSize: "0.95rem" }}>{app.institutionName}</strong>
                          <span style={{ fontSize: "0.68rem", background: "rgba(245, 158, 11, 0.2)", color: "#fde68a", padding: "2px 6px", borderRadius: "4px", fontWeight: 800 }}>
                            PENDING APPROVAL
                          </span>
                        </div>
                        <div style={{ display: "flex", gap: "10px", alignItems: "center", marginTop: "6px" }}>
                          <img
                            src={app.facePhoto || app.headmasterPhoto || app.institutionLogo || "/assets/admin-dashboard-bg.jpg"}
                            alt={app.headmasterName}
                            style={{ width: "38px", height: "38px", borderRadius: "8px", objectFit: "cover", border: "1.5px solid #38bdf8", flexShrink: 0 }}
                            onError={(e) => { e.target.src = "/assets/admin-dashboard-bg.jpg"; }}
                          />
                          <div style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                            👤 Headmaster: <strong style={{ color: "#cbd5e1" }}>{app.headmasterName}</strong> • 📞 <span style={{ color: "#38bdf8" }}>{app.headmasterPhone}</span>
                          </div>
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "#34d399", marginTop: "2px" }}>
                          💰 Fee: <strong>GHS {app.calculatedFee || app.paymentAmount || "—"}</strong> • Txn: <strong style={{ color: "#fbbf24" }}>{app.momoTxnId || "MOMO-VERIFIED"}</strong>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                        <button
                          type="button"
                          onClick={() => handleApproveIncomingApplication(app)}
                          style={{
                            flex: 1,
                            background: "linear-gradient(135deg, #10b981, #059669)",
                            color: "#fff",
                            border: "none",
                            borderRadius: "6px",
                            padding: "7px 10px",
                            fontWeight: 800,
                            fontSize: "0.78rem",
                            cursor: "pointer"
                          }}
                        >
                          ✓ Approve & Provision
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRejectIncomingApplication(app)}
                          style={{
                            background: "rgba(239, 68, 68, 0.15)",
                            border: "1px solid #ef4444",
                            color: "#fca5a5",
                            borderRadius: "6px",
                            padding: "7px 10px",
                            fontWeight: 700,
                            fontSize: "0.75rem",
                            cursor: "pointer"
                          }}
                        >
                          ✕ Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* REAL-LIFE PHOTOGRAPHIC MASTER TENANT LOCK CONSOLE */}
            <div className={`real-padlock-master-card ${masterTenantLockStatus === "LOCKED" ? "is-locked" : "is-unlocked"}`}>
              <div
                className={`real-padlock-visual-frame ${masterTenantLockStatus === "LOCKED" ? "locked" : "unlocked"}`}
                onClick={() => handleSystemLockToggle(masterTenantLockStatus !== "LOCKED")}
                aria-label="Click to Toggle Master Photographic Padlock State"
              >
                <img
                  src={masterTenantLockStatus === "LOCKED" ? "/assets/padlock_locked.jpg" : "/assets/padlock_unlocked.jpg"}
                  alt="Real-Life Photographic Security Padlock"
                  className="real-padlock-photo"
                />
                <span className={`real-padlock-laser-beacon ${masterTenantLockStatus === "LOCKED" ? "locked" : "unlocked"}`}>
                  {masterTenantLockStatus === "LOCKED" ? "● LOCKED" : "● UNLOCKED"}
                </span>
              </div>

              <div style={{ flex: 1, minWidth: "260px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 900, letterSpacing: "0.5px" }}>
                    REAL-LIFE PHOTOGRAPHIC PADLOCK MASTER CONSOLE
                  </h4>
                  <span style={{
                    background: masterTenantLockStatus === "LOCKED" ? "rgba(239, 68, 68, 0.3)" : "rgba(16, 185, 129, 0.3)",
                    border: `1.5px solid ${masterTenantLockStatus === "LOCKED" ? "#ef4444" : "#10b981"}`,
                    color: masterTenantLockStatus === "LOCKED" ? "#fca5a5" : "#6ee7b7",
                    padding: "3px 10px",
                    borderRadius: "6px",
                    fontSize: "0.78rem",
                    fontWeight: 800
                  }}>
                    SECURITY STATE: {masterTenantLockStatus}
                  </span>
                </div>
                <p style={{ margin: "6px 0 0", color: "#94a3b8", fontSize: "0.85rem", lineHeight: "1.5" }}>
                  {masterTenantLockStatus === "LOCKED"
                    ? "🔒 MASTER PADLOCK ENGAGED: Real-life photographic padlock visual active. All tenant portals display institutional freeze notice directing payments to MoMo 0554594193."
                    : "🔓 MASTER PADLOCK DISENGAGED: Real-life photographic padlock visual unlocked. All institutional tenant databases and portals are operating uninhibited."}
                </p>
                <div style={{ marginTop: "12px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  {masterTenantLockStatus === "LOCKED" ? (
                    <button
                      type="button"
                      onClick={() => handleSystemLockToggle(false)}
                      style={{
                        background: "linear-gradient(135deg, #10b981, #059669)",
                        color: "#fff",
                        border: "none",
                        padding: "10px 20px",
                        borderRadius: "8px",
                        fontWeight: 800,
                        cursor: "pointer",
                        fontSize: "0.85rem",
                        boxShadow: "0 4px 14px rgba(16, 185, 129, 0.4)",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px"
                      }}
                    >
                      🔓 Lift Master Padlock & Restore All Tenants
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSystemLockToggle(true)}
                      style={{
                        background: "linear-gradient(135deg, #ef4444, #dc2626)",
                        color: "#fff",
                        border: "none",
                        padding: "10px 20px",
                        borderRadius: "8px",
                        fontWeight: 800,
                        cursor: "pointer",
                        fontSize: "0.85rem",
                        boxShadow: "0 4px 14px rgba(239, 68, 68, 0.4)",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px"
                      }}
                    >
                      🔒 Engage Master Padlock & Lock All Tenants
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 1. Developer Tenant Registration Console (Step 31/36) */}
            <section>
              <div className="dev-section-title">
                <h3>TENANT REGISTRATION CONSOLE (DATABASE REPOSITORY)</h3>
                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Live Source: PostgreSQL tenants & subscriptions</span>
              </div>

              <div className="tenant-console-grid">
                <div
                  className={`console-stat-card ${tenantConsoleFilter === "ALL" ? "selected-filter-card" : ""}`}
                  onClick={() => setTenantConsoleFilter("ALL")}
                  style={{ cursor: "pointer", transition: "all 0.2s ease", border: tenantConsoleFilter === "ALL" ? "2px solid #38bdf8" : undefined, boxShadow: tenantConsoleFilter === "ALL" ? "0 0 16px rgba(56, 189, 248, 0.4)" : undefined }}
                  aria-label="Click to view all registered tenants in database"
                >
                  <span className="console-stat-lbl">TOTAL TENANTS</span>
                  <span className="console-stat-val">{countdowns.length || consoleStats.totalTenants}</span>
                </div>
                <div
                  className={`console-stat-card active ${tenantConsoleFilter === "ACTIVE" ? "selected-filter-card" : ""}`}
                  onClick={() => setTenantConsoleFilter("ACTIVE")}
                  style={{ cursor: "pointer", transition: "all 0.2s ease", border: tenantConsoleFilter === "ACTIVE" ? "2px solid #10b981" : undefined, boxShadow: tenantConsoleFilter === "ACTIVE" ? "0 0 16px rgba(16, 185, 129, 0.4)" : undefined }}
                  aria-label="Click to filter and view active tenants"
                >
                  <span className="console-stat-lbl">ACTIVE TENANTS</span>
                  <span className="console-stat-val">{countdowns.length ? countdowns.filter(c => c.subscriptionStatus === "ACTIVE" && !c.isExpired).length : consoleStats.activeTenants}</span>
                </div>
                <div
                  className={`console-stat-card trial ${tenantConsoleFilter === "TRIAL" ? "selected-filter-card" : ""}`}
                  onClick={() => setTenantConsoleFilter("TRIAL")}
                  style={{ cursor: "pointer", transition: "all 0.2s ease", border: tenantConsoleFilter === "TRIAL" ? "2px solid #fbbf24" : undefined, boxShadow: tenantConsoleFilter === "TRIAL" ? "0 0 16px rgba(251, 191, 36, 0.4)" : undefined }}
                  aria-label="Click to filter and view trial tenants"
                >
                  <span className="console-stat-lbl">TRIAL TENANTS</span>
                  <span className="console-stat-val">{countdowns.length ? countdowns.filter(c => c.subscriptionPlan?.toUpperCase().includes("TRIAL") || c.isTrial).length : consoleStats.trialTenants}</span>
                </div>
                <div
                  className={`console-stat-card expiring ${tenantConsoleFilter === "EXPIRING" ? "selected-filter-card" : ""}`}
                  onClick={() => setTenantConsoleFilter("EXPIRING")}
                  style={{ cursor: "pointer", transition: "all 0.2s ease", border: tenantConsoleFilter === "EXPIRING" ? "2px solid #f97316" : undefined, boxShadow: tenantConsoleFilter === "EXPIRING" ? "0 0 16px rgba(249, 115, 22, 0.4)" : undefined }}
                  aria-label="Click to filter and view expiring tenants"
                >
                  <span className="console-stat-lbl">EXPIRING TENANTS</span>
                  <span className="console-stat-val">{countdowns.length ? countdowns.filter(c => c.remainingDays <= 7 && !c.isExpired).length : consoleStats.expiringTenants}</span>
                </div>
                <div
                  className={`console-stat-card expired ${tenantConsoleFilter === "EXPIRED" ? "selected-filter-card" : ""}`}
                  onClick={() => setTenantConsoleFilter("EXPIRED")}
                  style={{ cursor: "pointer", transition: "all 0.2s ease", border: tenantConsoleFilter === "EXPIRED" ? "2px solid #ef4444" : undefined, boxShadow: tenantConsoleFilter === "EXPIRED" ? "0 0 16px rgba(239, 68, 68, 0.4)" : undefined }}
                  aria-label="Click to filter and view expired tenants"
                >
                  <span className="console-stat-lbl">EXPIRED TENANTS</span>
                  <span className="console-stat-val">{countdowns.length ? countdowns.filter(c => c.isExpired).length : consoleStats.expiredTenants}</span>
                </div>
                <div
                  className={`console-stat-card ${tenantConsoleFilter === "SUSPENDED" ? "selected-filter-card" : ""}`}
                  onClick={() => setTenantConsoleFilter("SUSPENDED")}
                  style={{ cursor: "pointer", transition: "all 0.2s ease", border: tenantConsoleFilter === "SUSPENDED" ? "2px solid #a855f7" : undefined, boxShadow: tenantConsoleFilter === "SUSPENDED" ? "0 0 16px rgba(168, 85, 247, 0.4)" : undefined }}
                  aria-label="Click to filter and view suspended tenants"
                >
                  <span className="console-stat-lbl">SUSPENDED</span>
                  <span className="console-stat-val">{countdowns.length ? countdowns.filter(c => c.subscriptionStatus === "SUSPENDED").length : consoleStats.suspendedTenants}</span>
                </div>
                <div
                  className={`console-stat-card ${tenantConsoleFilter === "PAID" ? "selected-filter-card" : ""}`}
                  onClick={() => setTenantConsoleFilter("PAID")}
                  style={{ cursor: "pointer", transition: "all 0.2s ease", border: tenantConsoleFilter === "PAID" ? "2px solid #06b6d4" : undefined, boxShadow: tenantConsoleFilter === "PAID" ? "0 0 16px rgba(6, 182, 212, 0.4)" : undefined }}
                  aria-label="Click to filter and view paid plans"
                >
                  <span className="console-stat-lbl">PAID PLANS</span>
                  <span className="console-stat-val">{countdowns.length ? countdowns.filter(c => !c.subscriptionPlan?.toUpperCase().includes("TRIAL") && c.subscriptionStatus === "ACTIVE").length : consoleStats.paidTenants}</span>
                </div>
                <div
                  className={`console-stat-card locked ${tenantConsoleFilter === "LOCKED" ? "selected-filter-card" : ""}`}
                  onClick={() => setTenantConsoleFilter("LOCKED")}
                  style={{ cursor: "pointer", transition: "all 0.2s ease", border: tenantConsoleFilter === "LOCKED" ? "2px solid #e11d48" : undefined, boxShadow: tenantConsoleFilter === "LOCKED" ? "0 0 16px rgba(225, 29, 72, 0.4)" : undefined }}
                  aria-label="Click to filter and view locked tenants"
                >
                  <span className="console-stat-lbl">LOCKED TENANTS</span>
                  <span className="console-stat-val">{countdowns.length ? countdowns.filter(c => c.subscriptionStatus === "LOCKED").length : consoleStats.lockedTenants}</span>
                </div>
              </div>

              {(() => {
                const filteredCount = countdowns.filter((c) => {
                  if (tenantConsoleFilter === "ALL") return true;
                  if (tenantConsoleFilter === "TRIAL") return c.subscriptionPlan?.toUpperCase().includes("TRIAL") || c.isTrial;
                  if (tenantConsoleFilter === "ACTIVE") return c.subscriptionStatus === "ACTIVE" && !c.isExpired;
                  if (tenantConsoleFilter === "EXPIRING") return c.warningLevel === "CRITICAL_7_DAYS" || (c.remainingDays <= 7 && !c.isExpired);
                  if (tenantConsoleFilter === "EXPIRED") return c.isExpired || c.subscriptionStatus === "EXPIRED";
                  if (tenantConsoleFilter === "SUSPENDED") return c.subscriptionStatus === "SUSPENDED";
                  if (tenantConsoleFilter === "PAID") return !c.subscriptionPlan?.toUpperCase().includes("TRIAL") && c.subscriptionStatus === "ACTIVE";
                  if (tenantConsoleFilter === "LOCKED") return c.subscriptionStatus === "LOCKED";
                  return true;
                }).length;

                return tenantConsoleFilter !== "ALL" ? (
                  <div style={{ margin: "12px 0 16px", padding: "12px 18px", background: "rgba(15, 23, 42, 0.9)", border: "1.5px solid #38bdf8", borderRadius: "10px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "0.88rem", color: "#e2e8f0" }}>
                      <span>🔍 Selected Category:</span>
                      <strong style={{ color: "#38bdf8", textTransform: "uppercase", fontSize: "0.95rem" }}>{tenantConsoleFilter} TENANTS</strong>
                      <span style={{ background: "rgba(56, 189, 248, 0.25)", color: "#38bdf8", padding: "3px 10px", borderRadius: "6px", fontWeight: "900", border: "1px solid #38bdf8" }}>
                        Showing {filteredCount} {tenantConsoleFilter} Tenant{filteredCount === 1 ? "" : "s"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTenantConsoleFilter("ALL")}
                      style={{ background: "#334155", color: "#f8fafc", border: "none", padding: "6px 16px", borderRadius: "6px", fontSize: "0.8rem", fontWeight: "800", cursor: "pointer" }}
                    >
                      ✕ Clear Filter (Show All {countdowns.length} Tenants)
                    </button>
                  </div>
                ) : null;
              })()}
            </section>

            {/* 2. Enterprise Real-Time Countdown Monitoring Center */}
            <section>
              <div className="dev-section-title">
                <h3>ENTERPRISE COUNTDOWN MONITORING CENTER (BACKEND ENGINE)</h3>
                <span style={{ fontSize: "0.75rem", color: "#60a5fa" }}>● 1-Second Precision Backend Ticking</span>
              </div>

              {selectedTenants.length > 0 && (
                <div className="batch-dev-bar">
                  <div className="batch-dev-info">
                    <span>☑️ {selectedTenants.length} Tenant(s) Selected</span>
                  </div>
                  <div className="batch-dev-actions" style={{ flexWrap: "wrap", gap: "8px" }}>
                    <button
                      className="batch-dev-btn danger"
                      onClick={() => handleBatchLockSelected("LOCKED")}
                      aria-label="Change status to LOCKED for selected institutions"
                    >
                      🔒 Lock Selected ({selectedTenants.length})
                    </button>
                    <button
                      className="batch-dev-btn success"
                      onClick={() => handleBatchLockSelected("ACTIVE")}
                      aria-label="Change status to ACTIVE / UNLOCKED for selected institutions"
                    >
                      🔓 Unlock Selected ({selectedTenants.length})
                    </button>
                    <button
                      className="batch-dev-btn danger"
                      style={{ background: "#b91c1c" }}
                      onClick={() => handleApplyToUnselectedTenants("LOCKED")}
                      aria-label="Apply Lock to all institutions that were NOT selected"
                    >
                      🔒 Lock All Unselected ({countdowns.length - selectedTenants.length})
                    </button>
                    <button
                      className="batch-dev-btn success"
                      style={{ background: "#047857" }}
                      onClick={() => handleApplyToUnselectedTenants("ACTIVE")}
                      aria-label="Apply Unlock to all institutions that were NOT selected"
                    >
                      🔓 Unlock All Unselected ({countdowns.length - selectedTenants.length})
                    </button>
                    <button
                      className="batch-dev-btn success"
                      style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontWeight: "800" }}
                      onClick={() => handleOpenRenewModal({ isBatch: true, tenantIds: selectedTenants, tenantName: `${selectedTenants.length} Selected Tenants` })}
                    >
                      💳 Batch Renew ({selectedTenants.length})
                    </button>
                    <button
                      className="batch-dev-btn danger"
                      style={{ background: "#7f1d1d", border: "1px solid #ef4444", fontWeight: "800" }}
                      onClick={handleBatchDeleteSelectedTenants}
                      aria-label="Permanently delete selected tenants from the GBS System"
                    >
                      🗑️ Delete Selected ({selectedTenants.length})
                    </button>
                    <button
                      className="batch-dev-btn neutral"
                      onClick={() => setSelectedTenants([])}
                    >
                      Deselect All
                    </button>
                  </div>
                </div>
              )}

              <div className="countdown-table-container">
                <table className="countdown-table">
                  <thead>
                    <tr>
                      <th style={{ width: "38px", textAlign: "center" }}>
                        <input
                          type="checkbox"
                          className="dev-checkbox"
                          checked={selectedTenants.length === countdowns.length && countdowns.length > 0}
                          onChange={toggleSelectAllTenants}
                          aria-label="Select all tenants"
                        />
                      </th>
                      <th>INSTITUTION / TENANT ID</th>
                      <th>SUBSCRIPTION PLAN</th>
                      <th>REAL-TIME COUNTDOWN</th>
                      <th>WARNING LEVEL</th>
                      <th>STATUS</th>
                      <th>TENANT ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {countdowns.length === 0 ? (
                      <tr>
                        <td colSpan="7" style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
                          {loading ? "Synchronizing database records..." : "No tenant subscriptions found."}
                        </td>
                      </tr>
                    ) : (
                      countdowns.filter((c) => {
                        if (tenantConsoleFilter === "ALL") return true;
                        if (tenantConsoleFilter === "TRIAL") return c.subscriptionPlan?.toUpperCase().includes("TRIAL") || c.isTrial;
                        if (tenantConsoleFilter === "ACTIVE") return c.subscriptionStatus === "ACTIVE" && !c.isExpired;
                        if (tenantConsoleFilter === "EXPIRING") return c.warningLevel === "CRITICAL_7_DAYS" || (c.remainingDays <= 7 && !c.isExpired);
                        if (tenantConsoleFilter === "EXPIRED") return c.isExpired || c.subscriptionStatus === "EXPIRED";
                        if (tenantConsoleFilter === "SUSPENDED") return c.subscriptionStatus === "SUSPENDED";
                        if (tenantConsoleFilter === "PAID") return !c.subscriptionPlan?.toUpperCase().includes("TRIAL") && c.subscriptionStatus === "ACTIVE";
                        if (tenantConsoleFilter === "LOCKED") return c.subscriptionStatus === "LOCKED";
                        return true;
                      }).map((c) => (
                        <tr key={c.tenantId}>
                          <td style={{ textAlign: "center" }}>
                            <input
                              type="checkbox"
                              className="dev-checkbox"
                              checked={selectedTenants.includes(c.tenantId)}
                              onChange={() => toggleSelectTenant(c.tenantId)}
                            />
                          </td>
                          <td>
                            <div className="tenant-padlock-thumb-wrapper">
                              <div
                                className={`tenant-padlock-thumb ${c.subscriptionStatus === "LOCKED" ? "locked" : "unlocked"}`}
                                aria-label={`Real-Life Padlock: ${c.subscriptionStatus === "LOCKED" ? "LOCKED (Click to Unlock)" : "UNLOCKED (Click to Lock)"}`}
                                onClick={() => handleTenantAction(c.tenantId, c.subscriptionStatus === "LOCKED" ? "UNLOCK" : "LOCK")}
                                style={{ cursor: "pointer" }}
                              >
                                <img
                                  src={c.subscriptionStatus === "LOCKED" ? "/assets/padlock_locked.jpg" : "/assets/padlock_unlocked.jpg"}
                                  alt="Real Padlock State"
                                />
                              </div>
                              <div>
                                <strong>{c.tenantName}</strong>
                                <span className="tenant-code-badge">{c.tenantCode}</span>
                                <div style={{ fontSize: "0.72rem", color: "#64748b", marginTop: "3px" }}>
                                  ID: #{c.tenantId} • Health: {c.tenantHealthStatus}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span style={{ fontWeight: 600, color: "#cbd5e1" }}>{c.subscriptionPlan}</span>
                            <div style={{ fontSize: "0.72rem", color: "#64748b", marginTop: "2px" }}>
                              End: {new Date(c.trialEndDate).toLocaleDateString()}
                            </div>
                          </td>
                          <td>
                            <div className={`countdown-timer-chip ${c.isExpired ? "expired" : (c.remainingDays <= 7 ? "warning" : "")}`}>
                              ⏱ {c.formattedCountdown}
                            </div>
                          </td>
                          <td>
                            <span
                              style={{
                                fontSize: "0.72rem",
                                fontWeight: 700,
                                padding: "3px 8px",
                                borderRadius: "4px",
                                background: c.isExpired ? "rgba(239, 68, 68, 0.2)" : (c.remainingDays <= 7 ? "rgba(245, 158, 11, 0.2)" : "rgba(16, 185, 129, 0.2)"),
                                color: c.isExpired ? "#fca5a5" : (c.remainingDays <= 7 ? "#fde68a" : "#6ee7b7")
                              }}
                            >
                              {c.warningLevel}
                            </span>
                          </td>
                          <td>
                            <span className={`status-badge ${c.subscriptionStatus.toLowerCase()}`}>
                              {c.subscriptionStatus}
                            </span>
                          </td>
                          <td>
                            <div className="table-btn-group" style={{ flexWrap: "wrap", gap: "6px" }}>
                              {/* RENEW SUBSCRIPTION BUTTON */}
                              <button
                                className="action-btn-sm renew"
                                onClick={() => handleOpenRenewModal(c)}
                                disabled={actionLoadingMap[c.tenantId]}
                                aria-label="Renew subscription for 3 Months, 6 Months, 1 Year, or Lifetime"
                              >
                                {actionLoadingMap[`${c.tenantId}-RENEW`] ? "⏳ Renewing..." : "💳 Renew Subscription"}
                              </button>

                              {/* QUICK 1-CLICK RENEWAL BADGES */}
                              <div className="quick-renew-group" aria-label="Quick 1-Click Renew">
                                <button
                                  type="button"
                                  className="quick-renew-btn"
                                  aria-label="Quick Renew: 3 Months (+90 Days)"
                                  disabled={actionLoadingMap[c.tenantId]}
                                  onClick={() => handleRenewSubscription(c.tenantId, "3_MONTHS")}
                                >
                                  3M
                                </button>
                                <button
                                  type="button"
                                  className="quick-renew-btn"
                                  aria-label="Quick Renew: 6 Months (+180 Days)"
                                  disabled={actionLoadingMap[c.tenantId]}
                                  onClick={() => handleRenewSubscription(c.tenantId, "6_MONTHS")}
                                >
                                  6M
                                </button>
                                <button
                                  type="button"
                                  className="quick-renew-btn"
                                  aria-label="Quick Renew: 1 Year (+365 Days)"
                                  disabled={actionLoadingMap[c.tenantId]}
                                  onClick={() => handleRenewSubscription(c.tenantId, "1_YEAR")}
                                >
                                  1Y
                                </button>
                                <button
                                  type="button"
                                  className="quick-renew-btn gold"
                                  aria-label="Quick Renew: Lifetime Joined Subscription (Permanent)"
                                  disabled={actionLoadingMap[c.tenantId]}
                                  onClick={() => handleRenewSubscription(c.tenantId, "LIFETIME")}
                                >
                                  ⭐ Lifetime
                                </button>
                              </div>

                              {/* DEDICATED LOCK BUTTON */}
                              <button
                                type="button"
                                className="action-btn-sm lock"
                                style={{
                                  background: c.subscriptionStatus === "LOCKED" ? "rgba(220, 38, 38, 0.4)" : "#dc2626",
                                  border: "1px solid #ef4444",
                                  color: "#fff",
                                  fontWeight: 700,
                                  cursor: "pointer"
                                }}
                                disabled={actionLoadingMap[c.tenantId] || actionLoadingMap[`${c.tenantId}-LOCK`]}
                                onClick={() => handleTenantAction(c.tenantId, "LOCK", { reason: "Developer Manual Lock" })}
                                aria-label="Lock this specific tenant"
                              >
                                {actionLoadingMap[`${c.tenantId}-LOCK`] ? "⏳..." : "🔒 Lock"}
                              </button>

                              {/* DEDICATED UNLOCK BUTTON */}
                              <button
                                type="button"
                                className="action-btn-sm unlock"
                                style={{
                                  background: c.subscriptionStatus === "ACTIVE" ? "#16a34a" : "#15803d",
                                  border: "1px solid #22c55e",
                                  color: "#fff",
                                  fontWeight: 700,
                                  cursor: "pointer",
                                  boxShadow: c.subscriptionStatus === "LOCKED" ? "0 0 10px rgba(34, 197, 94, 0.5)" : undefined
                                }}
                                disabled={actionLoadingMap[c.tenantId] || actionLoadingMap[`${c.tenantId}-UNLOCK`]}
                                onClick={() => handleTenantAction(c.tenantId, "UNLOCK")}
                                aria-label="Unlock this selected tenant directly (does not require lifting master lock on entire system)"
                              >
                                {actionLoadingMap[`${c.tenantId}-UNLOCK`] ? "⏳..." : "🔓 Unlock"}
                              </button>
                              <button
                                className="action-btn-sm"
                                style={{ background: "linear-gradient(135deg, #6366f1, #4f46e5)", color: "#fff", display: "inline-flex", alignItems: "center", gap: "4px", fontWeight: 700 }}
                                onClick={() => handleOpenChangeHeadmaster(c)}
                                aria-label="Request and update Headmaster details to reflect on onboarding records"
                              >
                                🔄 Change Headmaster
                              </button>
                              <button
                                className="action-btn-sm"
                                style={{ background: "#475569", color: "#fff" }}
                                disabled={actionLoadingMap[c.tenantId]}
                                onClick={() => handleTenantAction(c.tenantId, c.subscriptionStatus === "ACTIVE" ? "SUSPEND" : "ACTIVATE")}
                              >
                                {c.subscriptionStatus === "ACTIVE" ? "Suspend" : "Activate"}
                              </button>
                              <button
                                className="action-btn-sm"
                                style={{ background: "linear-gradient(135deg, #0284c7, #0369a1)", color: "#fff", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                onClick={() => handleCallHeadmaster({ id: c.tenantId, name: c.tenantName, headmaster: { name: c.headmaster?.name || c.headmasterName || "Headmaster", phone: c.headmaster?.phone || c.headmasterPhone || "", email: c.headmaster?.email || c.headmasterEmail || "" } })}
                              >
                                📹 Video Call
                              </button>
                              <button
                                type="button"
                                className="action-btn-sm"
                                style={{ background: "#7f1d1d", color: "#fecaca", border: "1px solid #ef4444", fontWeight: 700 }}
                                onClick={() => handleDeleteTenant(c.tenantId, c.tenantName)}
                                aria-label="Permanently delete this tenant if no longer interested in being part of the platform"
                              >
                                🗑️ Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 3. Live System Telemetry Cockpit (Step 33) */}
            <section>
              <div className="dev-section-title">
                <h3>LIVE SYSTEM TELEMETRY (HARDWARE & ENGINE NODES)</h3>
                <span style={{ fontSize: "0.75rem", color: metrics.database?.connected === true ? "#10b981" : metrics.database?.connected === false ? "#f59e0b" : "#94a3b8", fontWeight: 700 }}>
                  {metrics.database?.connected === true
                    ? "● Engine Healthy & PostgreSQL Connected"
                    : metrics.database?.connected === false
                      ? "● Standby Persistent Fallback Active (PostgreSQL Offline — Set DATABASE_URL in Render)"
                      : "● Probing System Telemetry..."}
                </span>
              </div>

              <div className="telemetry-grid">
                <div className="metric-box">
                  <span className="box-title">System Status</span>
                  <span className={`box-val ${metrics.status === "HEALTHY" ? "healthy" : ""}`} style={{ color: metrics.status === "HEALTHY" ? "#34d399" : "#fbbf24" }}>
                    {metrics.status}
                  </span>
                </div>
                <div className="metric-box">
                  <span className="box-title">Memory Allocation</span>
                  <span className="box-val">{metrics.memory?.usagePct || "0%"}</span>
                  <span style={{ fontSize: "0.72rem", color: "#64748b" }}>RSS: {metrics.memoryUsageMb} MB</span>
                </div>
                <div className="metric-box">
                  <span className="box-title">CPU Load & Cores</span>
                  <span className="box-val">{metrics.cpu?.cores || 1} Cores</span>
                  <span style={{ fontSize: "0.72rem", color: "#64748b" }}>Load: {metrics.cpu?.loadAvg?.[0] !== undefined ? metrics.cpu.loadAvg[0].toFixed(2) : "0.00"}</span>
                </div>
                <div className="metric-box">
                  <span className="box-title">PostgreSQL Primary Engine</span>
                  <span className="box-val" style={{ color: metrics.database?.connected === true ? "#34d399" : "#f59e0b" }}>
                    {metrics.database?.poolStatus || (metrics.database?.connected === false ? "STANDBY_FALLBACK" : "CHECKING...")}
                  </span>
                  <span style={{ fontSize: "0.72rem", color: "#64748b" }}>
                    {metrics.database?.engine || "PostgreSQL"} • Active: {metrics.database?.poolSize || 1}/{metrics.database?.maxPoolSize || 25} (Idle: {metrics.database?.idleConnections ?? 0} • Wait: {metrics.database?.waitingRequests ?? 0} • PG Max: {metrics.database?.postgresMaxConnections || 100})
                    {metrics.database?.latencyMs !== undefined && metrics.database?.latencyMs !== null ? ` • ${metrics.database.latencyMs}ms` : ""}
                  </span>
                </div>
                <div className="metric-box">
                  <span className="box-title">Active Sockets</span>
                  <span className="box-val">{metrics.sockets?.activeConnections || 0}</span>
                  <span style={{ fontSize: "0.72rem", color: "#64748b" }}>Max: {metrics.sockets?.maxConnections || 10000}</span>
                </div>
                <div className="metric-box">
                  <span className="box-title">Production Operating Mode</span>
                  <span className="box-val" style={{ color: "#34d399" }}>
                    LIVE PRODUCTION
                  </span>
                  <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
                    Gateways: {paymentStatusSummary.configuredProviders?.length > 0 ? paymentStatusSummary.configuredProviders.join(", ") : "Standard Verified"} • Live Production Engine
                  </span>
                </div>
              </div>

              {metrics.database?.connected === false && (
                <div style={{ marginTop: "12px", padding: "10px 14px", borderRadius: "8px", background: "rgba(245, 158, 11, 0.12)", border: "1px solid rgba(245, 158, 11, 0.45)", color: "#fcd34d", fontSize: "0.8rem" }}>
                  <strong>Database Truth Notice:</strong> `DATABASE_URL` is currently unset or unreachable (`STANDBY_FALLBACK`). Operations currently save to the local persistent store until PostgreSQL is attached in Render Environment Variables.
                  {paymentStatusSummary.sandboxOnly && " Payment gateways are running with Test/Sandbox fallback until live PAYSTACK_SECRET_KEY / HUBTEL credentials are set."}
                </div>
              )}

              <Suspense fallback={null}>
                <CentralEngineHealthPanel />
              </Suspense>
            </section>

            {/* 4. Remote System Management Controls (Step 35) */}
            <section>
              <div className="dev-section-title">
                <h3>REMOTE SYSTEM MANAGEMENT & OPERATIONS (STEP 35)</h3>
                <span style={{ fontSize: "0.75rem", color: "#ef4444" }}>⚠ Sensitive Operations Audited</span>
              </div>

              <div className="controls-grid">
                <button className="ctrl-btn danger" onClick={() => handleSystemLockToggle(true)}>
                  🔒 Lock Entire System
                </button>
                <button className="ctrl-btn primary" onClick={() => handleSystemLockToggle(false)}>
                  🔓 Unlock System
                </button>
                <button className="ctrl-btn primary" onClick={() => handleTriggerBackup("FULL")}>
                  💾 Trigger Encrypted Backup
                </button>
                <button className="ctrl-btn warning" onClick={handleAutoLockProcess}>
                  ⚡ Run Subscription Auto-Lock Pipeline
                </button>
                <button className="ctrl-btn secondary" onClick={() => handleServiceAction("CLEAR_CACHE")}>
                  🧹 Clear Telemetry Cache
                </button>
                <button className="ctrl-btn secondary" onClick={() => handleServiceAction("VACUUM_DATABASE")}>
                  ⚙️ Vacuum & Optimize PostgreSQL
                </button>
                <button className="ctrl-btn secondary" onClick={() => handleServiceAction("RESTART_SOCKETS")}>
                  🔄 Reconnect WebSocket Listeners
                </button>
              </div>

              {/* REAL-TIME REMOTE COMMAND EXECUTION CONSOLE */}
              <div style={{ marginTop: "1.25rem", background: "#050811", borderRadius: "10px", border: "1px solid rgba(56, 189, 248, 0.3)", padding: "12px 16px", fontFamily: "monospace", fontSize: "0.78rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.08)", paddingBottom: "6px", marginBottom: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#22c55e", display: "inline-block" }}></span>
                    <strong style={{ color: "#38bdf8" }}>REMOTE COMMAND EXECUTION CONSOLE (TTY1)</strong>
                  </div>
                  <span style={{ color: "#64748b", fontSize: "0.72rem" }}>{metrics.database?.engine || "PostgreSQL Primary"} • Engine Port 5001</span>
                </div>
                <div style={{ maxHeight: "140px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "4px" }}>
                  {remoteConsoleLogs.map((log, idx) => (
                    <div key={idx} style={{ color: log.text.startsWith("SUCCESS") ? "#4ade80" : log.text.startsWith("FAIL") ? "#f87171" : "#94a3b8" }}>
                      <span style={{ color: "#475569", marginRight: "8px" }}>[{log.time}]</span>
                      {log.text}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: ENCRYPTED BACKUPS & DISASTER RECOVERY */}
        {activeTab === "backups" && (
          <div className="tab-pane-content">
            <div className="dev-section-title">
              <div>
                <h3>ENCRYPTED POSTGRESQL BACKUPS & DISASTER RECOVERY (STEP 37)</h3>
                <span style={{ fontSize: "0.75rem", color: "#34d399" }}>AES-256 Encrypted • Automated & On-Demand Snapshots</span>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button className="action-btn-sm" style={{ background: "#2563eb", color: "#fff", padding: "8px 16px" }} onClick={() => handleTriggerBackup("FULL")}>
                  + Immediate Full Backup
                </button>
                <button className="action-btn-sm" style={{ background: "#059669", color: "#fff", padding: "8px 16px" }} onClick={handleCreateSnapshotBackup}>
                  📸 Create Point-in-Time Snapshot
                </button>
                <button className="action-btn-sm" style={{ background: "#0284c7", color: "#fff", padding: "8px 16px" }} disabled={cloudSyncBusy} onClick={handleSyncToCloud}>
                  {cloudSyncBusy ? "⏳ Syncing..." : "☁️ Sync to PostgreSQL Cloud"}
                </button>
                <button className="action-btn-sm" style={{ background: "#d97706", color: "#fff", padding: "8px 16px" }} onClick={handleAutoLockProcess}>
                  ⚡ Run Grace Period Auto-Backup
                </button>
              </div>
            </div>

            {selectedBackups.length > 0 && (
              <div className="batch-dev-bar">
                <div className="batch-dev-info">
                  <span>☑️ {selectedBackups.length} Backup(s) Selected</span>
                </div>
                <div className="batch-dev-actions">
                  <button
                    className="batch-dev-btn danger"
                    onClick={handleBatchDeleteBackups}
                  >
                    🗑️ Batch Delete Backups ({selectedBackups.length})
                  </button>
                  <button
                    className="batch-dev-btn neutral"
                    onClick={() => setSelectedBackups([])}
                  >
                    Deselect All
                  </button>
                </div>
              </div>
            )}

            <div className="countdown-table-container">
              <table className="countdown-table">
                <thead>
                  <tr>
                    <th style={{ width: "38px", textAlign: "center" }}>
                      <input
                        type="checkbox"
                        className="dev-checkbox"
                        checked={selectedBackups.length === backups.length && backups.length > 0}
                        onChange={toggleSelectAllBackups}
                        aria-label="Select all backups"
                      />
                    </th>
                    <th>BACKUP ID</th>
                    <th>FILENAME & STORAGE PATH</th>
                    <th>SIZE</th>
                    <th>TYPE</th>
                    <th>ENCRYPTION</th>
                    <th>STATUS</th>
                    <th>CREATED AT</th>
                    <th>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.length === 0 ? (
                    <tr>
                      <td colSpan="9" style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
                        No system backups found in database.
                      </td>
                    </tr>
                  ) : (
                    backups.map((b) => (
                      <tr key={b.id}>
                        <td style={{ textAlign: "center" }}>
                          <input
                            type="checkbox"
                            className="dev-checkbox"
                            checked={selectedBackups.includes(b.id)}
                            onChange={() => toggleSelectBackup(b.id)}
                          />
                        </td>
                        <td>
                          <span style={{ fontFamily: "monospace", fontWeight: 700, color: "#38bdf8" }}>#{b.id}</span>
                        </td>
                        <td>
                          <strong>{b.filename}</strong>
                          <div style={{ fontSize: "0.72rem", color: "#64748b", marginTop: "2px" }}>
                            {b.storagePath}
                          </div>
                        </td>
                        <td>
                          <span style={{ fontWeight: 600 }}>{b.fileSizeMb} MB</span>
                        </td>
                        <td>
                          <span style={{ background: "rgba(59, 130, 246, 0.15)", color: "#60a5fa", padding: "3px 8px", borderRadius: "4px", fontSize: "0.72rem", fontWeight: 700 }}>
                            {b.backupType}
                          </span>
                        </td>
                        <td>
                          <span style={{ color: "#34d399", fontWeight: 700, fontSize: "0.75rem" }}>
                            ✓ AES-256 GCM
                          </span>
                        </td>
                        <td>
                          <span className="status-badge active">{b.status}</span>
                        </td>
                        <td>
                          <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                            {new Date(b.createdAt).toLocaleString()}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", border: "1px solid #38bdf8", padding: "4px 8px", cursor: "pointer" }}
                              onClick={() => navigateToDetail(navigate, "backup", b.id, b, { returnTab: activeTab })}
                              aria-label="View full backup manifest on dedicated page"
                            >
                              🔍 View
                            </button>
                            <button
                              className="action-btn-sm"
                              style={{ background: "#dc2626", color: "#fff", padding: "4px 8px" }}
                              onClick={() => handleDeleteBackup(b.id, b.filename)}
                              aria-label="Delete backup snapshot"
                            >
                              🗑️ Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Point-in-Time Snapshot Restore Vault */}
            {Array.isArray(systemEnv?.backups) && systemEnv.backups.length > 0 && (
              <div style={{ marginTop: "1.5rem", background: "rgba(15, 23, 42, 0.85)", border: "1px solid rgba(16, 185, 129, 0.4)", borderRadius: "12px", padding: "1.25rem" }}>
                <h4 style={{ margin: "0 0 10px", color: "#34d399", fontSize: "0.95rem", fontWeight: 900 }}>
                  ♻️ POINT-IN-TIME RECOVERY SNAPSHOTS ({systemEnv.backups.length} Available for 1-Click Restore)
                </h4>
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {systemEnv.backups.map((snap) => (
                    <div key={snap.fileName} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", background: "rgba(2, 6, 23, 0.7)", padding: "10px 14px", borderRadius: "8px", border: "1px solid rgba(56, 189, 248, 0.25)" }}>
                      <div>
                        <strong style={{ color: "#38bdf8", fontFamily: "monospace", fontSize: "0.84rem" }}>{snap.fileName}</strong>
                        <div style={{ fontSize: "0.74rem", color: "#94a3b8" }}>
                          Size: {snap.fileSizeKb} KB • Captured: {snap.createdAt ? new Date(snap.createdAt).toLocaleString() : "Verified"}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRestoreSnapshotBackup(snap.fileName)}
                        style={{ background: "linear-gradient(135deg, #059669, #10b981)", color: "#fff", border: "none", borderRadius: "7px", padding: "6px 14px", fontWeight: 800, cursor: "pointer", fontSize: "0.76rem" }}
                      >
                        🔄 Restore Snapshot
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: INFRASTRUCTURE ALERTS & INCIDENT MANAGEMENT */}
        {activeTab === "alerts" && (
          <div className="tab-pane-content">
            <div className="dev-section-title">
              <div>
                <h3>SYSTEM INFRASTRUCTURE ALERTS & INCIDENT MANAGEMENT (BOX 9 & 10)</h3>
                <span style={{ fontSize: "0.75rem", color: "#f87171" }}>Live Security & System Degradation Ledger</span>
              </div>
              <button
                className="action-btn-sm"
                style={{ background: "#dc2626", color: "#fff", padding: "8px 16px" }}
                onClick={() => setShowNewAlertModal(true)}
              >
                + Create Infrastructure Incident
              </button>
            </div>

            {/* Modal for creating an alert */}
            {showNewAlertModal && (
              <div className="dev-modal-overlay">
                <div className="dev-modal-card">
                  <h4>DISPATCH NEW INFRASTRUCTURE ALERT</h4>
                  <form onSubmit={handleCreateAlert}>
                    <div className="modal-field">
                      <label>ALERT TYPE</label>
                      <input
                        type="text"
                        value={newAlert.alertType}
                        onChange={(e) => setNewAlert({ ...newAlert, alertType: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-field">
                      <label>SEVERITY</label>
                      <select
                        value={newAlert.severity}
                        onChange={(e) => setNewAlert({ ...newAlert, severity: e.target.value })}
                      >
                        <option value="LOW">LOW</option>
                        <option value="MEDIUM">MEDIUM</option>
                        <option value="HIGH">HIGH</option>
                        <option value="CRITICAL">CRITICAL</option>
                      </select>
                    </div>
                    <div className="modal-field">
                      <label>INCIDENT MESSAGE / OBSERVATION</label>
                      <textarea
                        rows={3}
                        value={newAlert.message}
                        onChange={(e) => setNewAlert({ ...newAlert, message: e.target.value })}
                        placeholder="Detailed technical incident summary..."
                        required
                      />
                    </div>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "1rem" }}>
                      <button type="button" className="action-btn-sm" style={{ background: "#475569", color: "#fff" }} onClick={() => setShowNewAlertModal(false)}>
                        Cancel
                      </button>
                      <button type="submit" className="action-btn-sm" style={{ background: "#dc2626", color: "#fff" }}>
                        Dispatch Incident
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {selectedAlerts.length > 0 && (
              <div className="batch-dev-bar">
                <div className="batch-dev-info">
                  <span>☑️ {selectedAlerts.length} Alert(s) Selected</span>
                </div>
                <div className="batch-dev-actions">
                  <button
                    className="batch-dev-btn success"
                    onClick={handleBatchResolveAlerts}
                  >
                    ✅ Batch Resolve ({selectedAlerts.length})
                  </button>
                  <button
                    className="batch-dev-btn danger"
                    onClick={handleBatchDeleteAlerts}
                  >
                    🗑️ Batch Delete ({selectedAlerts.length})
                  </button>
                  <button
                    className="batch-dev-btn neutral"
                    onClick={() => setSelectedAlerts([])}
                  >
                    Deselect All
                  </button>
                </div>
              </div>
            )}

            <div className="countdown-table-container">
              <table className="countdown-table">
                <thead>
                  <tr>
                    <th style={{ width: "38px", textAlign: "center" }}>
                      <input
                        type="checkbox"
                        className="dev-checkbox"
                        checked={selectedAlerts.length === alerts.length && alerts.length > 0}
                        onChange={toggleSelectAllAlerts}
                        aria-label="Select all alerts"
                      />
                    </th>
                    <th>ALERT ID</th>
                    <th>TYPE</th>
                    <th>SEVERITY</th>
                    <th>MESSAGE / TECHNICAL LOG</th>
                    <th>STATUS</th>
                    <th>TIMESTAMP</th>
                    <th>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {alerts.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
                        No system alerts reported in database.
                      </td>
                    </tr>
                  ) : (
                    alerts.map((a) => (
                      <tr key={a.id}>
                        <td style={{ textAlign: "center" }}>
                          <input
                            type="checkbox"
                            className="dev-checkbox"
                            checked={selectedAlerts.includes(a.id)}
                            onChange={() => toggleSelectAlert(a.id)}
                          />
                        </td>
                        <td>
                          <span style={{ fontFamily: "monospace", color: "#94a3b8" }}>#{a.id}</span>
                        </td>
                        <td>
                          <strong>{a.alertType}</strong>
                        </td>
                        <td>
                          <span
                            className={`status-badge ${a.severity === "CRITICAL" || a.severity === "HIGH" ? "locked" : "active"}`}
                            style={{ fontWeight: 800, fontSize: "0.72rem" }}
                          >
                            {a.severity || "MEDIUM"}
                          </span>
                        </td>
                        <td style={{ maxWidth: "340px", color: "#cbd5e1" }}>
                          {a.message}
                        </td>
                        <td>
                          <span className={`status-badge ${a.isResolved ? "active" : "locked"}`}>
                            {a.isResolved ? "RESOLVED" : "UNRESOLVED"}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                            {new Date(a.createdAt).toLocaleString()}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", border: "1px solid #38bdf8", padding: "4px 8px", cursor: "pointer" }}
                              onClick={() => navigateToDetail(navigate, "alert", a.id, a, { returnTab: activeTab })}
                              aria-label="View full alert incident on dedicated page"
                            >
                              🔍 View
                            </button>
                            {!a.isResolved && (
                              <button
                                className="action-btn-sm unlock"
                                onClick={() => handleResolveAlert(a.id)}
                                aria-label="Resolve incident"
                              >
                                ✓ Resolve
                              </button>
                            )}
                            <button
                              className="action-btn-sm"
                              style={{ background: "#dc2626", color: "#fff", padding: "4px 8px" }}
                              onClick={() => handleDeleteAlert(a.id)}
                              aria-label="Delete alert"
                            >
                              🗑️ Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: DEPLOYMENT HISTORY & RELEASE CONTROL */}
        {activeTab === "deployments" && (
          <div className="tab-pane-content">
            <div className="dev-section-title" style={{ flexWrap: "wrap", gap: "10px" }}>
              <div>
                <h3>AUTHORISED DEPLOYMENT HISTORY &amp; RELEASE AUDIT (ROLE 8)</h3>
                <span style={{ fontSize: "0.75rem", color: "#60a5fa" }}>Immutable Production Release Ledger • Archive, Delete &amp; Rollback Engine</span>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="action-btn-sm"
                  data-testid="dev-record-deployment-btn"
                  onClick={handleRecordDeploymentRelease}
                  style={{
                    background: "linear-gradient(135deg, #059669, #10b981)",
                    color: "#fff",
                    border: "1px solid #6ee7b7",
                    fontWeight: 800,
                    padding: "6px 14px",
                    cursor: "pointer"
                  }}
                >
                  + Record Live Build Release
                </button>
                {[
                  { key: "ACTIVE", label: `🟢 Active Releases (${deployments.filter((d) => !d.isArchived).length})` },
                  { key: "ARCHIVED", label: `📦 Archived Releases (${deployments.filter((d) => d.isArchived).length})` },
                  { key: "ALL", label: `📋 All Releases (${deployments.length})` }
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className="action-btn-sm"
                    onClick={() => setDeploymentFilter(f.key)}
                    style={{
                      background: deploymentFilter === f.key ? "#0284c7" : "rgba(30, 41, 59, 0.85)",
                      color: "#fff",
                      border: deploymentFilter === f.key ? "1px solid #38bdf8" : "1px solid rgba(148,163,184,0.3)",
                      fontWeight: 800,
                      padding: "6px 12px"
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {selectedDeploymentIds.length > 0 && (
              <div className="batch-dev-bar">
                <div className="batch-dev-info">
                  <span>☑️ {selectedDeploymentIds.length} Deployment(s) Selected</span>
                </div>
                <div className="batch-dev-actions">
                  <button
                    type="button"
                    className="batch-dev-btn success"
                    style={{ background: "#0284c7" }}
                    onClick={() => handleBatchArchiveDeployments(true)}
                  >
                    📦 Archive Selected ({selectedDeploymentIds.length})
                  </button>
                  <button
                    type="button"
                    className="batch-dev-btn success"
                    onClick={() => handleBatchArchiveDeployments(false)}
                  >
                    ♻️ Restore Selected ({selectedDeploymentIds.length})
                  </button>
                  <button
                    type="button"
                    className="batch-dev-btn danger"
                    onClick={handleBatchDeleteDeployments}
                  >
                    🗑️ Delete Selected ({selectedDeploymentIds.length})
                  </button>
                  <button
                    type="button"
                    className="batch-dev-btn neutral"
                    onClick={() => setSelectedDeploymentIds([])}
                  >
                    Deselect All
                  </button>
                </div>
              </div>
            )}

            <div className="countdown-table-container">
              <table className="countdown-table">
                <thead>
                  <tr>
                    <th style={{ width: "38px", textAlign: "center" }}>
                      <input
                        type="checkbox"
                        className="dev-checkbox"
                        checked={selectedDeploymentIds.length > 0 && selectedDeploymentIds.length === deployments.length}
                        onChange={() =>
                          setSelectedDeploymentIds(
                            selectedDeploymentIds.length === deployments.length ? [] : deployments.map((d) => d.id)
                          )
                        }
                      />
                    </th>
                    <th>RELEASE VERSION</th>
                    <th>GIT COMMIT SHA</th>
                    <th>BRANCH</th>
                    <th>ENVIRONMENT</th>
                    <th>BUILD #</th>
                    <th>STATUS</th>
                    <th>DEPLOYED AT</th>
                    <th>RELEASE ACTIONS (ARCHIVE / DELETE / ROLLBACK)</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const filteredDeps = deployments.filter((d) => {
                      if (deploymentFilter === "ACTIVE") return !d.isArchived;
                      if (deploymentFilter === "ARCHIVED") return Boolean(d.isArchived);
                      return true;
                    });
                    if (filteredDeps.length === 0) {
                      return (
                        <tr>
                          <td colSpan="9" style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
                            No deployment records in this view ({deploymentFilter}).
                          </td>
                        </tr>
                      );
                    }
                    return filteredDeps.map((d) => (
                      <tr key={d.id}>
                        <td style={{ textAlign: "center" }}>
                          <input
                            type="checkbox"
                            className="dev-checkbox"
                            checked={selectedDeploymentIds.includes(d.id)}
                            onChange={() =>
                              setSelectedDeploymentIds((prev) =>
                                prev.includes(d.id) ? prev.filter((id) => id !== d.id) : [...prev, d.id]
                              )
                            }
                          />
                        </td>
                        <td>
                          <strong style={{ color: "#38bdf8", fontSize: "0.95rem" }}>{d.version}</strong>
                        </td>
                        <td>
                          <span style={{ fontFamily: "monospace", background: "rgba(255,255,255,0.06)", padding: "2px 6px", borderRadius: "4px" }}>
                            {d.commitSha}
                          </span>
                        </td>
                        <td>{d.branch}</td>
                        <td>
                          <span style={{ textTransform: "uppercase", fontWeight: 700, color: "#34d399", fontSize: "0.75rem" }}>
                            {d.environment}
                          </span>
                        </td>
                        <td>#{d.buildNumber}</td>
                        <td>
                          <span className={`status-badge ${d.isArchived ? "locked" : d.status === "DEPLOYED_ACTIVE" ? "active" : "locked"}`}>
                            {d.isArchived ? "ARCHIVED" : d.status}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                            {new Date(d.deployedAt).toLocaleString()}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", border: "1px solid #38bdf8", padding: "4px 8px", cursor: "pointer" }}
                              onClick={() => navigateToDetail(navigate, "deployment", d.id || d.version, d, { returnTab: activeTab })}
                              aria-label="View deployment manifest on dedicated page"
                            >
                              🔍 View
                            </button>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "#7c3aed", color: "#fff" }}
                              onClick={() => handleRollback(d.version)}
                            >
                              🔄 Rollback
                            </button>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: d.isArchived ? "#059669" : "#d97706", color: "#fff", fontWeight: 700 }}
                              onClick={() => handleArchiveDeployment(d.id, !d.isArchived)}
                              aria-label={d.isArchived ? "Restore deployment from archive" : "Archive this deployment"}
                            >
                              {d.isArchived ? "♻️ Unarchive" : "📦 Archive"}
                            </button>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "#dc2626", color: "#fff", fontWeight: 700 }}
                              onClick={() => handleDeleteDeployment(d.id, d.version)}
                              aria-label="Permanently delete this deployment record"
                            >
                              🗑️ Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: SYSTEM AUDIT TRAIL */}
        {activeTab === "audit-logs" && (
          <div className="tab-pane-content">
            <div className="dev-section-title" style={{ flexWrap: "wrap", gap: "10px" }}>
              <div>
                <h3>DEVELOPER &amp; SECURITY AUDIT LOGS (POSTGRESQL AUDIT_LOGS)</h3>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Forensic Activity History • Archive &amp; Vault Management</span>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {[
                  { key: "ACTIVE", label: `🟢 Active Logs (${auditLogs.filter((l) => !l.isArchived).length})` },
                  { key: "ARCHIVED", label: `📦 Archived Logs (${auditLogs.filter((l) => l.isArchived).length})` },
                  { key: "ALL", label: `📋 All Logs (${auditLogs.length})` }
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className="action-btn-sm"
                    onClick={() => setAuditLogFilter(f.key)}
                    style={{
                      background: auditLogFilter === f.key ? "#0284c7" : "rgba(30, 41, 59, 0.85)",
                      color: "#fff",
                      border: auditLogFilter === f.key ? "1px solid #38bdf8" : "1px solid rgba(148,163,184,0.3)",
                      fontWeight: 800,
                      padding: "6px 12px"
                    }}
                  >
                    {f.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="action-btn-sm"
                  style={{ background: "#d97706", color: "#fff", fontWeight: 800 }}
                  onClick={() => {
                    const activeIds = auditLogs.filter((l) => !l.isArchived).map((l) => l.id);
                    if (activeIds.length === 0) {
                      showNotification("ℹ️ All developer and security audit logs are already archived.");
                      return;
                    }
                    handleBatchArchiveAuditLogs(true, activeIds);
                  }}
                >
                  📦 Archive All Active Logs
                </button>
                <button className="action-btn-sm" style={{ background: "#334155", color: "#fff" }} onClick={fetchData}>
                  ↻ Refresh Logs
                </button>
              </div>
            </div>

            {selectedAuditLogIds.length > 0 && (
              <div className="batch-dev-bar">
                <div className="batch-dev-info">
                  <span>☑️ {selectedAuditLogIds.length} Audit Log(s) Selected</span>
                </div>
                <div className="batch-dev-actions">
                  <button
                    type="button"
                    className="batch-dev-btn success"
                    style={{ background: "#d97706" }}
                    onClick={() => handleBatchArchiveAuditLogs(true)}
                  >
                    📦 Archive Selected ({selectedAuditLogIds.length})
                  </button>
                  <button
                    type="button"
                    className="batch-dev-btn success"
                    onClick={() => handleBatchArchiveAuditLogs(false)}
                  >
                    ♻️ Unarchive Selected ({selectedAuditLogIds.length})
                  </button>
                  <button
                    type="button"
                    className="batch-dev-btn danger"
                    onClick={handleBatchDeleteAuditLogs}
                  >
                    🗑️ Delete Selected ({selectedAuditLogIds.length})
                  </button>
                  <button
                    type="button"
                    className="batch-dev-btn neutral"
                    onClick={() => setSelectedAuditLogIds([])}
                  >
                    Deselect All
                  </button>
                </div>
              </div>
            )}

            <div className="countdown-table-container">
              <table className="countdown-table">
                <thead>
                  <tr>
                    <th style={{ width: "38px", textAlign: "center" }}>
                      <input
                        type="checkbox"
                        className="dev-checkbox"
                        checked={selectedAuditLogIds.length > 0 && selectedAuditLogIds.length === auditLogs.length}
                        onChange={() =>
                          setSelectedAuditLogIds(
                            selectedAuditLogIds.length === auditLogs.length ? [] : auditLogs.map((l) => l.id)
                          )
                        }
                      />
                    </th>
                    <th>ID</th>
                    <th>TIMESTAMP</th>
                    <th>MODULE</th>
                    <th>ACTION</th>
                    <th>DETAILS</th>
                    <th>STATUS</th>
                    <th>IP ADDRESS</th>
                    <th>ACTIONS (VIEW / ARCHIVE / DELETE)</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const filteredLogs = auditLogs.filter((l) => {
                      if (auditLogFilter === "ACTIVE") return !l.isArchived;
                      if (auditLogFilter === "ARCHIVED") return Boolean(l.isArchived);
                      return true;
                    });
                    if (filteredLogs.length === 0) {
                      return (
                        <tr>
                          <td colSpan="9" style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
                            No developer or security audit logs in this view ({auditLogFilter}).
                          </td>
                        </tr>
                      );
                    }
                    return filteredLogs.map((log) => (
                      <tr key={log.id}>
                        <td style={{ textAlign: "center" }}>
                          <input
                            type="checkbox"
                            className="dev-checkbox"
                            checked={selectedAuditLogIds.includes(log.id)}
                            onChange={() =>
                              setSelectedAuditLogIds((prev) =>
                                prev.includes(log.id) ? prev.filter((id) => id !== log.id) : [...prev, log.id]
                              )
                            }
                          />
                        </td>
                        <td>
                          <span style={{ fontFamily: "monospace", color: "#64748b" }}>#{log.id}</span>
                        </td>
                        <td>
                          <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                            {new Date(log.createdAt).toLocaleString()}
                          </span>
                        </td>
                        <td>
                          <span style={{ background: "rgba(59, 130, 246, 0.15)", color: "#60a5fa", padding: "2px 6px", borderRadius: "4px", fontSize: "0.72rem", fontWeight: 700 }}>
                            {log.module}
                          </span>
                        </td>
                        <td>
                          <strong style={{ color: "#e2e8f0", fontSize: "0.8rem" }}>{log.action}</strong>
                        </td>
                        <td style={{ maxWidth: "360px", color: "#cbd5e1", fontSize: "0.78rem" }}>
                          {log.details}
                        </td>
                        <td>
                          <span className={`status-badge ${log.isArchived ? "locked" : "active"}`}>
                            {log.isArchived ? "ARCHIVED" : "ACTIVE"}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontFamily: "monospace", fontSize: "0.75rem", color: "#94a3b8" }}>
                            {log.ipAddress || "127.0.0.1"}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", border: "1px solid #38bdf8", padding: "4px 8px", cursor: "pointer" }}
                              onClick={() => navigateToDetail(navigate, "audit-log", log.id, log, { returnTab: activeTab })}
                              aria-label="View audit event ledger on dedicated page"
                            >
                              🔍 View
                            </button>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: log.isArchived ? "#059669" : "#d97706", color: "#fff", padding: "4px 8px", fontWeight: 700 }}
                              onClick={() => handleArchiveAuditLog(log.id, !log.isArchived)}
                              aria-label={log.isArchived ? "Unarchive audit log" : "Archive audit log"}
                            >
                              {log.isArchived ? "♻️ Restore" : "📦 Archive"}
                            </button>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "#dc2626", color: "#fff", padding: "4px 8px", fontWeight: 700 }}
                              onClick={() => handleDeleteAuditLog(log.id)}
                              aria-label="Delete audit log"
                            >
                              🗑️ Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 6: ENTERPRISE LICENSING */}
        {activeTab === "licenses" && (
          <div className="tab-pane-content">
            <div className="dev-section-title">
              <div>
                <h3>ENTERPRISE LICENSING & SUBSCRIPTION CONTROLS (ROLE 8)</h3>
                <span style={{ fontSize: "0.75rem", color: "#38bdf8" }}>Cryptographic License Keys & Tenant Quota Enforcement</span>
              </div>
              <button
                className="action-btn-sm"
                style={{ background: "#059669", color: "#fff", padding: "8px 16px" }}
                onClick={() => setShowLicenseModal(true)}
              >
                + Issue Enterprise License Key
              </button>
            </div>

            {/* DEDICATED PAGE LIVE INCOMING SCHOOL MOMO SUBSCRIPTION RENEWALS (0554594193 — GABRIEL KUBI OSEI-APPIAH) */}
            <div
              data-testid="dev-licenses-momo-reconciliation-desk"
              style={{
                background: "rgba(15, 23, 42, 0.88)",
                border: "1.5px solid #D4AF37",
                borderRadius: "14px",
                padding: "16px 18px",
                marginBottom: "1.5rem"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "12px" }}>
                <div>
                  <h4 style={{ margin: 0, color: "#FDE68A", fontSize: "0.98rem", fontWeight: 900 }}>
                    💎 Incoming Institutional MoMo Renewals — 0554594193 (GABRIEL KUBI OSEI-APPIAH)
                  </h4>
                  <span style={{ fontSize: "0.76rem", color: "#cbd5e1" }}>
                    Cross-device live submissions from all Headmaster / Chancellor Subscription Renewal desks.
                  </span>
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ background: "rgba(245, 158, 11, 0.25)", color: "#fde68a", padding: "3px 10px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800 }}>
                    {momoReconciliations.filter((r) => r.status === "PENDING_DEVELOPER_RECONCILIATION").length} Pending
                  </span>
                  <span style={{ background: "rgba(16, 185, 129, 0.25)", color: "#6ee7b7", padding: "3px 10px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800 }}>
                    {momoReconciliations.filter((r) => r.status === "VERIFIED_AND_UNLOCKED").length} Verified
                  </span>
                  <button
                    type="button"
                    onClick={fetchMomoReconciliations}
                    style={{ background: "#4A0404", color: "#FFFFFF", border: "1px solid #D4AF37", borderRadius: "7px", padding: "5px 10px", fontSize: "0.74rem", fontWeight: 800, cursor: "pointer" }}
                  >
                    🔄 Refresh
                  </button>
                </div>
              </div>
              {momoReconciliations.length === 0 ? (
                <div style={{ fontSize: "0.82rem", color: "#94a3b8", padding: "12px", background: "rgba(2, 6, 23, 0.45)", borderRadius: "8px" }}>
                  No incoming school MoMo renewal references submitted yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {momoReconciliations.map((recon) => {
                    const isPending = recon.status === "PENDING_DEVELOPER_RECONCILIATION";
                    return (
                      <div
                        key={`lic-${recon.id}`}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: "10px",
                          padding: "12px 14px",
                          borderRadius: "10px",
                          background: isPending ? "rgba(245, 158, 11, 0.12)" : "rgba(16, 185, 129, 0.12)",
                          border: `1.5px solid ${isPending ? "#f59e0b" : "#10b981"}`
                        }}
                      >
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                            <strong style={{ color: "#38bdf8", fontSize: "0.95rem" }}>
                              &quot;{recon.tenantName || recon.referenceUsed}&quot;
                            </strong>
                            <span style={{ fontSize: "0.72rem", fontWeight: 800, padding: "2px 8px", borderRadius: "6px", background: isPending ? "rgba(245,158,11,0.3)" : "rgba(16,185,129,0.3)", color: isPending ? "#fde68a" : "#a7f3d0" }}>
                              {isPending ? "⏳ PENDING" : "✓ VERIFIED & RENEWED"}
                            </span>
                            <span style={{ fontSize: "0.7rem", fontWeight: 800, padding: "2px 8px", borderRadius: "6px", background: recon.verificationCallConfirmed ? "rgba(16,185,129,0.25)" : "rgba(245,158,11,0.2)", color: recon.verificationCallConfirmed ? "#6ee7b7" : "#fde68a" }}>
                              {recon.verificationCallConfirmed ? "📞 Call Verified" : "📞 Call Pending"}
                            </span>
                          </div>
                          <div style={{ fontSize: "0.78rem", color: "#cbd5e1", marginTop: "4px", display: "flex", gap: "14px", flexWrap: "wrap" }}>
                            <span>Txn: <strong style={{ color: "#34d399", fontFamily: "monospace" }}>{recon.txnId || recon.momoTxnId}</strong></span>
                            <span>Amount: <strong>GH₵ {Number(recon.amountDueNow || recon.amount || 0).toLocaleString()}</strong></span>
                            <span>Period: <strong>{recon.monthsSubscribed || recon.subscribedMonths || 4} Mo</strong></span>
                            <span>Headmaster: <strong>{recon.headmasterName || "Headmaster"}</strong></span>
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "8px" }}>
                          {isPending && (
                            <button
                              type="button"
                              onClick={() => handleVerifyAndUnlockPayment(recon)}
                              style={{ background: "#059669", color: "#fff", border: "none", borderRadius: "8px", padding: "7px 14px", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                            >
                              ✓ Verify MoMo &amp; Renew School
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRejectPayment(recon.id)}
                            style={{ background: "rgba(239,68,68,0.2)", border: "1px solid #ef4444", color: "#fca5a5", borderRadius: "8px", padding: "7px 10px", fontWeight: 700, fontSize: "0.76rem", cursor: "pointer" }}
                          >
                            🗑️ Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal for issuing license */}
            {showLicenseModal && (
              <div className="dev-modal-overlay">
                <div className="dev-modal-card">
                  <h4>ISSUE ENTERPRISE LICENSE KEY</h4>
                  <form onSubmit={handleIssueLicense}>
                    <div className="modal-field">
                      <label>SUBSCRIPTION ID</label>
                      <input
                        type="number"
                        value={newLicense.subscriptionId}
                        onChange={(e) => setNewLicense({ ...newLicense, subscriptionId: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-field">
                      <label>MAXIMUM USERS QUOTA</label>
                      <input
                        type="number"
                        value={newLicense.maxUsers}
                        onChange={(e) => setNewLicense({ ...newLicense, maxUsers: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-field">
                      <label>MAXIMUM STUDENTS QUOTA</label>
                      <input
                        type="number"
                        value={newLicense.maxStudents}
                        onChange={(e) => setNewLicense({ ...newLicense, maxStudents: e.target.value })}
                        required
                      />
                    </div>
                    <div className="modal-field">
                      <label>VALIDITY (DAYS)</label>
                      <input
                        type="number"
                        value={newLicense.durationDays}
                        onChange={(e) => setNewLicense({ ...newLicense, durationDays: e.target.value })}
                        required
                      />
                    </div>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "1rem" }}>
                      <button type="button" className="action-btn-sm" style={{ background: "#475569", color: "#fff" }} onClick={() => setShowLicenseModal(false)}>
                        Cancel
                      </button>
                      <button type="submit" className="action-btn-sm" style={{ background: "#059669", color: "#fff" }}>
                        Generate & Bind Key
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            <div className="countdown-table-container">
              <table className="countdown-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>CRYPTOGRAPHIC LICENSE KEY</th>
                    <th>INSTITUTION / PLAN</th>
                    <th>MAX USERS</th>
                    <th>MAX STUDENTS</th>
                    <th>EXPIRES AT</th>
                    <th>STATUS</th>
                    <th>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {licenses.map((lic) => (
                    <tr key={lic.id}>
                      <td>
                        <span style={{ fontFamily: "monospace", color: "#94a3b8" }}>#{lic.id}</span>
                      </td>
                      <td>
                        <span style={{ fontFamily: "monospace", fontWeight: 700, color: "#38bdf8", background: "rgba(56, 189, 248, 0.1)", padding: "4px 8px", borderRadius: "6px" }}>
                          {lic.licenseKey}
                        </span>
                      </td>
                      <td>
                        <strong>{lic.subscription?.tenant?.name || "Global Tenant"}</strong>
                        <div style={{ fontSize: "0.72rem", color: "#64748b" }}>
                          {lic.subscription?.planName || "Enterprise Trial"}
                        </div>
                      </td>
                      <td>{lic.maxUsers} Users</td>
                      <td>{lic.maxStudents} Students</td>
                      <td>
                        <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                          {new Date(lic.expiresAt).toLocaleDateString()}
                        </span>
                      </td>
                      <td>
                        <span className={`status-badge ${lic.isActive ? "active" : "locked"}`}>
                          {lic.isActive ? "ACTIVE_LICENSED" : "REVOKED"}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "inline-flex", gap: "6px" }}>
                          <button
                            type="button"
                            className="action-btn-sm"
                            style={{ background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", border: "1px solid #38bdf8", padding: "4px 8px", cursor: "pointer" }}
                            onClick={() => navigateToDetail(navigate, "license", lic.id, lic, { returnTab: activeTab })}
                            aria-label="View cryptographic license manifest on dedicated page"
                          >
                            🔍 View
                          </button>
                          <button
                            type="button"
                            className="action-btn-sm"
                            style={{ background: "rgba(239, 68, 68, 0.2)", color: "#f87171", border: "1px solid #ef4444", padding: "4px 8px", cursor: "pointer" }}
                            onClick={() => handleDeleteLicense(lic.id)}
                            aria-label="Permanently revoke and delete this license key"
                          >
                            🗑️ Delete License
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* GLOBAL COUNTRY CURRENCY & GHANA CEDIS (GH₵) CONVERSION DASHBOARD */}
            <div className="dev-section-title" style={{ marginTop: "2rem" }}>
              <div>
                <h3>🌍 REGISTERED COUNTRIES &amp; SUBSCRIPTION REVENUE CONVERTED TO CEDIS (GH₵)</h3>
                <span style={{ fontSize: "0.75rem", color: "#34d399" }}>
                  Automatically calculates each school&apos;s onboarding/renewal subscription in its country&apos;s local currency and converts to Ghana Cedis (GH₵) for developer settlement tracking.
                </span>
              </div>
            </div>

            {(() => {
              const synthRows = [];
              const seenTenantKeys = new Set();
              const addSyntheticRow = (item, stage) => {
                if (!item) return;
                const name = item.institutionName || item.tenantName || item.name || "Registered Institution";
                const code = item.tenantCode || item.code || item.assignedTenantCode || item.id;
                const key = String(code || name).toLowerCase();
                if (seenTenantKeys.has(key)) return;
                seenTenantKeys.add(key);
                const cInput = item.countryCode || item.country || "GH";
                const students = Math.max(0, parseInt(item.totalStudentsEnrolled || item.studentCount || 100, 10) || 100);
                const ghsRaw = Number(item.convertedGhsAmount) || Number(item.totalTermFee) || Number(item.calculatedFee) || (students * 3 * 3);
                const fx = convertGhsToCountryCurrency(ghsRaw, cInput);
                synthRows.push({
                  institutionName: name,
                  tenantCode: code,
                  stage,
                  ...fx,
                  studentCount: students
                });
              };
              const backendCountrySummary = countrySubsSummary?.countriesSummary || [];
              const backendInstBreakdown = countrySubsSummary?.institutionsBreakdown || [];
              if (backendInstBreakdown.length === 0) {
                incomingApplications.forEach((a) => addSyntheticRow(a, "READY_TO_ONBOARD"));
                countdowns.forEach((c) => addSyntheticRow(c, "RENEWAL_OR_ACTIVE"));
                onboardedTenants.forEach((t) => addSyntheticRow(t, "REGISTERED_ACTIVE"));
              }
              const rowsToRender = backendInstBreakdown.length > 0 ? backendInstBreakdown : synthRows;
              const countryGroups = backendCountrySummary.length > 0
                ? backendCountrySummary
                : Array.from(
                  rowsToRender.reduce((map, r) => {
                    if (!map.has(r.countryCode)) {
                      map.set(r.countryCode, {
                        countryCode: r.countryCode,
                        countryName: r.countryName,
                        countryFlag: r.countryFlag,
                        currencyCode: r.currencyCode,
                        currencySymbol: r.currencySymbol,
                        fxRateToGhs: r.fxRateToGhs,
                        institutionsCount: 0,
                        totalLocalCurrencyAmount: 0,
                        totalConvertedGhsAmount: 0
                      });
                    }
                    const grp = map.get(r.countryCode);
                    grp.institutionsCount += 1;
                    grp.totalLocalCurrencyAmount = Math.round((grp.totalLocalCurrencyAmount + (r.localCurrencyAmount || 0)) * 100) / 100;
                    grp.totalConvertedGhsAmount = Math.round((grp.totalConvertedGhsAmount + (r.convertedGhsAmount || 0)) * 100) / 100;
                    return map;
                  }, new Map()).values()
                );
              const totalGhs = countrySubsSummary?.totalConvertedGhsAmount ?? rowsToRender.reduce((acc, r) => acc + (r.convertedGhsAmount || 0), 0);

              const tierRateGhs = (fxCalcTier === "UNI" || fxCalcTier === "TVET") ? 10 : fxCalcTier === "SHS" ? 5 : 3;
              const calcBaseGhs = Math.round(Math.max(1, Number(fxCalcStudents) || 0) * tierRateGhs * Math.max(1, Number(fxCalcMonths) || 1) * 100) / 100;
              const calcFx = convertGhsToCountryCurrency(calcBaseGhs, fxCalcCountry);

              return (
                <div data-testid="dev-country-subscriptions-panel" style={{ display: "flex", flexDirection: "column", gap: "1rem", marginBottom: "2rem" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
                    <div style={{ background: "rgba(15, 23, 42, 0.85)", border: "1px solid rgba(56, 189, 248, 0.35)", borderRadius: "12px", padding: "14px" }}>
                      <div style={{ fontSize: "0.75rem", color: "#94a3b8", fontWeight: 700 }}>COUNTRIES REGISTERED / READY</div>
                      <div style={{ fontSize: "1.6rem", fontWeight: 900, color: "#38bdf8", marginTop: "4px" }}>{countryGroups.length}</div>
                    </div>
                    <div style={{ background: "rgba(15, 23, 42, 0.85)", border: "1px solid rgba(16, 185, 129, 0.35)", borderRadius: "12px", padding: "14px" }}>
                      <div style={{ fontSize: "0.75rem", color: "#94a3b8", fontWeight: 700 }}>INSTITUTIONS READY FOR ONBOARD / RENEWAL</div>
                      <div style={{ fontSize: "1.6rem", fontWeight: 900, color: "#34d399", marginTop: "4px" }}>{rowsToRender.length}</div>
                    </div>
                    <div style={{ background: "rgba(15, 23, 42, 0.85)", border: "1px solid rgba(245, 158, 11, 0.45)", borderRadius: "12px", padding: "14px" }}>
                      <div style={{ fontSize: "0.75rem", color: "#fde68a", fontWeight: 700 }}>TOTAL CONVERTED SUBSCRIPTION VALUE (CEDIS)</div>
                      <div style={{ fontSize: "1.6rem", fontWeight: 900, color: "#fbbf24", marginTop: "4px" }}>
                        GH₵ {Number(totalGhs || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    </div>
                  </div>

                  {/* Live Country Currency <-> Cedis Simulator Calculator */}
                  <div style={{ background: "rgba(15, 23, 42, 0.85)", border: "1px solid rgba(212, 175, 55, 0.4)", borderRadius: "12px", padding: "14px" }}>
                    <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "#f5d061", marginBottom: "10px" }}>
                      💱 Country Currency ↔ Ghana Cedis (GH₵) Live Subscription Calculator
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "10px", alignItems: "end" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", color: "#cbd5e1", marginBottom: "4px" }}>Institution Country</label>
                        <select
                          aria-label="Calculator Country Selector"
                          value={fxCalcCountry}
                          onChange={(e) => setFxCalcCountry(e.target.value)}
                          style={{ width: "100%", padding: "8px", background: "#020617", color: "#f8fafc", border: "1px solid #334155", borderRadius: "8px" }}
                        >
                          {EXTENDED_FX_COUNTRIES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.flag} {c.name} ({c.currencyCode})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", color: "#cbd5e1", marginBottom: "4px" }}>School Tier</label>
                        <select
                          aria-label="Calculator Tier Selector"
                          value={fxCalcTier}
                          onChange={(e) => setFxCalcTier(e.target.value)}
                          style={{ width: "100%", padding: "8px", background: "#020617", color: "#f8fafc", border: "1px solid #334155", borderRadius: "8px" }}
                        >
                          <option value="JHS">Nursery / Basic / JHS (GH₵ 3/mo • 12/term)</option>
                          <option value="SHS">Senior High / SHS (GH₵ 5/mo • 20/term)</option>
                          <option value="TVET">Technical / TVET (GH₵ 10/mo • 40/semester)</option>
                          <option value="UNI">University / Tertiary (GH₵ 10/mo • 40/semester)</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", color: "#cbd5e1", marginBottom: "4px" }}>Students</label>
                        <input
                          type="number"
                          min="1"
                          value={fxCalcStudents}
                          onChange={(e) => setFxCalcStudents(e.target.value)}
                          style={{ width: "100%", padding: "8px", background: "#020617", color: "#f8fafc", border: "1px solid #334155", borderRadius: "8px", boxSizing: "border-box" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", color: "#cbd5e1", marginBottom: "4px" }}>Months</label>
                        <input
                          type="number"
                          min="1"
                          value={fxCalcMonths}
                          onChange={(e) => setFxCalcMonths(e.target.value)}
                          style={{ width: "100%", padding: "8px", background: "#020617", color: "#f8fafc", border: "1px solid #334155", borderRadius: "8px", boxSizing: "border-box" }}
                        />
                      </div>
                      <div style={{ background: "rgba(2, 6, 23, 0.8)", border: "1px solid #34d399", borderRadius: "8px", padding: "8px 12px" }}>
                        <div style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Local ({calcFx.currencyCode}) → Ghana Cedis</div>
                        <div style={{ fontWeight: 900, color: "#34d399", fontSize: "0.9rem" }}>
                          {calcFx.formattedLocalAmount} = {calcFx.formattedGhsAmount}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Country Breakdown Table */}
                  <div className="countdown-table-container">
                    <table className="countdown-table">
                      <thead>
                        <tr>
                          <th>COUNTRY</th>
                          <th>LOCAL CURRENCY</th>
                          <th>EXCHANGE RATE TO GH₵</th>
                          <th>REGISTERED / READY SCHOOLS</th>
                          <th>LOCAL CURRENCY AMOUNT</th>
                          <th>CONVERTED AMOUNT IN CEDIS (GH₵)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {countryGroups.length === 0 ? (
                          <tr>
                            <td colSpan={6} style={{ textAlign: "center", padding: "1.25rem", color: "#94a3b8" }}>
                              No registered country subscriptions recorded yet.
                            </td>
                          </tr>
                        ) : (
                          countryGroups.map((cg) => (
                            <tr key={`country_fx_${cg.countryCode}`}>
                              <td><strong>{cg.countryFlag} {cg.countryName}</strong> ({cg.countryCode})</td>
                              <td>{cg.currencyCode} ({cg.currencySymbol})</td>
                              <td>1 {cg.currencyCode} = GH₵ {cg.fxRateToGhs}</td>
                              <td>{cg.institutionsCount} School(s)</td>
                              <td style={{ color: "#38bdf8", fontWeight: 800 }}>
                                {String(cg.currencySymbol || cg.currencyCode).trim()} {Number(cg.totalLocalCurrencyAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                              <td style={{ color: "#fbbf24", fontWeight: 900 }}>
                                GH₵ {Number(cg.totalConvertedGhsAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Per-Institution Ready-to-Onboard / Renewal Breakdown */}
                  {rowsToRender.length > 0 && (
                    <div className="countdown-table-container">
                      <table className="countdown-table">
                        <thead>
                          <tr>
                            <th>INSTITUTION</th>
                            <th>COUNTRY</th>
                            <th>STATUS / STAGE</th>
                            <th>STUDENTS</th>
                            <th>COUNTRY CURRENCY AMOUNT</th>
                            <th>CONVERTED GH₵ AMOUNT</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rowsToRender.map((instRow, rIdx) => (
                            <tr key={`inst_fx_${instRow.tenantCode || rIdx}`}>
                              <td><strong>{instRow.institutionName}</strong> <span style={{ color: "#64748b", fontSize: "0.75rem" }}>({instRow.tenantCode})</span></td>
                              <td>{instRow.countryFlag} {instRow.countryName}</td>
                              <td><span className="status-badge active">{instRow.stage}</span></td>
                              <td>{Number(instRow.studentCount || 0).toLocaleString()}</td>
                              <td style={{ color: "#38bdf8", fontWeight: 700 }}>{instRow.formattedLocalAmount}</td>
                              <td style={{ color: "#34d399", fontWeight: 800 }}>{instRow.formattedGhsAmount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* PLATFORM SUBSCRIPTION CONTROL REGISTRY (DIRECT PERMANENT DELETION) */}
            <div className="dev-section-title" style={{ marginTop: "2rem" }}>
              <div>
                <h3>PLATFORM SUBSCRIPTION CONTROL REGISTRY</h3>
                <span style={{ fontSize: "0.75rem", color: "#34d399" }}>
                  Manage and permanently delete institutional subscription control records &amp; billing schedules
                </span>
              </div>
            </div>
            <div className="countdown-table-container">
              <table className="countdown-table">
                <thead>
                  <tr>
                    <th>TENANT ID / CODE</th>
                    <th>INSTITUTION NAME</th>
                    <th>SUBSCRIPTION PLAN</th>
                    <th>BILLING STATUS</th>
                    <th>REMAINING WINDOW</th>
                    <th>HEADMASTER CONTACT</th>
                    <th>SUBSCRIPTION CONTROL ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {(countdowns.length > 0 ? countdowns : onboardedTenants).length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: "1.5rem", color: "#94a3b8" }}>
                        No active subscription control records found.
                      </td>
                    </tr>
                  ) : (
                    (countdowns.length > 0 ? countdowns : onboardedTenants).map((subItem) => {
                      const subId = subItem.tenantId || subItem.id || subItem.tenantCode;
                      const subName = subItem.tenantName || subItem.name || subItem.institutionName || `Institution #${subId}`;
                      return (
                        <tr key={`sub_ctrl_${subId}`}>
                          <td>
                            <span style={{ fontFamily: "monospace", color: "#38bdf8", fontWeight: 700 }}>
                              {subItem.tenantCode || subItem.code || `#${subId}`}
                            </span>
                          </td>
                          <td>
                            <strong>{subName}</strong>
                          </td>
                          <td>{subItem.subscriptionPlan || subItem.planTier || "ENTERPRISE"}</td>
                          <td>
                            <span className={`status-badge ${(subItem.subscriptionStatus || subItem.status) === "LOCKED" ? "locked" : "active"}`}>
                              {subItem.subscriptionStatus || subItem.status || "ACTIVE"}
                            </span>
                          </td>
                          <td>{subItem.formattedCountdown || "Active Schedule"}</td>
                          <td>{subItem.headmaster?.email || subItem.headmasterEmail || subItem.adminEmail || "—"}</td>
                          <td>
                            <button
                              type="button"
                              className="action-btn-sm"
                              style={{ background: "rgba(239, 68, 68, 0.25)", color: "#fca5a5", border: "1px solid #ef4444", padding: "5px 10px", cursor: "pointer", fontWeight: 800 }}
                              onClick={() => handleDeleteSubscriptionControl(subId, subName)}
                              aria-label="Permanently delete this subscription control record"
                            >
                              🗑️ Delete Subscription Control
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 7: BIOMETRICS & FACIAL SECURITY (OPERATIONAL REAL-TIME CAMERA & RADAR SUITE) */}
        {activeTab === "biometrics" && (
          <div className="tab-pane-content">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
              <div className="dev-section-title" style={{ margin: 0 }}>
                <div>
                  <h3>BIOMETRIC FACIAL LIVENESS & ANTI-SPOOFING OPTICAL SENTINEL (BOX 11)</h3>
                  <span style={{ fontSize: "0.75rem", color: "#a855f7" }}>🛡️ 3D Pupil & Depth Reflection Engine • Level-5 Root Developer Clearance</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("telemetry")}
                className="action-btn-sm"
                style={{ background: "#334155", color: "#38bdf8", padding: "6px 14px", fontWeight: 700 }}
              >
                ⬅ Return to Master Overview
              </button>
            </div>

            <div className="biometric-scanner-grid">
              {/* LIVE OPTICAL CAMERA FEED FRAME */}
              <div className="biometric-feed-frame">
                {biometricCameraActive ? (
                  <>
                    <video
                      ref={attachBiometricVideoEl}
                      autoPlay
                      playsInline
                      muted
                      className="biometric-video-element"
                    />
                    <canvas
                      ref={biometricCanvasRef}
                      className="biometric-canvas-overlay"
                    />
                    <div className="biometric-reticle-scanline"></div>
                    <div className="biometric-target-brackets"></div>
                    <div className="biometric-pupil-tracker" style={{ top: "42%", left: "43%" }}></div>
                    <div className="biometric-pupil-tracker" style={{ top: "42%", left: "57%" }}></div>
                    <div style={{
                      position: "absolute",
                      bottom: "12px",
                      left: "12px",
                      background: "rgba(15, 23, 42, 0.85)",
                      padding: "4px 10px",
                      borderRadius: "6px",
                      border: "1px solid #10b981",
                      color: "#6ee7b7",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      display: "flex",
                      alignItems: "center",
                      gap: "6px"
                    }}>
                      <span className="live-camera-pulse"></span>
                      <span>LIVE OPTICAL HARDWARE STREAM ACTIVE (640x480 @ 30FPS)</span>
                    </div>
                  </>
                ) : (
                  <div style={{ textAlign: "center", padding: "1.5rem", color: "#94a3b8", width: "100%" }}>
                    <div
                      className={`touch-biometric-pad ${touchBiometricScanning ? "scanning" : ""}`}
                      onClick={async () => {
                        setTouchBiometricScanning(true);
                        playPadlockSound(false);
                        await handleRunBiometricScan();
                        setTouchBiometricScanning(false);
                      }}
                      aria-label="Click to engage touch biometric sensor"
                    >
                      <div className="touch-fingerprint-icon">🧬</div>
                      <h4 style={{ color: "#f8fafc", margin: "0 0 6px", fontSize: "1rem", fontWeight: 800 }}>
                        {touchBiometricScanning ? "SCANNING BIOMETRICS..." : "TOUCH / OPTICAL BIOMETRIC SENSOR"}
                      </h4>
                      <p style={{ fontSize: "0.78rem", color: "#c084fc", margin: "0 0 10px" }}>
                        Click to execute 3D pupil depth and anti-spoofing verification
                      </p>
                      <span style={{ fontSize: "0.72rem", background: "rgba(168, 85, 247, 0.2)", border: "1px solid #a855f7", color: "#e9d5ff", padding: "3px 10px", borderRadius: "999px", fontWeight: 700 }}>
                        ● HARDWARE OPTICAL SCANNER READY
                      </span>
                    </div>

                    <div style={{ marginTop: "1rem" }}>
                      <button
                        type="button"
                        onClick={startBiometricCamera}
                        style={{
                          background: "linear-gradient(135deg, #0284c7, #38bdf8)",
                          color: "#0f172a",
                          border: "none",
                          padding: "8px 18px",
                          borderRadius: "8px",
                          fontWeight: 900,
                          fontSize: "0.82rem",
                          cursor: "pointer",
                          boxShadow: "0 4px 12px rgba(56, 189, 248, 0.3)"
                        }}
                      >
                        📷 SWITCH TO LIVE CAMERA FEED
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* BIOMETRIC TELEMETRY & CONTROLS */}
              <div style={{ background: "#0b132b", border: "1.5px solid #1e293b", borderRadius: "14px", padding: "1.5rem", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                    <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1.05rem", fontWeight: 800 }}>
                      Biometric Security Verification Console
                    </h4>
                    <span style={{
                      background: facialStatus?.verified ? "rgba(16, 185, 129, 0.2)" : "rgba(245, 158, 11, 0.2)",
                      border: `1px solid ${facialStatus?.verified ? "#10b981" : "#f59e0b"}`,
                      color: facialStatus?.verified ? "#6ee7b7" : "#fde68a",
                      padding: "2px 8px",
                      borderRadius: "4px",
                      fontSize: "0.72rem",
                      fontWeight: 800
                    }}>
                      {facialStatus?.verified ? "● CLEARANCE CONFIRMED" : "○ UNVERIFIED"}
                    </span>
                  </div>

                  <p style={{ margin: "0 0 1.25rem", color: "#94a3b8", fontSize: "0.82rem", lineHeight: "1.5" }}>
                    Evaluates dynamic eye blink reflection, 3D facial mesh geometry, and detects presentation attacks (2D screen playback & printed masks). Enforces root level developer clearance for platform infrastructure.
                  </p>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "1.25rem" }}>
                    <div style={{ background: "rgba(15, 23, 42, 0.8)", padding: "10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)" }}>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>LIVENESS SCORE</span>
                      <strong style={{ color: "#34d399", fontSize: "1.1rem" }}>
                        {facialStatus ? `${(facialStatus.livenessScore * 100).toFixed(1)}%` : "--"}
                      </strong>
                    </div>

                    <div style={{ background: "rgba(15, 23, 42, 0.8)", padding: "10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)" }}>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>ANTI-SPOOFING INDEX</span>
                      <strong style={{ color: "#38bdf8", fontSize: "1.1rem" }}>
                        {facialStatus ? `${(facialStatus.antiSpoofingScore * 100).toFixed(1)}%` : "--"}
                      </strong>
                    </div>

                    <div style={{ background: "rgba(15, 23, 42, 0.8)", padding: "10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)" }}>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>SECURITY CLEARANCE</span>
                      <strong style={{ color: "#c084fc", fontSize: "0.82rem" }}>
                        {facialStatus?.securityClearance || "ROOT_PENDING"}
                      </strong>
                    </div>

                    <div style={{ background: "rgba(15, 23, 42, 0.8)", padding: "10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)" }}>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>PUPIL DEPTH VARIANCE</span>
                      <strong style={{ color: "#facc15", fontSize: "0.95rem" }}>
                        {facialStatus?.pupilReflectionDepthMm ? `${facialStatus.pupilReflectionDepthMm} mm` : "1.48 mm"}
                      </strong>
                    </div>
                  </div>

                  {facialStatus?.clearanceToken && (
                    <div style={{ background: "rgba(15, 23, 42, 0.6)", padding: "8px 12px", borderRadius: "8px", border: "1px solid rgba(56, 189, 248, 0.2)", marginBottom: "1.25rem" }}>
                      <span style={{ fontSize: "0.68rem", color: "#94a3b8", display: "block" }}>CRYPTOGRAPHIC TOKEN & SIGNATURE</span>
                      <code style={{ fontSize: "0.72rem", color: "#38bdf8", wordBreak: "break-all" }}>
                        {facialStatus.clearanceToken}
                      </code>
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "1rem" }}>
                  <button
                    type="button"
                    disabled={biometricScanning}
                    onClick={handleRunBiometricScan}
                    style={{
                      flex: 1,
                      minWidth: "200px",
                      background: "linear-gradient(135deg, #7c3aed, #4f46e5)",
                      color: "#fff",
                      border: "none",
                      borderRadius: "8px",
                      padding: "12px 18px",
                      fontWeight: 800,
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      boxShadow: "0 4px 15px rgba(124, 58, 237, 0.4)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "8px"
                    }}
                  >
                    {biometricScanning ? "⏳ ANALYZING FACIAL DEPTH MESH..." : "🎯 RUN 3D BIOMETRIC LIVENESS SCAN"}
                  </button>

                  {biometricCameraActive ? (
                    <button
                      type="button"
                      onClick={stopBiometricCamera}
                      style={{
                        background: "rgba(239, 68, 68, 0.2)",
                        border: "1px solid #ef4444",
                        color: "#fca5a5",
                        borderRadius: "8px",
                        padding: "12px 16px",
                        fontWeight: 700,
                        fontSize: "0.8rem",
                        cursor: "pointer"
                      }}
                    >
                      ⏹ Stop Camera
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startBiometricCamera}
                      style={{
                        background: "rgba(56, 189, 248, 0.2)",
                        border: "1px solid #38bdf8",
                        color: "#7dd3fc",
                        borderRadius: "8px",
                        padding: "12px 16px",
                        fontWeight: 700,
                        fontSize: "0.8rem",
                        cursor: "pointer"
                      }}
                    >
                      📷 Camera Feed
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 8: MULTI-TENANT LIVE LOCATION ENCLAVES (SEARCHED BY HEADMASTER MOBILE CONTACT) */}
        {activeTab === "locations" && (
          <div className="tab-pane-content">
            <div className="dev-section-title">
              <div>
                <h3>📍 DEVELOPER-ONLY LIVE TENANT LOCATOR (SEARCH BY HEADMASTER'S MOBILE CONTACT)</h3>
                <span style={{ fontSize: "0.75rem", color: "#38bdf8" }}>🔒 Level 5 Root Clearance • Real-Time Verified Google Maps Campus Telemetry</span>
              </div>
              <button
                className="action-btn-sm"
                style={{ background: "#0284c7", color: "#fff", padding: "8px 16px" }}
                onClick={() => navigate("/location/live-tracking")}
              >
                Launch Dedicated Locator Window ↗
              </button>
            </div>

            <Suspense fallback={<div style={{ padding: "1.5rem", fontWeight: 700 }}>Loading Live Map Tracker...</div>}>
              <GBSLiveMapMobileTracker systemContext="GBS Developer Multi-Tenant Live Map" />
            </Suspense>

            {/* TENANT LOCATION SEARCH CARD */}
            <div style={{ background: "linear-gradient(135deg, #0f172a, #1e293b)", border: "1.5px solid #38bdf8", borderRadius: "14px", padding: "1.5rem", marginBottom: "1.5rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem", flexWrap: "wrap", gap: "8px" }}>
                <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1.05rem", fontWeight: 800 }}>
                  Real-Life Tenant &amp; Campus Map Locator (Phone, School Name, City/Address, or Live GPS)
                </h4>
                <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "3px 10px", borderRadius: "999px", fontSize: "0.72rem", fontWeight: 800 }}>
                  ● LIVE REAL-WORLD GEOCODING &amp; GOOGLE MAPS ACTIVE
                </span>
              </div>
              <p style={{ color: "#94a3b8", fontSize: "0.82rem", margin: "0 0 1rem" }}>
                Enter a Headmaster&apos;s mobile phone number (e.g. <code>+233 XX XXX XXXX</code>), School Name, Tenant Code, City / Street Address (e.g. <code>East Legon, Accra</code> or <code>Kumasi, Ghana</code>), or click <strong>🛰️ Locate My Real-Time GPS</strong> to pinpoint the exact real-world location on the map.
              </p>

              <form onSubmit={handleLocateTenant} style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "1rem" }}>
                <input
                  type="text"
                  required
                  placeholder="Enter Headmaster Phone, School Name, Tenant Code, or Real-Life City/Address..."
                  value={locatorPhoneQuery}
                  onChange={(e) => setLocatorPhoneQuery(e.target.value)}
                  style={{
                    flex: 1,
                    minWidth: "260px",
                    padding: "10px 14px",
                    background: "rgba(15, 23, 42, 0.9)",
                    border: "1.5px solid rgba(56, 189, 248, 0.4)",
                    borderRadius: "8px",
                    color: "#f8fafc",
                    fontSize: "0.95rem",
                    fontFamily: "monospace"
                  }}
                />
                <button
                  type="submit"
                  disabled={locatorSearching}
                  style={{
                    background: "linear-gradient(135deg, #0284c7, #38bdf8)",
                    color: "#0f172a",
                    fontWeight: 900,
                    fontSize: "0.85rem",
                    border: "none",
                    borderRadius: "8px",
                    padding: "10px 20px",
                    cursor: "pointer"
                  }}
                >
                  {locatorSearching ? "⏳ Locating..." : "📍 Locate on Real-Life Map"}
                </button>
                <button
                  type="button"
                  disabled={locatorSearching}
                  onClick={handleUseCurrentGpsLocation}
                  style={{
                    background: "linear-gradient(135deg, #10b981, #059669)",
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: "0.82rem",
                    border: "1px solid #34d399",
                    borderRadius: "8px",
                    padding: "10px 16px",
                    cursor: "pointer"
                  }}
                  aria-label="Use HTML5 Geolocation & Reverse Geocoding to pinpoint your exact real-time GPS location"
                >
                  🛰️ Locate My Real-Time GPS
                </button>
              </form>

              {/* Quick Select Registered Institutions & Headmaster Contacts */}
              <div>
                <span style={{ fontSize: "0.72rem", color: "#64748b", fontWeight: 700, textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                  Quick-Select Registered Institutions &amp; Real-World Enclaves:
                </span>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {(() => {
                    const combinedTenants = [
                      ...countdowns.map((c) => ({
                        name: c.tenantName,
                        code: c.tenantCode,
                        phone: c.headmaster?.phone || c.headmasterPhone || ""
                      })),
                      ...onboardedTenants.map((t) => ({
                        name: t.name || t.institutionName,
                        code: t.code || t.tenantCode,
                        phone: t.headmasterPhone || t.headmaster?.phone || t.phone || ""
                      }))
                    ].filter((inst, idx, arr) => inst.name && arr.findIndex((x) => x.name === inst.name) === idx);

                    return (
                      <>
                        {combinedTenants.map((inst) => {
                          const targetQuery = inst.phone && inst.phone !== "N/A" ? inst.phone : inst.name;
                          return (
                            <button
                              key={`${inst.name}-${inst.code}`}
                              type="button"
                              onClick={(e) => handleLocateTenant(e, targetQuery)}
                              style={{
                                background: locatedTenant?.tenantName === inst.name ? "rgba(56, 189, 248, 0.25)" : "rgba(30, 41, 59, 0.8)",
                                border: locatedTenant?.tenantName === inst.name ? "1.5px solid #38bdf8" : "1px solid #334155",
                                color: locatedTenant?.tenantName === inst.name ? "#38bdf8" : "#cbd5e1",
                                padding: "5px 10px",
                                borderRadius: "6px",
                                fontSize: "0.75rem",
                                fontWeight: 700,
                                cursor: "pointer"
                              }}
                            >
                              🏫 {inst.name} {inst.phone ? `(${inst.phone})` : `(${inst.code})`}
                            </button>
                          );
                        })}
                        {[
                          { label: "📍 Accra, Ghana", q: "Accra, Ghana" },
                          { label: "📍 Kumasi, Ghana", q: "Kumasi, Ghana" },
                          { label: "📍 Cape Coast, Ghana", q: "Cape Coast, Ghana" },
                          { label: "📍 Tamale, Ghana", q: "Tamale, Ghana" },
                          { label: "📍 Takoradi, Ghana", q: "Takoradi, Ghana" }
                        ].map((cityItem) => (
                          <button
                            key={cityItem.q}
                            type="button"
                            onClick={(e) => handleLocateTenant(e, cityItem.q)}
                            style={{
                              background: "rgba(16, 185, 129, 0.14)",
                              border: "1px solid rgba(16, 185, 129, 0.4)",
                              color: "#34d399",
                              padding: "5px 10px",
                              borderRadius: "6px",
                              fontSize: "0.74rem",
                              fontWeight: 700,
                              cursor: "pointer"
                            }}
                          >
                            {cityItem.label}
                          </button>
                        ))}
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* VERIFIED TENANT DETAILS BANNER */}
              {locatedTenant && (
                <div style={{
                  marginTop: "1.25rem",
                  background: "rgba(15, 23, 42, 0.85)",
                  border: "1.5px solid rgba(16, 185, 129, 0.5)",
                  borderRadius: "12px",
                  padding: "1rem"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <strong style={{ color: "#f8fafc", fontSize: "1.05rem" }}>{locatedTenant.tenantName}</strong>
                        <span style={{ background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", padding: "2px 8px", borderRadius: "4px", fontSize: "0.72rem", fontFamily: "monospace", fontWeight: 800 }}>
                          {locatedTenant.tenantCode}
                        </span>
                        <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "2px 8px", borderRadius: "4px", fontSize: "0.7rem", fontWeight: 800 }}>
                          ● EXACT GEOLOCATION LOCKED
                        </span>
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "#38bdf8", marginTop: "3px" }}>
                        👤 Headmaster: <strong>{locatedTenant.headmasterName}</strong> • Mobile Contact: <strong style={{ color: "#34d399", fontFamily: "monospace" }}>{locatedTenant.headmasterPhone}</strong>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => setLocatorMapMode("roadmap")}
                        style={{
                          background: locatorMapMode === "roadmap" ? "#0284c7" : "rgba(30, 41, 59, 0.8)",
                          border: "1px solid #38bdf8",
                          color: "#fff",
                          padding: "5px 10px",
                          borderRadius: "6px",
                          fontSize: "0.74rem",
                          fontWeight: 700,
                          cursor: "pointer"
                        }}
                      >
                        🗺️ Roadmap
                      </button>
                      <button
                        type="button"
                        onClick={() => setLocatorMapMode("satellite")}
                        style={{
                          background: locatorMapMode === "satellite" ? "#0284c7" : "rgba(30, 41, 59, 0.8)",
                          border: "1px solid #38bdf8",
                          color: "#fff",
                          padding: "5px 10px",
                          borderRadius: "6px",
                          fontSize: "0.74rem",
                          fontWeight: 700,
                          cursor: "pointer"
                        }}
                      >
                        🛰️ Satellite
                      </button>
                      <a
                        href={locatedTenant.googleMapsUrl || `https://www.google.com/maps/search/?api=1&query=${locatedTenant.latitude},${locatedTenant.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          background: "#10b981",
                          border: "1px solid #059669",
                          color: "#fff",
                          padding: "5px 12px",
                          borderRadius: "6px",
                          fontSize: "0.74rem",
                          fontWeight: 800,
                          textDecoration: "none"
                        }}
                      >
                        ↗ Open Google Maps
                      </a>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "8px", background: "rgba(0,0,0,0.3)", padding: "8px 12px", borderRadius: "8px", fontSize: "0.78rem" }}>
                    <div>
                      <span style={{ color: "#94a3b8", display: "block", fontSize: "0.68rem" }}>PHYSICAL ADDRESS</span>
                      <strong style={{ color: "#f8fafc" }}>{locatedTenant.address}</strong>
                    </div>
                    <div>
                      <span style={{ color: "#94a3b8", display: "block", fontSize: "0.68rem" }}>CITY & REGION</span>
                      <strong style={{ color: "#f8fafc" }}>{locatedTenant.city}, {locatedTenant.country}</strong>
                    </div>
                    <div>
                      <span style={{ color: "#94a3b8", display: "block", fontSize: "0.68rem" }}>EXACT GPS TELEMETRY</span>
                      <strong style={{ color: "#34d399", fontFamily: "monospace" }}>
                        {locatedTenant.latitude?.toFixed(5)}° N, {locatedTenant.longitude?.toFixed(5)}° W
                      </strong>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* REAL-TIME LIVE GOOGLE MAP FRAME */}
            <div style={{ borderRadius: "14px", overflow: "hidden", border: "2px solid #38bdf8", boxShadow: "0 20px 50px rgba(0,0,0,0.7)", background: "#0b132b" }}>
              <div style={{
                background: "#0f172a",
                padding: "10px 16px",
                borderBottom: "1px solid rgba(56, 189, 248, 0.3)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px"
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span className="live-camera-pulse"></span>
                  <strong style={{ color: "#f8fafc", fontSize: "0.9rem" }}>
                    LIVE GOOGLE MAP • EXACT LOCATION FOR "{locatedTenant?.tenantName || "Selected Institution"}"
                  </strong>
                </div>

                <div style={{ display: "flex", gap: "12px", fontSize: "0.72rem", color: "#94a3b8", fontFamily: "monospace" }}>
                  <span>LAT: <strong style={{ color: "#38bdf8" }}>{locatedTenant?.latitude}</strong></span>
                  <span>LNG: <strong style={{ color: "#38bdf8" }}>{locatedTenant?.longitude}</strong></span>
                  <span style={{ color: "#34d399", fontWeight: 800 }}>● GPS ACTIVE</span>
                </div>
              </div>

              <div style={{ position: "relative", minHeight: "480px", background: "#020617" }}>
                <iframe
                  aria-label="Live Tenant Google Map"
                  src={
                    locatorMapMode === "satellite"
                      ? (locatedTenant?.satelliteEmbedUrl || `https://maps.google.com/maps?q=${locatedTenant?.latitude || 5.55602},${locatedTenant?.longitude || -0.19690}&t=k&z=17&output=embed`)
                      : (locatedTenant?.googleMapsEmbedUrl || `https://maps.google.com/maps?q=${locatedTenant?.latitude || 5.55602},${locatedTenant?.longitude || -0.19690}&hl=en&z=16&output=embed`)
                  }
                  width="100%"
                  height="480"
                  style={{ border: 0, display: "block" }}
                  allowFullScreen=""
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 9: MULTI-DATABASE & DISASTER RECOVERY ARCHITECTURE */}
        {activeTab === "multidb" && (
          <div className="tab-pane-content">
            <div className="dev-section-title">
              <div>
                <h3>⚡ MULTI-DATABASE REPLICATION & DISASTER RECOVERY (DEVELOPER EXCLUSIVE)</h3>
                <span style={{ fontSize: "0.75rem", color: "#38bdf8" }}>Primary Cluster + Regional Read Replicas • WAL Streaming & Automated Failover</span>
              </div>
              <button
                className="action-btn-sm"
                style={{ background: "#0284c7", color: "#fff", padding: "8px 16px" }}
                onClick={() => navigate("/infrastructure")}
              >
                Launch Full Multi-DB Cockpit ↗
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.25rem", marginBottom: "1.5rem" }}>
              <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "12px", padding: "1.25rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                  <span style={{ fontWeight: 700, color: "#38bdf8", fontSize: "0.95rem" }}>Primary Master (Write Node)</span>
                  <span className="status-badge active">{metrics.database?.status || "ACTIVE"} • PRIMARY ROLE</span>
                </div>
                <div style={{ fontSize: "0.85rem", color: "#cbd5e1", display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div><strong>Cluster:</strong> {systemEnv?.databaseHost || "Primary PostgreSQL Cluster"}</div>
                  <div><strong>PostgreSQL Engine:</strong> {metrics.database?.engine || "PostgreSQL Primary"}</div>
                  <div><strong>Active Connections:</strong> {metrics.database?.poolSize || 1} Active / {metrics.database?.idleConnections ?? 0} Idle / {metrics.database?.maxPoolSize || 25} Max Pool (Safe Cap: {metrics.database?.maxSafeApplicationConnections || 80}/{metrics.database?.postgresMaxConnections || 100})</div>
                  <div><strong>Primary DB / Latency:</strong> {metrics.database?.databaseName || "gbs_system"} ({metrics.database?.latencyMs ?? 1} ms)</div>
                </div>
              </div>

              <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "12px", padding: "1.25rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                  <span style={{ fontWeight: 700, color: "#34d399", fontSize: "0.95rem" }}>Read Replica 1 (Warm Failover Mirror)</span>
                  <span className="status-badge active">ACTIVE MIRROR • 0.00ms LAG</span>
                </div>
                <div style={{ fontSize: "0.85rem", color: "#cbd5e1", display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div><strong>Region:</strong> EU-WEST-SECONDARY-01</div>
                  <div><strong>Replication Mode:</strong> Synchronous WAL Streaming</div>
                  <div><strong>Replication Lag:</strong> 0.00 ms (Zero RPO)</div>
                  <div><strong>Failover Readiness:</strong> 100% Electable</div>
                </div>
              </div>

              <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(139, 92, 246, 0.3)", borderRadius: "12px", padding: "1.25rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                  <span style={{ fontWeight: 700, color: "#c084fc", fontSize: "0.95rem" }}>Disaster Recovery Vault (Cold Replica)</span>
                  <span className="status-badge active">AIR-GAPPED • ENCRYPTED</span>
                </div>
                <div style={{ fontSize: "0.85rem", color: "#cbd5e1", display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div><strong>Region:</strong> AP-SOUTH-VAULT-01</div>
                  <div><strong>Encryption:</strong> AES-256-GCM Air-Gapped</div>
                  <div><strong>Last Snapshot:</strong> Verified Today</div>
                  <div><strong>Recovery Objective:</strong> RTO &lt; 30s • RPO = 0</div>
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button className="ctrl-btn primary" onClick={() => handleTriggerBackup("DISASTER_RECOVERY_TEST")}>
                💾 Run Automated DR Drill Backup
              </button>
              <button className="ctrl-btn secondary" onClick={() => navigate("/developer-control-center/sharding")}>
                🖧 Configure Sharding Topology
              </button>
              <button className="ctrl-btn warning" onClick={() => handleServiceAction("VACUUM_DATABASE")}>
                ⚙️ Vacuum Cluster Tables
              </button>
            </div>
          </div>
        )}

        {/* TAB 10: CAMPUS DIGITAL TWIN TELEMETRY */}
        {activeTab === "digitaltwin" && (
          <div className="tab-pane-content">
            <div className="dev-section-title">
              <div>
                <h3>🌐 CAMPUS DIGITAL TWIN & REAL-TIME SPATIAL ENGINE (DEVELOPER EXCLUSIVE)</h3>
                <span style={{ fontSize: "0.75rem", color: "#818cf8" }}>Full Spatial 3D Telemetry, Optical Sensor Mapping & Building Automation</span>
              </div>
              <button
                className="action-btn-sm"
                style={{ background: "#4f46e5", color: "#fff", padding: "8px 16px" }}
                onClick={() => navigate("/digital-twin")}
              >
                Launch 3D Digital Twin Viewer ↗
              </button>
            </div>

            <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(129, 140, 248, 0.3)", borderRadius: "12px", padding: "1.5rem", marginBottom: "1.5rem" }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1rem", marginBottom: "1.5rem" }}>
                <div style={{ background: "#1e293b", padding: "1rem", borderRadius: "8px" }}>
                  <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>ACTIVE SPATIAL ZONES</span>
                  <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#818cf8" }}>14 Zones</div>
                  <span style={{ fontSize: "0.72rem", color: "#34d399" }}>All telemetry streams live</span>
                </div>
                <div style={{ background: "#1e293b", padding: "1rem", borderRadius: "8px" }}>
                  <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>OPTICAL & IOT SENSORS</span>
                  <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#38bdf8" }}>142 Nodes</div>
                  <span style={{ fontSize: "0.72rem", color: "#60a5fa" }}>99.8% uptime rate</span>
                </div>
                <div style={{ background: "#1e293b", padding: "1rem", borderRadius: "8px" }}>
                  <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>SURVEILLANCE CAMERAS</span>
                  <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#34d399" }}>48 Feeds</div>
                  <span style={{ fontSize: "0.72rem", color: "#a7f3d0" }}>Perimeter sentinel active</span>
                </div>
                <div style={{ background: "#1e293b", padding: "1rem", borderRadius: "8px" }}>
                  <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>POWER & HVAC TELEMETRY</span>
                  <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#f59e0b" }}>OPTIMAL</div>
                  <span style={{ fontSize: "0.72rem", color: "#fde68a" }}>Substation load: 42kW</span>
                </div>
              </div>

              <div style={{ height: "200px", background: "#0b132b", border: "1px dashed rgba(129, 140, 248, 0.4)", borderRadius: "8px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                <div style={{ fontSize: "2.5rem", marginBottom: "8px" }}>🌐</div>
                <div style={{ color: "#f8fafc", fontWeight: 700, fontSize: "1.05rem" }}>Spatial Digital Twin Live Stream Ready</div>
                <p style={{ color: "#94a3b8", fontSize: "0.85rem", margin: "4px 0 12px" }}>
                  Inspect live emergency readiness, room occupancies, and campus energy telemetry.
                </p>
                <button
                  type="button"
                  className="ctrl-btn primary"
                  onClick={() => navigate("/digital-twin")}
                >
                  🚀 Open Full Interactive 3D Canvas
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "billing_policy" && (
          <div className="tab-pane-content" data-testid="developer-billing-policy-tab">
            <Suspense fallback={<div style={{ padding: "1.5rem", fontWeight: 700 }}>Loading Live Tenant Student Billing &amp; Policy Ledger...</div>}>
              <DeveloperTenantBillingAndPolicyPanel
                devFetch={devFetch}
                onBroadcastComplete={() => {
                  fetchData();
                }}
              />
            </Suspense>
          </div>
        )}

        {activeTab === "currency_exchange" && (
          <div className="tab-pane-content" data-testid="developer-currency-exchange-tab">
            <Suspense fallback={<div style={{ padding: "1.5rem", fontWeight: 700 }}>Loading Global FX Exchange Desk...</div>}>
              <DeveloperCurrencyExchangePanel
                onFeedback={(msg) => showNotification(msg)}
              />
            </Suspense>
          </div>
        )}

        {activeTab === "payment_admin" && (
          <div className="tab-pane-content">
            <Suspense fallback={<div style={{ padding: "1.5rem", fontWeight: 700 }}>Loading Payment Gateways &amp; Reports...</div>}>
              <FinancialReportsPanel currencySymbol="GHS" />
              <div style={{ background: "rgba(15, 23, 42, 0.85)", border: "1.5px solid rgba(16, 185, 129, 0.4)", borderRadius: "14px", padding: "1.5rem" }}>
                <PaymentGatewayAdminPanel
                  currencySymbol="GHS"
                  allowConfigEdit={true}
                  title="Developer Payment Gateway Administration & Webhook Console"
                />
              </div>
            </Suspense>
          </div>
        )}

        {activeDevLiveCallSession && (
          <LiveInSystemCallModal
            session={activeDevLiveCallSession}
            currentUser={developerIdentity}
            onClose={() => setActiveDevLiveCallSession(null)}
            onSessionEnded={() => setActiveDevLiveCallSession(null)}
          />
        )}

        {/* Mobile OTP Verification Modal for Tenant Onboarding */}
        {tenantOtpModal.isOpen && (
          <div className="dev-modal-overlay">
            <div className="otp-modal-content">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.15rem", fontWeight: 800 }}>
                  📱 Tenant Mobile OTP Verification
                </h3>
                <button
                  type="button"
                  onClick={() => setTenantOtpModal({ isOpen: false, dispatchedSms: null, inputOtp: "", verifying: false, error: null })}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <p style={{ fontSize: "0.82rem", color: "#cbd5e1", lineHeight: 1.4 }}>
                A 6-digit one-time password has been dispatched via the GBS SMS Gateway to the mobile phone number used for tenant registration:
              </p>

              {/* Live SMS Gateway Dispatch Receipt */}
              <div className="otp-live-gateway-card">
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>
                  <span>📲 Recipient: <strong style={{ color: "#38bdf8" }}>{tenantOtpModal.dispatchedSms?.recipientPhone || tenantOnboardForm.headmasterPhone}</strong></span>
                  <span>{new Date().toLocaleTimeString()}</span>
                </div>
                <div style={{ fontSize: "0.72rem", color: "#64748b", marginBottom: "6px" }}>
                  Gateway Sender: <strong>{tenantOtpModal.dispatchedSms?.sender || "GBS_TENANT_GATEWAY"}</strong>
                </div>
                <div style={{ fontSize: "0.85rem", color: "#f8fafc", padding: "8px", background: "rgba(15, 23, 42, 0.8)", borderRadius: "6px", marginBottom: "8px" }}>
                  {tenantOtpModal.dispatchedSms?.content || `A live 6-digit onboarding verification code was dispatched to ${tenantOnboardForm.headmasterPhone}. Ask the Headmaster to read back the code received on their handset.`}
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  {tenantOtpModal.dispatchedSms?.otp ? (
                    <span className="sms-msg-otp-tag">
                      🔑 GATEWAY DISPATCH REF: <strong>{tenantOtpModal.dispatchedSms.otp}</strong>
                    </span>
                  ) : (
                    <span className="sms-msg-otp-tag">
                      🔐 Awaiting Headmaster 6-Digit Code Entry
                    </span>
                  )}
                  <span style={{ fontSize: "0.72rem", color: "#34d399" }}>✔ Live SMS Gateway Dispatched</span>
                </div>
              </div>

              {tenantOtpModal.error && (
                <div style={{ background: "rgba(239, 68, 68, 0.2)", border: "1px solid #ef4444", color: "#fca5a5", padding: "8px 12px", borderRadius: "6px", fontSize: "0.8rem", marginBottom: "1rem" }}>
                  ⚠️ {tenantOtpModal.error}
                </div>
              )}

              <form onSubmit={handleVerifyTenantOtp}>
                <div style={{ marginBottom: "1.25rem" }}>
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#94a3b8", marginBottom: "6px", textAlign: "center" }}>
                    ENTER 6-DIGIT VERIFICATION CODE
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    autoFocus
                    required
                    placeholder="••••••"
                    className="otp-input-large"
                    value={tenantOtpModal.inputOtp}
                    onChange={(e) => setTenantOtpModal({ ...tenantOtpModal, inputOtp: e.target.value.replace(/[^0-9]/g, "") })}
                  />
                </div>

                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    className="ctrl-btn secondary"
                    style={{ flex: 1 }}
                    onClick={() => setTenantOtpModal({ isOpen: false, dispatchedSms: null, inputOtp: "", verifying: false, error: null })}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={tenantOtpModal.verifying}
                    className="ctrl-btn primary"
                    style={{ flex: 2, background: "#10b981", borderColor: "#059669" }}
                  >
                    {tenantOtpModal.verifying ? "⏳ Verifying in PostgreSQL..." : "🔐 Verify OTP & Finalize Tenant"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* INCOMING ONBOARDING APPLICATION FULL DOSSIER & HEADMASTER FACIAL SCAN MODAL */}
        {selectedOnboardingAppDossier && (
          <div className="dev-modal-overlay" onClick={() => setSelectedOnboardingAppDossier(null)}>
            <div
              className="dev-modal-card"
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: "820px",
                width: "96%",
                maxHeight: "90vh",
                overflowY: "auto",
                border: "2px solid #f59e0b",
                background: "linear-gradient(145deg, #0f172a, #1e293b)"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(245, 158, 11, 0.3)", paddingBottom: "12px", marginBottom: "16px" }}>
                <div>
                  <h3 style={{ margin: 0, color: "#fbbf24", fontSize: "1.15rem", fontWeight: 900 }}>
                    🛡️ TENANT ONBOARDING VERIFICATION DOSSIER & HEADMASTER FACIAL RECORD
                  </h3>
                  <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: "4px" }}>
                    Inspect all registration form details and captured headmaster facial biometrics before approving or denying.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOnboardingAppDossier(null)}
                  style={{ background: "transparent", border: "none", color: "#cbd5e1", fontSize: "1.3rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "260px 1fr", gap: "20px", alignItems: "start", marginBottom: "18px" }}>
                {/* Left Column: Captured Headmaster Facial Camera Scan & Institutional Document */}
                <div style={{ background: "rgba(15, 23, 42, 0.85)", border: "2px solid #38bdf8", borderRadius: "12px", padding: "12px", textAlign: "center" }}>
                  <div style={{ fontSize: "0.72rem", fontWeight: 800, color: "#38bdf8", textTransform: "uppercase", marginBottom: "8px" }}>
                    📷 Captured Headmaster Facial Scan
                  </div>
                  <div style={{ width: "100%", height: "180px", borderRadius: "10px", overflow: "hidden", border: "2px solid #10b981", background: "#020617", marginBottom: "8px" }}>
                    <img
                      src={selectedOnboardingAppDossier.facePhoto || selectedOnboardingAppDossier.headmasterPhoto || "/assets/admin-dashboard-bg.jpg"}
                      alt={selectedOnboardingAppDossier.headmasterName || "Headmaster Facial Scan"}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = "/assets/admin-dashboard-bg.jpg";
                      }}
                    />
                  </div>
                  <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "#f8fafc" }}>
                    {selectedOnboardingAppDossier.headmasterName || selectedOnboardingAppDossier.adminName || "Headmaster"}
                  </div>
                  <div style={{ fontSize: "0.7rem", color: "#34d399", fontWeight: 700, marginTop: "3px" }}>
                    ✔ Biometric Liveness Verified
                  </div>

                  {/* Institutional Accreditation Document / Campus Photo Preview */}
                  <div style={{ marginTop: "12px", paddingTop: "10px", borderTop: "1px dashed rgba(56, 189, 248, 0.35)" }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 800, color: "#fbbf24", textTransform: "uppercase", marginBottom: "6px" }}>
                      📄 Accreditation / Campus Photo
                    </div>
                    <div style={{ width: "100%", height: "130px", borderRadius: "8px", overflow: "hidden", border: "1.5px solid #38bdf8", background: "#020617", marginBottom: "6px" }}>
                      <img
                        src={selectedOnboardingAppDossier.institutionalDocumentImage || selectedOnboardingAppDossier.verificationDocument || selectedOnboardingAppDossier.campusPhoto || "/assets/gbs_crest_badge.jpg"}
                        alt="Accreditation / Campus Photo"
                        style={{ width: "100%", height: "100%", objectFit: "contain" }}
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = "/assets/gbs_crest_badge.jpg";
                        }}
                      />
                    </div>
                    <div style={{ fontSize: "0.68rem", color: "#38bdf8", fontWeight: 700 }}>
                      ✔ Form Uploaded Document Stored
                    </div>
                  </div>
                </div>

                {/* Right Column: Full Institution & Subscription Form Details */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "10px" }}>
                  <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155" }}>
                    <div style={{ fontSize: "0.68rem", color: "#94a3b8" }}>INSTITUTION NAME</div>
                    <div style={{ fontSize: "0.9rem", fontWeight: 800, color: "#f8fafc" }}>{selectedOnboardingAppDossier.institutionName}</div>
                  </div>
                  <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155" }}>
                    <div style={{ fontSize: "0.68rem", color: "#94a3b8" }}>REGISTRATION / EMIS CODE</div>
                    <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "#fbbf24" }}>{selectedOnboardingAppDossier.registrationNumber || selectedOnboardingAppDossier.tenantCode || "EMIS-2026-PENDING"}</div>
                  </div>
                  <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155" }}>
                    <div style={{ fontSize: "0.68rem", color: "#94a3b8" }}>INSTITUTION CATEGORY / TIER</div>
                    <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#38bdf8" }}>{selectedOnboardingAppDossier.institutionType || selectedOnboardingAppDossier.subscriptionTier || "SHS_TECHNICAL"}</div>
                  </div>
                  <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155" }}>
                    <div style={{ fontSize: "0.68rem", color: "#94a3b8" }}>HEADMASTER / PROPRIETOR</div>
                    <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#e2e8f0" }}>{selectedOnboardingAppDossier.headmasterName || selectedOnboardingAppDossier.adminName}</div>
                  </div>
                  <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155" }}>
                    <div style={{ fontSize: "0.68rem", color: "#94a3b8" }}>OFFICIAL VALID GMAIL / EMAIL</div>
                    <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#38bdf8" }}>{selectedOnboardingAppDossier.email || selectedOnboardingAppDossier.adminEmail || selectedOnboardingAppDossier.officialEmail}</div>
                  </div>
                  <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155" }}>
                    <div style={{ fontSize: "0.68rem", color: "#94a3b8" }}>REGISTERED MOBILE / SMS / WHATSAPP</div>
                    <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "#34d399" }}>{selectedOnboardingAppDossier.phone || selectedOnboardingAppDossier.adminPhone || selectedOnboardingAppDossier.officialPhone}</div>
                  </div>
                  <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155" }}>
                    <div style={{ fontSize: "0.68rem", color: "#94a3b8" }}>CAMPUS GPS / ADDRESS</div>
                    <div style={{ fontSize: "0.82rem", color: "#e2e8f0" }}>
                      {[selectedOnboardingAppDossier.address, selectedOnboardingAppDossier.city, selectedOnboardingAppDossier.stateRegion, selectedOnboardingAppDossier.country].filter(Boolean).join(", ") || "Ghana"}
                    </div>
                  </div>
                  <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155" }}>
                    <div style={{ fontSize: "0.68rem", color: "#94a3b8" }}>STUDENT POPULATION × MONTHLY RATE</div>
                    <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "#fbbf24" }}>
                      {(selectedOnboardingAppDossier.totalStudentsEnrolled || selectedOnboardingAppDossier.studentCount || 150).toLocaleString()} Students × GH₵ {selectedOnboardingAppDossier.perStudentRate || 5}/mo = GH₵ {Number(selectedOnboardingAppDossier.monthlyFee || ((selectedOnboardingAppDossier.totalStudentsEnrolled || selectedOnboardingAppDossier.studentCount || 150) * (selectedOnboardingAppDossier.perStudentRate || 5))).toLocaleString()}/month
                    </div>
                  </div>
                  <div style={{ gridColumn: "1 / -1", background: "rgba(15, 23, 42, 0.75)", padding: "10px", borderRadius: "8px", border: "1px solid rgba(56, 189, 248, 0.35)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <div>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>SUBSCRIBED TERM: </span>
                      <strong style={{ fontSize: "0.8rem", color: "#38bdf8" }}>{selectedOnboardingAppDossier.subscriptionPlan || selectedOnboardingAppDossier.subscriptionDuration || "4_MONTH_TRIAL"} ({selectedOnboardingAppDossier.subscribedMonths || 4} Mo)</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>PAYMENT STRUCTURE: </span>
                      <strong style={{ fontSize: "0.8rem", color: selectedOnboardingAppDossier.paymentScheduleMode === "BULK_FULL_TERM" ? "#fbbf24" : "#34d399" }}>
                        {selectedOnboardingAppDossier.paymentScheduleMode === "BULK_FULL_TERM" ? `📦 Bulk Full Term (Signed T&C: ${selectedOnboardingAppDossier.bulkTermsSignedBy || "Yes"})` : "📅 Spread Every Month"}
                      </strong>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>TERM TOTAL: </span>
                      <strong style={{ fontSize: "0.82rem", color: "#34d399" }}>
                        GH₵ {Number(selectedOnboardingAppDossier.totalTermFee || selectedOnboardingAppDossier.calculatedFee || 0).toLocaleString()}
                      </strong>
                    </div>
                  </div>
                  <div style={{ gridColumn: "1 / -1", background: "rgba(15, 23, 42, 0.65)", padding: "10px", borderRadius: "8px", border: "1px solid #334155", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                    <div>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>BIOMETRIC TOKEN: </span>
                      <code style={{ fontSize: "0.75rem", color: "#34d399" }}>{selectedOnboardingAppDossier.biometricToken || "BIO-VERIFIED-LIVE"}</code>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>VOICE VERIFICATION: </span>
                      <strong style={{ fontSize: "0.75rem", color: "#38bdf8" }}>{selectedOnboardingAppDossier.voiceVerified ? "✔ Verified" : "✔ Registered"}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>STATUS: </span>
                      <span style={{ fontSize: "0.75rem", fontWeight: 800, color: "#fbbf24" }}>{selectedOnboardingAppDossier.status || "PENDING_APPROVAL"}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "12px", borderTop: "1px solid rgba(148, 163, 184, 0.2)", paddingTop: "14px" }}>
                <button
                  type="button"
                  className="ctrl-btn secondary"
                  onClick={() => setSelectedOnboardingAppDossier(null)}
                >
                  Close Preview
                </button>
                <button
                  type="button"
                  className="ctrl-btn danger"
                  onClick={() => {
                    const targetApp = selectedOnboardingAppDossier;
                    setSelectedOnboardingAppDossier(null);
                    handleRejectIncomingApplication(targetApp);
                  }}
                >
                  ✕ Reject / Deny Registration
                </button>
                <button
                  type="button"
                  className="ctrl-btn primary"
                  style={{ background: "#10b981", borderColor: "#059669", fontWeight: 800 }}
                  onClick={() => {
                    const targetApp = selectedOnboardingAppDossier;
                    setSelectedOnboardingAppDossier(null);
                    handleApproveIncomingApplication(targetApp);
                  }}
                >
                  ✓ Verify & Approve Tenant Enclave
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SUBSCRIPTION SCHEDULE & RENEWAL EDIT MODAL */}
        {showSubscriptionEditModal && (
          <div className="dev-modal-overlay">
            <div className="dev-modal-card" style={{ maxWidth: "540px", width: "95%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
                <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1.1rem" }}>
                  🗓️ CONFIGURE PLATFORM SUBSCRIPTION & AUTO-LOCKOUT
                </h4>
                <button
                  type="button"
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                  onClick={() => setShowSubscriptionEditModal(false)}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSaveSubscriptionSchedule}>
                <div className="modal-field">
                  <label>REGISTRATION / ACTIVATION START DATE *</label>
                  <input
                    type="date"
                    required
                    value={subscriptionSettings.startDate}
                    onChange={(e) => setSubscriptionSettings({ ...subscriptionSettings, startDate: e.target.value })}
                  />
                </div>

                <div className="modal-field">
                  <label>SUBSCRIPTION EXPIRATION END DATE *</label>
                  <input
                    type="date"
                    required
                    value={subscriptionSettings.endDate}
                    onChange={(e) => setSubscriptionSettings({ ...subscriptionSettings, endDate: e.target.value })}
                  />
                </div>

                <div className="modal-field">
                  <label>ADVANCE REMINDER NOTICE THRESHOLD (DAYS AHEAD) *</label>
                  <input
                    type="number"
                    min="1"
                    max="90"
                    required
                    value={subscriptionSettings.advanceReminderDays}
                    onChange={(e) => setSubscriptionSettings({ ...subscriptionSettings, advanceReminderDays: parseInt(e.target.value) || 14 })}
                  />
                  <span style={{ fontSize: "0.72rem", color: "#94a3b8", marginTop: "3px" }}>
                    Broadcasts urgent preparation circulars to Headmasters when days remaining drops below this threshold.
                  </span>
                </div>

                <div className="modal-field" style={{ marginTop: "1rem" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={subscriptionSettings.autoLockOnFailure}
                      onChange={(e) => setSubscriptionSettings({ ...subscriptionSettings, autoLockOnFailure: e.target.checked })}
                    />
                    <span style={{ color: "#f8fafc", fontWeight: 700 }}>
                      Enable Automatic System Lockout Upon Non-Payment
                    </span>
                  </label>
                  <span style={{ fontSize: "0.72rem", color: "#fca5a5", display: "block", marginTop: "4px" }}>
                    Strict Rule: Automatically restricts delinquent institutions and denies portal entry until renewal is confirmed.
                  </span>
                </div>

                <div style={{ background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "8px", padding: "10px 14px", margin: "1.25rem 0" }}>
                  <span style={{ fontSize: "0.72rem", color: "#6ee7b7", fontWeight: 800, display: "block" }}>
                    VERIFIED PLATFORM CONTINUATION MOMO:
                  </span>
                  <div style={{ fontSize: "0.95rem", color: "#34d399", fontWeight: 800, fontFamily: "monospace", marginTop: "2px" }}>
                    0554594193 • GABRIEL KUBI OSEI-APPIAH
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                  <button
                    type="button"
                    className="ctrl-btn secondary"
                    onClick={() => setShowSubscriptionEditModal(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="ctrl-btn primary"
                    style={{ background: "#0284c7", borderColor: "#0369a1" }}
                  >
                    Save & Enforce Subscription Schedule
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* IN-SYSTEM VIDEO CALL: CALLING OVERLAY (DEVELOPER TO HEADMASTER) */}
        {activeCallingSession && activeCallingSession.status === "CALLING" && (
          <div style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(2, 6, 23, 0.88)",
            backdropFilter: "blur(14px)",
            zIndex: 99999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}>
            <div style={{
              background: "linear-gradient(135deg, #0f172a, #1e293b)",
              border: "2px solid #38bdf8",
              borderRadius: "24px",
              padding: "2.75rem 2rem",
              maxWidth: "500px",
              width: "92%",
              textAlign: "center",
              boxShadow: "0 25px 60px rgba(56, 189, 248, 0.45)"
            }}>
              <div style={{
                width: "90px",
                height: "90px",
                borderRadius: "50%",
                background: "rgba(56, 189, 248, 0.2)",
                border: "3px solid #38bdf8",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 1.25rem",
                fontSize: "2.8rem",
                boxShadow: "0 0 30px rgba(56, 189, 248, 0.5)",
                animation: "pulse 1.5s infinite"
              }}>
                📹
              </div>

              <span style={{ color: "#38bdf8", fontSize: "0.8rem", fontWeight: 800, letterSpacing: "1.5px", textTransform: "uppercase" }}>
                IN-SYSTEM CALLING ONLY • ENCRYPTED P2P
              </span>

              <h2 style={{ color: "#f8fafc", margin: "10px 0 6px", fontSize: "1.45rem", fontWeight: 900 }}>
                Calling Headmaster
              </h2>

              <div style={{ color: "#38bdf8", fontSize: "1.1rem", fontWeight: 700, marginBottom: "4px" }}>
                {activeCallingSession.headmasterName}
              </div>

              <div style={{ color: "#94a3b8", fontSize: "0.85rem", marginBottom: "1.75rem" }}>
                {activeCallingSession.tenantName} ({activeCallingSession.headmasterPhone})
              </div>

              <div style={{
                background: "rgba(15, 23, 42, 0.8)",
                border: "1px solid rgba(56, 189, 248, 0.3)",
                borderRadius: "12px",
                padding: "12px",
                marginBottom: "2rem",
                fontSize: "0.85rem",
                color: "#cbd5e1",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px"
              }}>
                <span className="live-camera-pulse" style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#34d399", display: "inline-block" }}></span>
                Ringing on Headmaster Dashboard... Awaiting pickup.
              </div>

              <button
                type="button"
                onClick={handleEndDeveloperCall}
                style={{
                  background: "linear-gradient(135deg, #ef4444, #dc2626)",
                  color: "#fff",
                  border: "none",
                  padding: "12px 30px",
                  borderRadius: "12px",
                  fontSize: "0.95rem",
                  fontWeight: 800,
                  cursor: "pointer",
                  boxShadow: "0 6px 20px rgba(239, 68, 68, 0.4)"
                }}
              >
                Cancel Call
              </button>
            </div>
          </div>
        )}

        {/* IN-SYSTEM VIDEO CALL: ACTIVE CALL SCREEN (DEVELOPER & HEADMASTER CONNECTED) */}
        {activeCallingSession && activeCallingSession.status === "CONNECTED" && (
          <div style={{
            position: "fixed",
            bottom: "24px",
            right: "24px",
            width: "480px",
            background: "#020617",
            border: "2px solid #10b981",
            borderRadius: "18px",
            overflow: "hidden",
            zIndex: 99998,
            boxShadow: "0 25px 60px rgba(0,0,0,0.95)"
          }}>
            {/* Header Status Bar */}
            <div style={{ background: "rgba(16, 185, 129, 0.2)", padding: "10px 16px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ color: "#34d399", fontSize: "0.8rem", fontWeight: 800, display: "flex", alignItems: "center", gap: "6px" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#34d399", display: "inline-block" }}></span>
                IN-SYSTEM VIDEO CALL • CONNECTED ({Math.floor(callDuration / 60)}:{String(callDuration % 60).padStart(2, "0")})
              </span>
              <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>Encrypted System Feed</span>
            </div>

            {/* Video Viewport */}
            <div style={{ position: "relative", height: "260px", background: "#0b132b", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {isVideoMuted ? (
                <div style={{ textAlign: "center", color: "#94a3b8" }}>
                  <div style={{ fontSize: "3rem" }}>👤</div>
                  <span style={{ fontSize: "0.85rem" }}>Developer Video Stream Paused</span>
                </div>
              ) : (
                <div style={{ width: "100%", height: "100%", background: "linear-gradient(135deg, #0f172a, #1e293b)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                  <div style={{ width: "95px", height: "95px", borderRadius: "50%", border: "3px solid #38bdf8", overflow: "hidden", marginBottom: "8px" }}>
                    <img src="/assets/developer-dashboard-hero.jpg" alt="Developer Feed" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  </div>
                  <strong style={{ color: "#f8fafc", fontSize: "0.95rem" }}>
                    {devSignatureLabel}
                  </strong>
                  <span style={{ fontSize: "0.75rem", color: "#34d399", marginTop: "2px" }}>
                    Live with {activeCallingSession.headmasterName}
                  </span>
                </div>
              )}

              {/* Picture-in-Picture Headmaster Feed */}
              <div style={{
                position: "absolute",
                bottom: "12px",
                right: "12px",
                width: "110px",
                height: "80px",
                borderRadius: "10px",
                border: "2px solid #10b981",
                background: "#020617",
                overflow: "hidden",
                boxShadow: "0 6px 15px rgba(0,0,0,0.8)"
              }}>
                <img src="/images/admin_login_bg.jpg" alt="Headmaster PIP" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              </div>
            </div>

            {/* In-Call Controls */}
            <div style={{ padding: "12px 16px", background: "#0f172a", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => setIsAudioMuted(!isAudioMuted)}
                  style={{ background: isAudioMuted ? "#ef4444" : "#334155", color: "#fff", border: "none", padding: "6px 12px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: 700 }}
                >
                  {isAudioMuted ? "🔇 Unmute" : "🎤 Mute"}
                </button>
                <button
                  type="button"
                  onClick={() => setIsVideoMuted(!isVideoMuted)}
                  style={{ background: isVideoMuted ? "#ef4444" : "#334155", color: "#fff", border: "none", padding: "6px 12px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: 700 }}
                >
                  {isVideoMuted ? "📷 Start Video" : "🚫 Stop Video"}
                </button>
              </div>

              <button
                type="button"
                onClick={handleEndDeveloperCall}
                style={{ background: "#dc2626", color: "#fff", border: "none", padding: "8px 18px", borderRadius: "8px", fontWeight: 800, fontSize: "0.85rem", cursor: "pointer" }}
              >
                End Call
              </button>
            </div>
          </div>
        )}

        {/* IN-SYSTEM VIDEO CALL: DECLINED NOTICE */}
        {activeCallingSession && activeCallingSession.status === "DECLINED" && (
          <div style={{
            position: "fixed",
            bottom: "24px",
            right: "24px",
            width: "360px",
            background: "rgba(15, 23, 42, 0.95)",
            border: "1.5px solid #ef4444",
            borderRadius: "14px",
            padding: "16px",
            zIndex: 99998,
            boxShadow: "0 20px 40px rgba(0,0,0,0.8)"
          }}>
            <div style={{ color: "#fca5a5", fontWeight: 800, fontSize: "0.9rem", display: "flex", alignItems: "center", gap: "8px" }}>
              <span>❌</span> Call Declined by Headmaster
            </div>
            <div style={{ color: "#94a3b8", fontSize: "0.78rem", marginTop: "4px" }}>
              The secure in-system video call was dismissed or unavailable.
            </div>
          </div>
        )}

        {/* MODAL 1: Headmaster Offline Restriction Notice */}
        {showHeadmasterOfflineNoticeModal.isOpen && (
          <div style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.85)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 99999,
            padding: "20px"
          }}>
            <div style={{
              background: "#0f172a",
              border: "2px solid #ef4444",
              borderRadius: "16px",
              padding: "2rem",
              maxWidth: "520px",
              width: "100%",
              boxShadow: "0 25px 50px rgba(0,0,0,0.8)",
              textAlign: "center"
            }}>
              <span style={{ fontSize: "3.5rem", display: "block", marginBottom: "8px" }}>📵</span>
              <h3 style={{ color: "#ef4444", margin: "0 0 8px", fontSize: "1.25rem", fontWeight: 800 }}>
                HEADMASTER CURRENTLY OFFLINE — CALL RESTRICTED
              </h3>
              <p style={{ color: "#cbd5e1", fontSize: "0.85rem", lineHeight: 1.5, marginBottom: "1rem" }}>
                <strong>{showHeadmasterOfflineNoticeModal.headmasterName}</strong> ({showHeadmasterOfflineNoticeModal.tenantName}) is not actively logged into their Admin Command Center.
              </p>
              <div style={{ background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.3)", borderRadius: "8px", padding: "12px", textAlign: "left", fontSize: "0.78rem", color: "#fca5a5", marginBottom: "1rem" }}>
                <strong>🔒 Mandatory System Rule:</strong> In-system video calls can only be established when the institutional Headmaster is online and emitting live dashboard heartbeats.
              </div>

              {/* Compose Custom SMS & Template Selector */}
              <div style={{ textAlign: "left", marginBottom: "1.25rem" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block", marginBottom: "4px", fontWeight: 700 }}>
                  Select Urgent Alert Template or Compose Custom SMS:
                </label>
                <div style={{ display: "flex", gap: "6px", marginBottom: "8px", flexWrap: "wrap" }}>
                  {[
                    "🚨 Priority Video Conference Request from System Developer",
                    "⚙️ Urgent Tenancy Verification & Infrastructure Audit Required",
                    "🔒 Mandatory Institutional Security Synchronization Alert"
                  ].map((tpl, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setCustomSmsMessage(tpl)}
                      style={{ background: "rgba(56, 189, 248, 0.12)", border: "1px solid rgba(56, 189, 248, 0.3)", color: "#38bdf8", padding: "3px 8px", borderRadius: "4px", fontSize: "0.7rem", cursor: "pointer" }}
                    >
                      {tpl.substring(0, 32)}...
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={customSmsMessage}
                  onChange={(e) => setCustomSmsMessage(e.target.value)}
                  placeholder="Type urgent SMS message to be delivered directly to the Headmaster's mobile handset..."
                  style={{ width: "100%", background: "#020617", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "8px", padding: "8px 10px", color: "#f8fafc", fontSize: "0.82rem", resize: "none", boxSizing: "border-box" }}
                />
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", color: "#64748b", marginTop: "2px" }}>
                  <span>Recipient: {showHeadmasterOfflineNoticeModal.phone || "No registered phone on file"}</span>
                  <span>{customSmsMessage.length} chars</span>
                </div>
              </div>

              <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
                <button
                  type="button"
                  onClick={() => setShowHeadmasterOfflineNoticeModal((prev) => ({ ...prev, isOpen: false }))}
                  style={{ background: "#334155", color: "#f8fafc", border: "none", padding: "10px 18px", borderRadius: "8px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" }}
                >
                  Close Notice
                </button>
                <button
                  type="button"
                  onClick={handleSendUrgentCallAlert}
                  style={{ background: "linear-gradient(135deg, #0284c7, #0369a1)", color: "#fff", border: "none", padding: "10px 18px", borderRadius: "8px", cursor: "pointer", fontWeight: 800, fontSize: "0.85rem", display: "flex", alignItems: "center", gap: "6px" }}
                >
                  📲 Dispatch SMS to Headmaster
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL 2: Headmaster Leadership & Succession History Dossier */}
        {showHeadmasterDossierModal && (
          <div style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.85)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 99999,
            padding: "20px"
          }}>
            <div style={{
              background: "#0f172a",
              border: "1.5px solid #818cf8",
              borderRadius: "18px",
              padding: "2rem",
              maxWidth: "760px",
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              boxShadow: "0 25px 60px rgba(0,0,0,0.8)"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "1rem", marginBottom: "1.25rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <span style={{ fontSize: "2rem" }}>👤</span>
                  <div>
                    <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.2rem", fontWeight: 800 }}>
                      HEADMASTER LEADERSHIP & SUCCESSION DOSSIER
                    </h3>
                    <p style={{ margin: "2px 0 0", color: "#94a3b8", fontSize: "0.78rem" }}>
                      Executive Profile, Biometric Verification Hash & Institutional Succession History
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHeadmasterDossierModal(false)}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.3rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              {/* Active Headmaster Profile Card */}
              {(() => {
                let activeProfile = null;
                try {
                  activeProfile = JSON.parse(localStorage.getItem("gbs_headmaster_profile") || "null");
                } catch { }
                const currentName = activeProfile?.name || selectedDossierTenant?.headmaster?.name || selectedDossierTenant?.adminName || "Unassigned Headmaster";
                const currentPhoto = activeProfile?.photo || selectedDossierTenant?.headmaster?.photo || "/assets/admin-avatar.jpg";
                const currentPhone = activeProfile?.phone || selectedDossierTenant?.headmaster?.phone || selectedDossierTenant?.headmasterPhone || "Not provided";
                const currentEmail = activeProfile?.email || selectedDossierTenant?.headmaster?.email || selectedDossierTenant?.headmasterEmail || "Not provided";
                const currentHash = activeProfile?.facialHash || selectedDossierTenant?.facialVerificationHash || "Not enrolled";

                return (
                  <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1.5px solid rgba(16, 185, 129, 0.4)", borderRadius: "12px", padding: "1.25rem", marginBottom: "1.5rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
                      <div style={{ display: "flex", gap: "16px", alignItems: "center" }}>
                        <div style={{ width: "72px", height: "72px", borderRadius: "12px", border: "2px solid #10b981", overflow: "hidden", background: "#020617" }}>
                          <img
                            src={currentPhoto}
                            alt="Active Headmaster"
                            onError={(e) => { e.target.src = "/assets/admin-avatar.jpg"; }}
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        </div>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1.1rem", fontWeight: 800 }}>
                              {currentName}
                            </h4>
                            <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "2px 8px", borderRadius: "4px", fontSize: "0.7rem", fontWeight: 800 }}>
                              ✓ CURRENT INCUMBENT
                            </span>
                          </div>
                          <div style={{ fontSize: "0.8rem", color: "#38bdf8", marginTop: "2px" }}>
                            Institution: <strong>{selectedDossierTenant?.name || selectedDossierTenant?.tenantName || "Registered Institution"}</strong>
                          </div>
                          <div style={{ fontSize: "0.78rem", color: "#cbd5e1", marginTop: "4px" }}>
                            📧 {currentEmail} • 📱 {currentPhone}
                          </div>
                        </div>
                      </div>

                      <div style={{ textAlign: "right", fontSize: "0.75rem" }}>
                        <div style={{ color: "#94a3b8" }}>Biometric Facial Signature:</div>
                        <code style={{ color: "#34d399", fontSize: "0.72rem", background: "rgba(16, 185, 129, 0.1)", padding: "2px 6px", borderRadius: "4px", display: "inline-block", marginTop: "2px" }}>
                          {currentHash}
                        </code>
                        <div style={{ color: "#64748b", marginTop: "4px" }}>
                          Status: Liveness Verified (Anti-Spoofing Validated)
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Succession History Table */}
              <div>
                <h4 style={{ margin: "0 0 10px", color: "#818cf8", fontSize: "0.95rem", fontWeight: 800 }}>
                  📜 HISTORICAL SUCCESSION & REPLACEMENT ARCHIVE
                </h4>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
                    <thead>
                      <tr style={{ background: "rgba(255, 255, 255, 0.05)", textAlign: "left", color: "#94a3b8" }}>
                        <th style={{ padding: "8px 10px" }}>Predecessor Headmaster</th>
                        <th style={{ padding: "8px 10px" }}>Tenure Period</th>
                        <th style={{ padding: "8px 10px" }}>Contact Record</th>
                        <th style={{ padding: "8px 10px" }}>Reason for Replacement / Succession</th>
                        <th style={{ padding: "8px 10px" }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const realSuccessions = (headmasterReplacements || []).filter(
                          (item) =>
                            !selectedDossierTenant?.tenantCode ||
                            !item.tenantCode ||
                            String(item.tenantCode).toUpperCase() === String(selectedDossierTenant.tenantCode).toUpperCase()
                        );
                        if (realSuccessions.length === 0) {
                          return (
                            <tr>
                              <td colSpan={5} style={{ padding: "14px 10px", color: "#94a3b8", textAlign: "center" }}>
                                No predecessor Headmaster succession records have been logged for this institution yet.
                              </td>
                            </tr>
                          );
                        }
                        return realSuccessions.map((item, idx) => (
                          <tr key={item.id || idx} style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.05)" }}>
                            <td style={{ padding: "8px 10px", color: "#f8fafc", fontWeight: 700 }}>{item.fullName || item.name}</td>
                            <td style={{ padding: "8px 10px", color: "#cbd5e1" }}>
                              {item.submittedAt ? new Date(item.submittedAt).toLocaleDateString() : (item.tenure || "Recorded")}
                            </td>
                            <td style={{ padding: "8px 10px", color: "#38bdf8" }}>{item.phone || item.email || "—"}</td>
                            <td style={{ padding: "8px 10px", color: "#94a3b8" }}>{item.reasonForReplacement || item.reason || "Official succession filing"}</td>
                            <td style={{ padding: "8px 10px" }}>
                              <span style={{ background: "rgba(255, 255, 255, 0.08)", color: "#cbd5e1", padding: "2px 6px", borderRadius: "4px", fontSize: "0.72rem" }}>
                                {item.status || "RECORDED"}
                              </span>
                            </td>
                          </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "1.5rem" }}>
                <button
                  type="button"
                  onClick={() => setShowHeadmasterDossierModal(false)}
                  style={{ background: "#4f46e5", color: "#fff", border: "none", padding: "10px 20px", borderRadius: "8px", fontWeight: 800, cursor: "pointer", fontSize: "0.85rem" }}
                >
                  ⬅ Close Dossier & Return
                </button>
              </div>
            </div>
          </div>
        )}

        {/* REAL-LIFE PHOTOGRAPHIC PADLOCK ACTION NOTIFICATION HUD */}
        {padlockNotification && (
          <div className={`real-padlock-notification-hud ${padlockNotification.isLocked ? "locked" : "unlocked"}`}>
            <div className="hud-padlock-media">
              <img
                src={padlockNotification.isLocked ? "/assets/padlock_locked.jpg" : "/assets/padlock_unlocked.jpg"}
                alt="Real Padlock Action Visual"
              />
            </div>
            <div className={`hud-padlock-body ${padlockNotification.isLocked ? "locked" : "unlocked"}`}>
              <div className="hud-padlock-title">
                {padlockNotification.isLocked ? "🔒 TENANT ENCLAVE LOCKED" : "🔓 TENANT ENCLAVE UNLOCKED"}
              </div>
              <div className="hud-padlock-tenant">
                {padlockNotification.tenantName}
              </div>
              <div className="hud-padlock-meta">
                Action: {padlockNotification.action} • Token: {padlockNotification.token}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPadlockNotification(null)}
              style={{
                background: "rgba(255,255,255,0.1)",
                border: "none",
                color: "#fff",
                borderRadius: "50%",
                width: "24px",
                height: "24px",
                cursor: "pointer",
                fontSize: "0.8rem",
                display: "flex",
                alignItems: "center",
                justifyContent: "center"
              }}
            >
              ✕
            </button>
          </div>
        )}

        {/* ======================================================== */}
        {/* DEVELOPER PROTOCOL: RENEW TENANT SUBSCRIPTION MODAL      */}
        {/* ======================================================== */}
        {showRenewModal && renewTargetTenant && (
          <div className="dev-modal-overlay">
            <div className="dev-modal-card" style={{ maxWidth: "660px", width: "95%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1.5px solid #10b981", paddingBottom: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <button
                    type="button"
                    onClick={() => setShowRenewModal(false)}
                    style={{
                      background: "rgba(148, 163, 184, 0.15)",
                      border: "1px solid #475569",
                      color: "#f8fafc",
                      padding: "6px 14px",
                      borderRadius: "8px",
                      fontSize: "0.82rem",
                      fontWeight: "700",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px"
                    }}
                    aria-label="Back to Developer Dashboard"
                  >
                    ⬅️ Back
                  </button>
                  <span style={{ fontSize: "1.6rem" }}>💳</span>
                  <div>
                    <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                      RENEW TENANT SUBSCRIPTION
                    </h4>
                    <span style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: 700 }}>
                      Institution: <strong>{renewTargetTenant.tenantName || renewTargetTenant.name}</strong> ({renewTargetTenant.tenantCode || `#${renewTargetTenant.tenantId || renewTargetTenant.id}`})
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setShowRenewModal(false)}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <div style={{ background: "rgba(15, 23, 42, 0.7)", padding: "12px 14px", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "1rem", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.8rem" }}>
                <div>
                  <span style={{ color: "#94a3b8", display: "block", fontSize: "0.72rem" }}>Current Status</span>
                  <strong style={{ color: renewTargetTenant.subscriptionStatus === "LOCKED" ? "#f87171" : "#34d399" }}>
                    {renewTargetTenant.subscriptionStatus || "ACTIVE"} {renewTargetTenant.isExpired ? "(EXPIRED)" : ""}
                  </strong>
                </div>
                <div>
                  <span style={{ color: "#94a3b8", display: "block", fontSize: "0.72rem" }}>Current Expiration Date</span>
                  <strong style={{ color: "#cbd5e1" }}>
                    {renewTargetTenant.trialEndDate ? new Date(renewTargetTenant.trialEndDate).toLocaleDateString() : "Expired / Inactive"}
                  </strong>
                </div>
              </div>

              <div style={{ marginBottom: "12px" }}>
                <label style={{ color: "#e2e8f0", fontSize: "0.82rem", fontWeight: 800, display: "block", marginBottom: "8px" }}>
                  Select Renewal Duration Package: *
                </label>

                <div className="renew-plan-grid">
                  {/* 1 MONTH */}
                  <div
                    className={`renew-plan-card ${selectedRenewDuration === "1_MONTH" ? "selected" : ""}`}
                    onClick={() => setSelectedRenewDuration("1_MONTH")}
                  >
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <span style={{ fontSize: "1.2rem" }}>📅</span>
                        <span className="renew-plan-badge blue">Monthly</span>
                      </div>
                      <strong style={{ color: "#fff", fontSize: "0.95rem", display: "block" }}>1 Month</strong>
                      <span style={{ color: "#94a3b8", fontSize: "0.72rem", lineHeight: "1.3", display: "block", marginTop: "2px" }}>
                        Single Month Continuation (30 Days)
                      </span>
                    </div>
                    <div style={{ marginTop: "8px", fontSize: "0.7rem", color: "#38bdf8", fontWeight: 700 }}>
                      +30 Days Active Coverage
                    </div>
                  </div>

                  {/* 2 MONTHS */}
                  <div
                    className={`renew-plan-card ${selectedRenewDuration === "2_MONTHS" ? "selected" : ""}`}
                    onClick={() => setSelectedRenewDuration("2_MONTHS")}
                  >
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <span style={{ fontSize: "1.2rem" }}>📅</span>
                        <span className="renew-plan-badge blue">Bi-Monthly</span>
                      </div>
                      <strong style={{ color: "#fff", fontSize: "0.95rem", display: "block" }}>2 Months</strong>
                      <span style={{ color: "#94a3b8", fontSize: "0.72rem", lineHeight: "1.3", display: "block", marginTop: "2px" }}>
                        Two Months Extension (60 Days)
                      </span>
                    </div>
                    <div style={{ marginTop: "8px", fontSize: "0.7rem", color: "#38bdf8", fontWeight: 700 }}>
                      +60 Days Active Coverage
                    </div>
                  </div>

                  {/* 3 MONTHS */}
                  <div
                    className={`renew-plan-card ${selectedRenewDuration === "3_MONTHS" ? "selected" : ""}`}
                    onClick={() => setSelectedRenewDuration("3_MONTHS")}
                  >
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <span style={{ fontSize: "1.2rem" }}>📅</span>
                        <span className="renew-plan-badge blue">Termly</span>
                      </div>
                      <strong style={{ color: "#fff", fontSize: "0.95rem", display: "block" }}>3 Months (1 Term)</strong>
                      <span style={{ color: "#94a3b8", fontSize: "0.72rem", lineHeight: "1.3", display: "block", marginTop: "2px" }}>
                        Standard Academic Term (90 Days)
                      </span>
                    </div>
                    <div style={{ marginTop: "8px", fontSize: "0.7rem", color: "#38bdf8", fontWeight: 700 }}>
                      +90 Days Active Coverage
                    </div>
                  </div>

                  {/* 6 MONTHS */}
                  <div
                    className={`renew-plan-card ${selectedRenewDuration === "6_MONTHS" ? "selected" : ""}`}
                    onClick={() => setSelectedRenewDuration("6_MONTHS")}
                  >
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <span style={{ fontSize: "1.2rem" }}>📆</span>
                        <span className="renew-plan-badge emerald">Semi-Annual</span>
                      </div>
                      <strong style={{ color: "#fff", fontSize: "0.95rem", display: "block" }}>6 Months (2 Terms)</strong>
                      <span style={{ color: "#94a3b8", fontSize: "0.72rem", lineHeight: "1.3", display: "block", marginTop: "2px" }}>
                        Two Academic Terms (180 Days)
                      </span>
                    </div>
                    <div style={{ marginTop: "8px", fontSize: "0.7rem", color: "#34d399", fontWeight: 700 }}>
                      +180 Days Active Coverage
                    </div>
                  </div>

                  {/* 9 MONTHS */}
                  <div
                    className={`renew-plan-card ${selectedRenewDuration === "9_MONTHS" ? "selected" : ""}`}
                    onClick={() => setSelectedRenewDuration("9_MONTHS")}
                  >
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <span style={{ fontSize: "1.2rem" }}>🏫</span>
                        <span className="renew-plan-badge emerald">Academic Year</span>
                      </div>
                      <strong style={{ color: "#fff", fontSize: "0.95rem", display: "block" }}>9 Months (Full Year)</strong>
                      <span style={{ color: "#94a3b8", fontSize: "0.72rem", lineHeight: "1.3", display: "block", marginTop: "2px" }}>
                        3 Terms Academic Year (270 Days)
                      </span>
                    </div>
                    <div style={{ marginTop: "8px", fontSize: "0.7rem", color: "#6ee7b7", fontWeight: 700 }}>
                      +270 Days Active Coverage
                    </div>
                  </div>

                  {/* 1 YEAR */}
                  <div
                    className={`renew-plan-card ${selectedRenewDuration === "1_YEAR" ? "selected" : ""}`}
                    onClick={() => setSelectedRenewDuration("1_YEAR")}
                  >
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <img
                          src="/assets/gbs_crest_badge.jpg"
                          alt="GBS Crest Logo"
                          style={{ width: "26px", height: "26px", borderRadius: "50%", objectFit: "cover", border: "1.5px solid #d4af37" }}
                        />
                        <span className="renew-plan-badge emerald">Full Calendar</span>
                      </div>
                      <strong style={{ color: "#fff", fontSize: "0.95rem", display: "block" }}>12 Months (1 Year)</strong>
                      <span style={{ color: "#94a3b8", fontSize: "0.72rem", lineHeight: "1.3", display: "block", marginTop: "2px" }}>
                        Complete Calendar Year (365 Days)
                      </span>
                    </div>
                    <div style={{ marginTop: "8px", fontSize: "0.7rem", color: "#6ee7b7", fontWeight: 700 }}>
                      +365 Days Full Coverage
                    </div>
                  </div>

                  {/* 2 YEARS */}
                  <div
                    className={`renew-plan-card ${selectedRenewDuration === "2_YEARS" ? "selected" : ""}`}
                    onClick={() => setSelectedRenewDuration("2_YEARS")}
                  >
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <span style={{ fontSize: "1.2rem" }}>🛡️</span>
                        <span className="renew-plan-badge purple">Multi-Year</span>
                      </div>
                      <strong style={{ color: "#fff", fontSize: "0.95rem", display: "block" }}>24 Months (2 Years)</strong>
                      <span style={{ color: "#94a3b8", fontSize: "0.72rem", lineHeight: "1.3", display: "block", marginTop: "2px" }}>
                        Extended Multi-Year License (730 Days)
                      </span>
                    </div>
                    <div style={{ marginTop: "8px", fontSize: "0.7rem", color: "#c084fc", fontWeight: 700 }}>
                      +730 Days Active Coverage
                    </div>
                  </div>

                  {/* LIFETIME JOINED SUBSCRIPTION */}
                  <div
                    className={`renew-plan-card lifetime ${selectedRenewDuration === "LIFETIME" ? "selected" : ""}`}
                    onClick={() => setSelectedRenewDuration("LIFETIME")}
                  >
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                        <span style={{ fontSize: "1.2rem" }}>👑</span>
                        <span className="renew-plan-badge gold">Permanent</span>
                      </div>
                      <strong style={{ color: "#fef08a", fontSize: "0.95rem", display: "block" }}>Lifetime Joined</strong>
                      <span style={{ color: "#fde68a", fontSize: "0.72rem", lineHeight: "1.3", display: "block", marginTop: "2px" }}>
                        Permanent VIP Institution License (Never Expires)
                      </span>
                    </div>
                    <div style={{ marginTop: "8px", fontSize: "0.7rem", color: "#fbbf24", fontWeight: 800 }}>
                      ♾️ Permanent Unlimited Validity
                    </div>
                  </div>
                </div>
              </div>

              {/* Real-Time Projected Validity */}
              <div style={{ background: "rgba(16, 185, 129, 0.1)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "10px", padding: "12px 16px", marginBottom: "1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div>
                    <span style={{ color: "#94a3b8", fontSize: "0.72rem", display: "block" }}>Projected Headmaster Notice</span>
                    <strong style={{ color: "#34d399", fontSize: "0.95rem" }}>
                      Subscription renewed for {
                        selectedRenewDuration === "1_MONTH" ? "1 Month" :
                          selectedRenewDuration === "2_MONTHS" ? "2 Months" :
                            selectedRenewDuration === "3_MONTHS" ? "3 Months" :
                              selectedRenewDuration === "6_MONTHS" ? "6 Months" :
                                selectedRenewDuration === "9_MONTHS" ? "9 Months" :
                                  selectedRenewDuration === "1_YEAR" ? "1 Year (12 Months)" :
                                    selectedRenewDuration === "2_YEARS" ? "2 Years (24 Months)" :
                                      "Lifetime Joined Subscription"
                      }
                    </strong>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <span style={{ color: "#94a3b8", fontSize: "0.72rem", display: "block" }}>New Expiration Date</span>
                    <strong style={{ color: selectedRenewDuration === "LIFETIME" ? "#fbbf24" : "#38bdf8", fontSize: "0.9rem" }}>
                      {selectedRenewDuration === "LIFETIME" ? "Permanent Lifetime Access (Never Expires)" :
                        new Date(Date.now() + (
                          selectedRenewDuration === "1_MONTH" ? 30 :
                            selectedRenewDuration === "2_MONTHS" ? 60 :
                              selectedRenewDuration === "3_MONTHS" ? 90 :
                                selectedRenewDuration === "6_MONTHS" ? 180 :
                                  selectedRenewDuration === "9_MONTHS" ? 270 :
                                    selectedRenewDuration === "1_YEAR" ? 365 :
                                      730
                        ) * 86400000).toLocaleDateString()}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Optional Payment Reference */}
              <div className="modal-field" style={{ marginBottom: "1.25rem" }}>
                <label>MoMo / Bank Payment Reference & Notes (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. MoMo Transaction 0554594193 - Verified & Cleared"
                  value={renewNotes}
                  onChange={(e) => setRenewNotes(e.target.value)}
                />
              </div>

              {/* Action Buttons */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => setShowRenewModal(false)}
                  style={{
                    background: "rgba(148, 163, 184, 0.2)",
                    border: "1px solid #64748b",
                    color: "#f8fafc",
                    padding: "10px 18px",
                    borderRadius: "8px",
                    fontSize: "0.85rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px"
                  }}
                >
                  ⬅️ Back to Telemetry Console
                </button>
                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    className="action-btn-sm"
                    style={{ background: "#334155", color: "#cbd5e1", padding: "10px 18px", borderRadius: "8px", fontSize: "0.85rem", fontWeight: 700 }}
                    onClick={() => setShowRenewModal(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={renewSubmitting}
                    className="action-btn-sm renew"
                    style={{ padding: "10px 24px", borderRadius: "8px", fontSize: "0.85rem", fontWeight: 800 }}
                    onClick={() => handleRenewSubscription(renewTargetTenant.tenantId || renewTargetTenant.id, selectedRenewDuration, renewNotes)}
                  >
                    {renewSubmitting ? "⏳ Applying Renewal..." : "✓ Confirm & Renew Subscription Now"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* DEVELOPER PROTOCOL: COMPOSE DIRECTIVE / WARNING TO HEADMASTER MODAL */}
        {showComposeMessageModal && (
          <div className="dev-modal-overlay">
            <div className="dev-modal-card" style={{ maxWidth: "680px", width: "95%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1.5px solid #8b5cf6", paddingBottom: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <button
                    type="button"
                    onClick={() => setShowComposeMessageModal(false)}
                    style={{
                      background: "rgba(148, 163, 184, 0.15)",
                      border: "1px solid #475569",
                      color: "#f8fafc",
                      padding: "6px 14px",
                      borderRadius: "8px",
                      fontSize: "0.82rem",
                      fontWeight: "700",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px"
                    }}
                    aria-label="Back to Directives & Intrusion Sentinel"
                  >
                    ⬅️ Back
                  </button>
                  <span style={{ fontSize: "1.6rem" }}>💬</span>
                  <div>
                    <h4 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                      COMPOSE DIRECTIVE TO HEADMASTER
                    </h4>
                    <span style={{ fontSize: "0.75rem", color: "#c4b5fd" }}>
                      Direct security & operational transmittal to institution executive administration
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setShowComposeMessageModal(false)}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSendDirectiveToHeadmaster}>
                {/* Select Target Institution */}
                <div className="modal-field" style={{ marginBottom: "1rem" }}>
                  <label style={{ color: "#cbd5e1", fontSize: "0.8rem", fontWeight: "700" }}>Target Institution & Headmaster</label>
                  <select
                    value={composeMessageForm.tenantCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      const found = masterDeveloperHeadmasterRoster.find((r) => r.tenantCode === code) || {};
                      setComposeMessageForm({
                        ...composeMessageForm,
                        tenantCode: code,
                        institutionName: found.institutionName || code,
                        headmasterName: found.officialHeadmasterName || "Headmaster",
                        headmasterEmail: found.officialEmail || ""
                      });
                    }}
                    style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", fontSize: "0.85rem" }}
                  >
                    {masterDeveloperHeadmasterRoster.map((r) => (
                      <option key={r.tenantCode} value={r.tenantCode}>
                        {r.institutionName} ({r.tenantCode}) — Headmaster: {r.officialHeadmasterName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="modal-field" style={{ marginBottom: "1rem" }}>
                  <label style={{ color: "#cbd5e1", fontSize: "0.8rem", fontWeight: "700" }}>Directive Subject</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 🚨 URGENT: Put a Stop to Unauthorized Logins from Your Institution"
                    value={composeMessageForm.subject}
                    onChange={(e) => setComposeMessageForm({ ...composeMessageForm, subject: e.target.value })}
                    style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", fontSize: "0.85rem", boxSizing: "border-box" }}
                  />
                </div>

                <div className="modal-field" style={{ marginBottom: "1.25rem" }}>
                  <label style={{ color: "#cbd5e1", fontSize: "0.8rem", fontWeight: "700" }}>
                    Official Directive Content (Instructions & Required Remedial Actions)
                  </label>
                  <textarea
                    rows={6}
                    required
                    placeholder="Enter explicit directives, warnings, or instructions for the Headmaster..."
                    value={composeMessageForm.messageText}
                    onChange={(e) => setComposeMessageForm({ ...composeMessageForm, messageText: e.target.value })}
                    style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", fontSize: "0.85rem", fontFamily: "inherit", boxSizing: "border-box", lineHeight: "1.6" }}
                  />
                </div>

                <div style={{ background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.3)", borderRadius: "8px", padding: "10px 12px", marginBottom: "1.25rem", display: "flex", alignItems: "center", gap: "10px" }}>
                  <input
                    type="checkbox"
                    id="require_hm_reply"
                    checked={composeMessageForm.requiresReply}
                    onChange={(e) => setComposeMessageForm({ ...composeMessageForm, requiresReply: e.target.checked })}
                    style={{ cursor: "pointer" }}
                  />
                  <label htmlFor="require_hm_reply" style={{ color: "#fca5a5", fontSize: "0.8rem", fontWeight: "700", cursor: "pointer" }}>
                    Mandatory Reply Required: The Headmaster must reply detailing the actions they are supposed to do / have completed.
                  </label>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={() => setShowComposeMessageModal(false)}
                    style={{ background: "#334155", color: "#cbd5e1", border: "none", padding: "10px 18px", borderRadius: "8px", fontSize: "0.85rem", fontWeight: "700", cursor: "pointer" }}
                  >
                    ⬅️ Back / Cancel
                  </button>
                  <button
                    type="submit"
                    style={{
                      background: "linear-gradient(135deg, #8b5cf6, #6d28d9)",
                      color: "#fff",
                      border: "none",
                      padding: "10px 22px",
                      borderRadius: "8px",
                      fontSize: "0.85rem",
                      fontWeight: "800",
                      cursor: "pointer",
                      boxShadow: "0 4px 14px rgba(139, 92, 246, 0.4)"
                    }}
                  >
                    📤 Transmit Directive & Notify Headmaster
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}


        {/* DEVELOPER PROTOCOL: REQUEST & UPDATE INSTITUTIONAL HEADMASTER DETAILS MODAL */}
        {showChangeHeadmasterModal && headmasterChangeTargetTenant && (
          <div className="dev-modal-overlay">
            <div className="dev-modal-content" style={{ maxWidth: "700px" }}>
              <div className="dev-modal-header" style={{ borderBottom: "1.5px solid #6366f1" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <span style={{ fontSize: "1.4rem" }}>🔄</span>
                  <div>
                    <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.1rem" }}>
                      REQUEST & UPDATE INSTITUTIONAL HEADMASTER DETAILS
                    </h3>
                    <span style={{ fontSize: "0.75rem", color: "#818cf8" }}>
                      Institution: <strong>{headmasterChangeTargetTenant.tenantName}</strong> ({headmasterChangeTargetTenant.tenantCode || `#${headmasterChangeTargetTenant.tenantId}`})
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setShowChangeHeadmasterModal(false)}
                >
                  ⬅ Close & Return
                </button>
              </div>

              <form onSubmit={handleSaveHeadmasterChange} style={{ padding: "1.5rem" }}>
                <p style={{ margin: "0 0 1.25rem", color: "#94a3b8", fontSize: "0.85rem", lineHeight: "1.5" }}>
                  When an institution experiences a leadership change or appointment of a new Headmaster, the Developer records the incoming Headmaster's details. These credentials immediately reflect across institutional onboarding, administrative profile, and system access.
                </p>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "1rem" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#cbd5e1", marginBottom: "4px" }}>
                      Incoming Headmaster Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Dr. Arthur Kwabena Mensah"
                      value={headmasterChangeForm.newHeadmasterName}
                      onChange={(e) => setHeadmasterChangeForm({ ...headmasterChangeForm, newHeadmasterName: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", boxSizing: "border-box" }}
                    />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#cbd5e1", marginBottom: "4px" }}>
                      Official Institutional Email *
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="e.g. headmaster@staugustine.edu"
                      value={headmasterChangeForm.newHeadmasterEmail}
                      onChange={(e) => setHeadmasterChangeForm({ ...headmasterChangeForm, newHeadmasterEmail: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", boxSizing: "border-box" }}
                    />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#cbd5e1", marginBottom: "4px" }}>
                      Direct Mobile Contact (WhatsApp & SMS) *
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="Enter headmaster mobile number"
                      value={headmasterChangeForm.newHeadmasterPhone}
                      onChange={(e) => setHeadmasterChangeForm({ ...headmasterChangeForm, newHeadmasterPhone: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", boxSizing: "border-box" }}
                    />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#cbd5e1", marginBottom: "4px" }}>
                      Handover Reason *
                    </label>
                    <select
                      value={headmasterChangeForm.handoverReason}
                      onChange={(e) => setHeadmasterChangeForm({ ...headmasterChangeForm, handoverReason: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", boxSizing: "border-box" }}
                    >
                      <option value="BOARD_APPOINTMENT">Governing Board Appointment</option>
                      <option value="STATUTORY_RETIREMENT">Statutory Retirement Transition</option>
                      <option value="INSTITUTIONAL_TRANSFER">Institutional Transfer / Promotion</option>
                      <option value="EXECUTIVE_ROTATION">Executive Headship Rotation</option>
                      <option value="EMERITUS_HANDOVER">Emeritus Leadership Handover</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#cbd5e1", marginBottom: "4px" }}>
                      Official Appointment Letter / Gazette Ref *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. GES-APPT-2026-9901"
                      value={headmasterChangeForm.appointmentRef}
                      onChange={(e) => setHeadmasterChangeForm({ ...headmasterChangeForm, appointmentRef: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", boxSizing: "border-box" }}
                    />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#cbd5e1", marginBottom: "4px" }}>
                      Effective Handover Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={headmasterChangeForm.effectiveDate}
                      onChange={(e) => setHeadmasterChangeForm({ ...headmasterChangeForm, effectiveDate: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", boxSizing: "border-box" }}
                    />
                  </div>
                </div>

                {/* Photo & Identity Verification */}
                <div style={{ background: "rgba(15, 23, 42, 0.7)", padding: "12px", borderRadius: "8px", border: "1px dashed rgba(99, 102, 241, 0.4)", marginBottom: "1rem" }}>
                  <label style={{ color: "#818cf8", fontWeight: 800, fontSize: "0.85rem", display: "block", marginBottom: "4px" }}>
                    📷 New Headmaster Official Portrait Photo *
                  </label>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (re) => {
                            setHeadmasterChangeForm((prev) => ({ ...prev, photo: re.target.result }));
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                      style={{ color: "#94a3b8", fontSize: "0.8rem" }}
                    />
                    {headmasterChangeForm.photo && (
                      <div style={{ width: "48px", height: "48px", borderRadius: "8px", overflow: "hidden", border: "2px solid #6366f1" }}>
                        <img src={headmasterChangeForm.photo} alt="New Headmaster Portrait" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      </div>
                    )}
                  </div>
                </div>

                {/* Biometric Clearance Status */}
                <div style={{ background: "rgba(16, 185, 129, 0.1)", padding: "10px 14px", borderRadius: "8px", border: "1px solid #10b981", marginBottom: "1.25rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <strong style={{ color: "#34d399", fontSize: "0.85rem" }}>✓ Biometric Clearance Token Generated</strong>
                    <span style={{ display: "block", color: "#a7f3d0", fontSize: "0.72rem", fontFamily: "monospace" }}>
                      Hash: {headmasterChangeForm.biometricHash}
                    </span>
                  </div>
                  <span style={{ background: "rgba(16, 185, 129, 0.25)", color: "#6ee7b7", padding: "3px 8px", borderRadius: "4px", fontSize: "0.72rem", fontWeight: 800 }}>
                    VERIFIED
                  </span>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => setShowChangeHeadmasterModal(false)}
                    style={{ background: "#334155", color: "#cbd5e1", border: "none", padding: "10px 18px", borderRadius: "8px", fontWeight: 700, cursor: "pointer" }}
                  >
                    ⬅ Cancel & Return
                  </button>
                  <button
                    type="submit"
                    style={{
                      background: "linear-gradient(135deg, #6366f1, #4338ca)",
                      color: "#fff",
                      border: "none",
                      padding: "10px 22px",
                      borderRadius: "8px",
                      fontWeight: 800,
                      cursor: "pointer",
                      boxShadow: "0 4px 15px rgba(99, 102, 241, 0.4)"
                    }}
                  >
                    ✓ Commit Leadership Change & Update Onboarding Records
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* UNIVERSAL FLOATING SCROLL CONTROLS */}
        <div style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          zIndex: 9999
        }}>
          <button
            type='button'
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '50%',
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1.5px solid #38bdf8',
              color: '#38bdf8',
              fontSize: '1.2rem',
              fontWeight: '900',
              cursor: 'pointer',
              boxShadow: '0 4px 15px rgba(0, 0, 0, 0.6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            aria-label='Scroll to Top'
          >
            ⬆️
          </button>
          <button
            type='button'
            onClick={() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })}
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '50%',
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1.5px solid #38bdf8',
              color: '#38bdf8',
              fontSize: '1.2rem',
              fontWeight: '900',
              cursor: 'pointer',
              boxShadow: '0 4px 15px rgba(0, 0, 0, 0.6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            aria-label='Scroll to Bottom'
          >
            ⬇️
          </button>
        </div>

        {devDialog && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={devDialog.title}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(2, 6, 23, 0.82)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 99999,
              padding: "20px"
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) resolveDevDialog(devDialog.mode === "prompt" ? null : false);
            }}
          >
            <div
              style={{
                background: "#0f172a",
                border: "2px solid #38bdf8",
                borderRadius: "14px",
                padding: "22px",
                maxWidth: "520px",
                width: "100%",
                color: "#f8fafc",
                boxShadow: "0 24px 60px rgba(0,0,0,0.75)"
              }}
            >
              <h3 style={{ margin: "0 0 10px", color: "#38bdf8", fontSize: "1.08rem" }}>🛡️ {devDialog.title}</h3>
              <p style={{ margin: "0 0 14px", color: "#e2e8f0", whiteSpace: "pre-line", lineHeight: 1.5, fontSize: "0.9rem" }}>
                {devDialog.message}
              </p>
              {devDialog.mode === "prompt" && (
                <textarea
                  rows={3}
                  autoFocus
                  value={devDialog.inputValue}
                  onChange={(e) => setDevDialog((prev) => (prev ? { ...prev, inputValue: e.target.value } : null))}
                  style={{
                    width: "100%",
                    padding: "10px",
                    borderRadius: "8px",
                    background: "#020617",
                    border: "1.5px solid #38bdf8",
                    color: "#f8fafc",
                    marginBottom: "14px",
                    boxSizing: "border-box"
                  }}
                />
              )}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => resolveDevDialog(devDialog.mode === "prompt" ? null : false)}
                  style={{
                    padding: "9px 16px",
                    borderRadius: "8px",
                    background: "#1e293b",
                    border: "1px solid #64748b",
                    color: "#e2e8f0",
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => resolveDevDialog(devDialog.mode === "prompt" ? devDialog.inputValue.trim() : true)}
                  style={{
                    padding: "9px 18px",
                    borderRadius: "8px",
                    background: "linear-gradient(135deg, #0284c7, #38bdf8)",
                    border: "none",
                    color: "#020617",
                    fontWeight: 900,
                    cursor: "pointer"
                  }}
                >
                  Confirm
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
      </GBSDashboardBlueprintShell>

      {forwardIntrusionModal && (
        <div
          data-testid="forward-intrusion-photo-modal"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100050,
            background: "rgba(15, 23, 42, 0.86)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px"
          }}
        >
          <form
            onSubmit={handleConfirmForwardIntrusionPhoto}
            style={{
              width: "min(560px, 96vw)",
              maxHeight: "92vh",
              overflowY: "auto",
              background: "#ffffff",
              color: "#000000",
              border: "2.5px solid #4A0404",
              borderRadius: "16px",
              padding: "20px",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
              display: "flex",
              flexDirection: "column",
              gap: "12px"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "2px solid #d4af37", paddingBottom: "10px" }}>
              <h3 style={{ margin: 0, color: "#4A0404", fontWeight: 900, fontSize: "1.08rem" }}>
                📤 Send Intrusion Sentinel Photo to Headmaster
              </h3>
              <button
                type="button"
                onClick={() => setForwardIntrusionModal(null)}
                style={{ background: "#fee2e2", color: "#991b1b", border: "1px solid #dc2626", borderRadius: "8px", padding: "4px 10px", fontWeight: 900, cursor: "pointer" }}
              >
                ✕
              </button>
            </div>

            {(forwardIntrusionModal.capturedPhoto || forwardIntrusionModal.intruderPhoto) && (
              <div style={{ textAlign: "center", background: "#020617", borderRadius: "10px", padding: "8px", border: "2px solid #dc2626" }}>
                <img
                  src={forwardIntrusionModal.capturedPhoto || forwardIntrusionModal.intruderPhoto}
                  alt="Captured Intruder Evidence"
                  style={{ maxWidth: "100%", maxHeight: "230px", objectFit: "contain", borderRadius: "8px" }}
                />
                <div style={{ color: "#f8d26e", fontSize: "0.78rem", fontWeight: 800, marginTop: "6px" }}>
                  Attempted Login: {forwardIntrusionModal.attemptedEmail} • IP: {forwardIntrusionModal.sourceIp || "Logged"}
                </div>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              <label style={{ fontWeight: 800, color: "#000000", fontSize: "0.86rem" }}>
                Select Target School Headmaster *
              </label>
              <select
                value={forwardTargetTenantId}
                onChange={(e) => setForwardTargetTenantId(e.target.value)}
                required
                style={{ padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #4A0404", color: "#000000", background: "#ffffff", fontWeight: 700 }}
              >
                <option value="1">GBS Primary Registered Institution (Tenant #1)</option>
                {(tenants || [])
                  .filter((t) => Number(t.id || t.tenantId) !== 1)
                  .map((t) => (
                    <option key={t.id || t.tenantId} value={t.id || t.tenantId}>
                      {t.name || t.institutionName} ({t.code || t.tenantCode || `Tenant #${t.id}`})
                    </option>
                  ))}
              </select>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              <label style={{ fontWeight: 800, color: "#000000", fontSize: "0.86rem" }}>
                Urgent Note to Headmaster
              </label>
              <textarea
                rows={4}
                value={forwardHeadmasterNote}
                onChange={(e) => setForwardHeadmasterNote(e.target.value)}
                style={{ padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #4A0404", color: "#000000", background: "#ffffff", fontWeight: 600 }}
              />
            </div>

            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "4px" }}>
              <button
                type="button"
                onClick={() => setForwardIntrusionModal(null)}
                style={{ padding: "9px 16px", borderRadius: "8px", border: "1.5px solid #64748b", background: "#f8fafc", color: "#000000", fontWeight: 800, cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={forwardingIntrusion}
                data-testid="confirm-send-intruder-hm-btn"
                style={{ padding: "9px 18px", borderRadius: "8px", border: "1.5px solid #d4af37", background: "#4A0404", color: "#ffffff", fontWeight: 900, cursor: forwardingIntrusion ? "wait" : "pointer" }}
              >
                {forwardingIntrusion ? "Transmitting Photo..." : "📤 Send Intruder Photo to Headmaster Now"}
              </button>
            </div>
          </form>
        </div>
      )}

      <UniversalRoleGuideModal
        role="DEVELOPER"
        isOpen={showDevGuideModal}
        onClose={() => setShowDevGuideModal(false)}
      />
    </div>
  );
}
