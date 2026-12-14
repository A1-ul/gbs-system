import React, { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate, useLocation, useInRouterContext } from "react-router-dom";
import { getActiveSchoolName, getActiveSchoolLogo, syncSchoolBrandingFromServer } from "../../utils/schoolBranding";
import { getUserProfilePhoto, getRoleHeroBanner, getLocalFallbackAvatar } from "../../utils/userAvatars";
import {
  performSmartBack,
  parsePortalDashboardRoute,
  resolveModuleTitle,
  getInstitutionalPortalLabel,
  saveActiveScrollSnapshot,
  isDeveloperRoute
} from "../../utils/globalNavigationScrollManager";
import { setDashboardTheme } from "../../utils/dashboardTheme";
import apiClient from "../../api/client/apiClient";
import { getServerBaseUrl } from "../../api/client/apiConfig";
import GlobalLocaleSelector from "./GlobalLocaleSelector";
import BlueprintExecutiveOverviewDeck from "./BlueprintExecutiveOverviewDeck";
import OnlinePresencePillModal from "./OnlinePresencePillModal";
import PersonalisedLoginBackgroundModal from "./PersonalisedLoginBackgroundModal";

const BP_THEME_STORAGE_KEY = "gbs_bp_theme_mode";

function readInitialBpTheme() {
  try {
    const saved = localStorage.getItem(BP_THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch { }
  return "light";
}

function RouterAwareBackButton({ isDeveloper, onBack }) {
  const inRouter = useInRouterContext();
  if (!inRouter) {
    return (
      <button
        type="button"
        className="gbs-bp-util-btn"
        onClick={() => {
          if (typeof onBack === "function") onBack();
          else if (typeof window !== "undefined") window.history.back();
        }}
        aria-label="Go Back to Previous Page"
      >
        <span aria-hidden="true">←</span>
        <span>Back</span>
      </button>
    );
  }
  return <RouterBackInner isDeveloper={isDeveloper} onBack={onBack} />;
}

function RouterBackInner({ isDeveloper, onBack }) {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <button
      type="button"
      className="gbs-bp-util-btn"
      data-testid="gbs-bp-back-btn"
      onClick={() => {
        if (typeof onBack === "function") {
          onBack();
        } else if (isDeveloper) {
          navigate(-1);
        } else {
          performSmartBack(navigate, location);
        }
      }}
      aria-label="Return to previous page and restore scroll position"
    >
      <span aria-hidden="true">←</span>
      <span>Back</span>
    </button>
  );
}

function RouterPositionOfficeButton({ activePosition }) {
  const inRouter = useInRouterContext();
  if (!activePosition) return null;
  if (!inRouter) {
    return (
      <a
        href="/portal/position/dashboard"
        className="gbs-bp-util-btn gold"
        style={{ textDecoration: "none" }}
        aria-label={`Open Official Institutional Position Office: ${activePosition.title}`}
      >
        <span aria-hidden="true">🏛️</span>
        <span>Office: {activePosition.title}</span>
      </a>
    );
  }
  return <RouterPositionOfficeInner activePosition={activePosition} />;
}

function RouterPositionOfficeInner({ activePosition }) {
  const navigate = useNavigate();
  const location = useLocation();
  if (String(location.pathname || "").startsWith("/portal/position/")) {
    return null;
  }
  return (
    <button
      type="button"
      className="gbs-bp-util-btn gold"
      data-testid="gbs-my-position-office-btn"
      onClick={() => navigate("/portal/position/dashboard")}
      aria-label={`Open Official Institutional Position Office: ${activePosition.title}`}
    >
      <span aria-hidden="true">🏛️</span>
      <span>Office: {activePosition.title}</span>
    </button>
  );
}

const VOICE_TAB_SYNONYM_MAP = {
  fees: ["fee", "fees", "tuition", "billing", "invoice", "invoices", "debtor", "debtors", "payment", "payments", "arrears", "bursar", "finance", "ledger"],
  attendance: ["attendance", "present", "absent", "roll call", "roll-call", "mark attendance"],
  "staff-attendance": ["staff attendance", "teacher attendance", "clock in", "clock-in", "staff roll"],
  "exam-vetting": ["exam vetting", "vetting", "vet exam", "examination", "exams", "cbt", "assessment", "assessments", "test", "tests"],
  "lesson-plans": ["lesson plan", "lesson plans", "lesson note", "lesson notes", "syllabus", "curriculum", "scheme"],
  stationery: ["stationery", "requisition", "requisitions", "supplies", "chalk", "books"],
  library: ["library", "book", "books", "borrow", "reading"],
  clinic: ["clinic", "health", "medical", "sick", "nurse", "doctor", "infirmary", "dispensary", "triage", "consultation"],
  admissions: ["admission", "admissions", "enroll", "enrol", "enrolment", "applicant", "applicants", "intake", "new student"],
  timetable: ["timetable", "schedule", "calendar", "periods", "roster"],
  transport: ["transport", "bus", "buses", "route", "routes", "shuttle", "pickup", "drop off"],
  payroll: ["payroll", "salary", "salaries", "wages", "payslip", "compensation", "hr", "human resource", "leave"],
  grades: ["grade", "grades", "report card", "report cards", "transcript", "transcripts", "result", "results", "score", "scores"],
  visitors: ["visitor", "visitors", "front desk", "front-office", "front office", "circular", "circulars", "communication", "communications", "message", "messages", "announcement", "announcements"],
  users: ["user", "users", "account", "accounts", "directory", "staff directory", "student", "students", "parent", "parents"]
};

function resolveVoiceAutoTabMatch(menuItems, detail = {}) {
  if (!Array.isArray(menuItems) || menuItems.length === 0) return null;
  const targetTab = String(detail.tab || "").trim().toLowerCase();
  const keywords = Array.isArray(detail.tabKeywords)
    ? detail.tabKeywords.map((k) => String(k || "").trim().toLowerCase()).filter(Boolean)
    : [];
  const queryText = String(detail.queryText || "").trim().toLowerCase();
  const queryWords = queryText
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const canonicalKeyList = [
    ...keywords,
    ...(VOICE_TAB_SYNONYM_MAP[targetTab] || []),
    ...queryWords
  ];

  let bestItem = null;
  let bestScore = 0;

  for (const item of menuItems) {
    const idNorm = String(item.id || "").toLowerCase();
    const idCompact = idNorm.replace(/[^a-z0-9]/g, "");
    const targetCompact = targetTab.replace(/[^a-z0-9]/g, "");
    const labelNorm = String(item.label || "").toLowerCase();
    const descNorm = String(item.description || "").toLowerCase();
    const groupNorm = String(item.group || "").toLowerCase();
    const combined = `${idNorm} ${labelNorm} ${descNorm} ${groupNorm}`;

    let score = 0;
    if (targetTab && idNorm === targetTab) score += 120;
    else if (targetCompact && idCompact === targetCompact) score += 110;
    else if (targetTab && labelNorm === targetTab) score += 100;
    else if (targetTab && (idNorm.includes(targetTab) || labelNorm.includes(targetTab))) score += 65;

    for (const kw of keywords) {
      const kwCompact = kw.replace(/[^a-z0-9]/g, "");
      if (idNorm === kw || (kwCompact && idCompact === kwCompact)) score += 55;
      else if (idNorm.includes(kw)) score += 32;
      if (labelNorm.includes(kw)) score += 26;
      if (descNorm.includes(kw) || groupNorm.includes(kw)) score += 12;
    }

    for (const word of canonicalKeyList) {
      if (!word || word.length < 3) continue;
      if (idNorm.includes(word)) score += 14;
      if (labelNorm.includes(word)) score += 12;
      if (combined.includes(word)) score += 5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestScore >= 18 ? bestItem : null;
}

/**
 * GBSDashboardBlueprintShell — Unified 3-Color Left-Sidebar Blueprint Shell (v3.0)
 *
 * Implements the approved visual blueprint across ALL GBS dashboards:
 *  - Deep Royal Maroon (#4A0404) Left Navigation Sidebar with Gold Active Tab Pill
 *  - Crisp Pure White (#FFFFFF) Top Utility Header (Search Ctrl+K, ID Card, Guide, Alerts, Messages, Profile, Sign Out)
 *  - Role Hero Welcome Banner with verified local real-life role photography & Gold Date/Time Pill
 *  - 4-Column Crisp White KPI Stat Cards Row
 *  - Organized Active Section Workspace with Zero-Hidden-Text contrast protection & Zero-Shake stability
 *  - Deep Maroon & Royal Gold Footer Bar with Language Selector (Developer strictly locked to English LTR)
 *
 * Rules honored:
 *  - Zero native HTML tooltip attributes (strictly accessible aria-label only)
 *  - Official Digital Membership ID Card button strictly hidden on Developer Dashboard
 *  - Developer Control Center preserves data-gbs-developer-portal="true" & Standard English LTR
 */
export default function GBSDashboardBlueprintShell(props) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return <GBSDashboardBlueprintShellRouterBridge {...props} />;
  }
  return <GBSDashboardBlueprintShellCore {...props} routerNavigate={null} routerLocation={null} />;
}

function GBSDashboardBlueprintShellRouterBridge(props) {
  const navigate = useNavigate();
  const location = useLocation();
  return <GBSDashboardBlueprintShellCore {...props} routerNavigate={navigate} routerLocation={location} />;
}

function GBSDashboardBlueprintShellCore({
  role = "ADMIN",
  roleLabel = "Headmaster / Principal",
  isDeveloper = false,
  currentUser = null,
  schoolNameOverride = null,
  schoolLogoOverride = null,
  brandSubtitle = "INTELLIGENCE TALKS TO WISDOM",
  heroSubtitle = null,
  heroMotto = "INTELLIGENCE TALKS TO WISDOM",
  heroPhotoOverride = null,
  heroRightSlot = null,
  showHero = true,
  kpis = [],
  menuItems = [],
  activeTab = "",
  onSelectTab = null,
  onBack = null,
  searchPlaceholder = "Search menus, students, staff, reports...",
  searchValue = "",
  onSearchChange = null,
  notificationCount = 0,
  messageCount = 0,
  onNotificationsClick = null,
  onMessagesClick = null,
  onOpenOperatingGuide = null,
  onOpenIdCard = null,
  onProfileClick = null,
  onLogout = null,
  topNoticeBanner = null,
  extraTopActions = null,
  extraHeaderBanner = null,
  sectionActions = null,
  showSectionHeader = true,
  enableDedicatedModulePages = true,
  showExecutiveDeck = true,
  blueprintOverview = null,
  onOverviewClick = null,
  testId = "gbs-blueprint-dashboard",
  routerNavigate = null,
  routerLocation = null,
  children
}) {
  const routeInfo = useMemo(() => {
    if (!routerLocation) {
      return { isPortalDashboard: false, isModulePage: false, role: null, moduleId: null, baseDashboardPath: null };
    }
    if (isDeveloper) {
      const cleanPath = String(routerLocation.pathname || "").replace(/\/+$/, "");
      const devMatch = cleanPath.match(
        /^(\/developer-control-center\/dashboard|\/developer\/dashboard|\/developer\/control-center)(?:\/(.+))?$/i
      );
      const params = new URLSearchParams(routerLocation.search || "");
      const legacyFull = params.get("full") === "1" || params.get("fullpage") === "1";
      const legacyTab = params.get("tab") || null;
      let rawMod = null;
      if (devMatch && devMatch[2]) {
        try {
          rawMod = decodeURIComponent(devMatch[2]);
        } catch {
          rawMod = devMatch[2];
        }
      }
      const moduleId = rawMod || (legacyFull && legacyTab ? legacyTab : null);
      return {
        isPortalDashboard: Boolean(devMatch),
        isDeveloper: true,
        role: "developer",
        moduleId,
        isModulePage: Boolean(devMatch && moduleId),
        baseDashboardPath: devMatch ? devMatch[1] : "/developer-control-center/dashboard"
      };
    }
    return parsePortalDashboardRoute(routerLocation.pathname, routerLocation.search);
  }, [isDeveloper, routerLocation]);

  // Dedicated New Page Mode: clicking any tab on institutional dashboards OR Developer Control Center
  // opens that module cleanly as its own dedicated page at y=0 with ← Back, Switch Module, and Dashboard Overview.
  const isDedicatedModulePage = Boolean(enableDedicatedModulePages && routeInfo?.isPortalDashboard && routeInfo?.isModulePage);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [switchMenuOpen, setSwitchMenuOpen] = useState(false);
  const [bpTheme, setBpTheme] = useState(() => readInitialBpTheme());
  const [menuFilter, setMenuFilter] = useState("");
  const [localSearch, setLocalSearch] = useState(searchValue || "");
  const [nowDate, setNowDate] = useState(() => new Date());
  const switchMenuRef = useRef(null);
  const [liveSchoolName, setLiveSchoolName] = useState(() =>
    isDeveloper
      ? "GBS SCHOOL MANAGEMENT SYSTEM"
      : schoolNameOverride || getActiveSchoolName({ isDeveloperContext: false })
  );
  const [liveSchoolLogo, setLiveSchoolLogo] = useState(() =>
    isDeveloper
      ? (schoolLogoOverride || "/assets/gbs_crest_badge.jpg")
      : (schoolLogoOverride || getActiveSchoolLogo({ isDeveloperContext: false }) || "/assets/gbs_crest_badge.jpg")
  );
  const [avatarSrc, setAvatarSrc] = useState(() => getUserProfilePhoto(currentUser, role));
  const [showLoginBgStudio, setShowLoginBgStudio] = useState(false);
  const [liveAssignedPosition, setLiveAssignedPosition] = useState(() => {
    if (isDeveloper) return null;
    if (currentUser?.activePosition) return currentUser.activePosition;
    if (Array.isArray(currentUser?.assignedPositions) && currentUser.assignedPositions.length > 0) {
      return currentUser.assignedPositions[0];
    }
    return null;
  });
  const searchInputRef = useRef(null);

  // Sync live Headmaster/Chancellor-assigned institutional position for non-developer users
  useEffect(() => {
    if (isDeveloper || typeof window === "undefined") return undefined;
    const token = localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token");
    if (!token) return undefined;
    let mounted = true;
    apiClient
      .get("/positions/my-office")
      .then((res) => {
        if (!mounted) return;
        const activePos = res?.data?.data?.activePosition || res?.data?.data?.assignedPositions?.[0] || null;
        setLiveAssignedPosition(activePos);
      })
      .catch(() => { });
    return () => {
      mounted = false;
    };
  }, [isDeveloper, currentUser?.email]);

  // Activate Blueprint Anti-Shake, Times New Roman & Light/Dark Theme on body while mounted
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    document.body.classList.add("gbs-blueprint-active");
    document.body.classList.toggle("gbs-bp-dark-mode", bpTheme === "dark");
    document.documentElement.setAttribute("data-gbs-theme", bpTheme);
    return () => {
      document.body.classList.remove("gbs-blueprint-active");
      document.body.classList.remove("gbs-bp-dark-mode");
    };
  }, [bpTheme]);

  // Suppress duplicate top controller bar while Blueprint Shell renders the unified Dedicated Module Page Header
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    document.body.classList.toggle("gbs-bp-owns-module-bar", isDedicatedModulePage);
    return () => {
      document.body.classList.remove("gbs-bp-owns-module-bar");
    };
  }, [isDedicatedModulePage]);

  // Close Switch Module dropdown cleanly on outside click or Escape
  useEffect(() => {
    if (!switchMenuOpen) return undefined;
    const handleOutside = (e) => {
      if (switchMenuRef.current && !switchMenuRef.current.contains(e.target)) {
        setSwitchMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setSwitchMenuOpen(false);
    };
    document.addEventListener("pointerdown", handleOutside, true);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("pointerdown", handleOutside, true);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [switchMenuOpen]);

  const applyBpTheme = (next) => {
    const resolved = next === "dark" ? "dark" : "light";
    setBpTheme(resolved);
    try {
      localStorage.setItem(BP_THEME_STORAGE_KEY, resolved);
      setDashboardTheme(resolved === "dark" ? "navy" : "light");
    } catch { }
  };

  const handleToggleBpTheme = () => {
    applyBpTheme(bpTheme === "dark" ? "light" : "dark");
  };

  const handleToggleFullscreen = () => {
    if (typeof document === "undefined") return;
    try {
      if (!document.fullscreenElement && document.documentElement?.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => { });
      } else if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => { });
      }
    } catch { }
  };

  // Keep live date/time pill ticking smoothly every second (tabular-nums prevents any width jitter)
  useEffect(() => {
    const timer = setInterval(() => setNowDate(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Sync live authenticated user's HD profile photo across devices from backend
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const token = isDeveloper
      ? (localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token"))
      : (localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token"));
    if (!token) return undefined;
    let active = true;
    apiClient
      .get("/profile/login-background")
      .then((res) => {
        if (!active) return;
        const preview = res?.data?.data?.previewUrl;
        if (preview) {
          const absUrl = preview.startsWith("http") || preview.startsWith("data:")
            ? preview
            : `${getServerBaseUrl()}${preview}`;
          setAvatarSrc(absUrl);
        }
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, [isDeveloper, currentUser?.email, currentUser?.tenantId]);

  // Sync live institutional school branding from backend so Headmaster/Chancellor school name updates appear everywhere automatically
  useEffect(() => {
    if (isDeveloper || typeof window === "undefined") return undefined;
    const token = localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token");
    if (!token) return undefined;
    syncSchoolBrandingFromServer().catch(() => { });
    return undefined;
  }, [isDeveloper, currentUser?.tenantId, currentUser?.email]);

  // Keep school branding & user real photo synchronized across tabs/updates
  useEffect(() => {
    const syncBranding = () => {
      if (isDeveloper) {
        setLiveSchoolName("GBS SCHOOL MANAGEMENT SYSTEM");
      } else {
        setLiveSchoolName(schoolNameOverride || getActiveSchoolName({ isDeveloper: false, user: currentUser }));
      }
      setLiveSchoolLogo(
        isDeveloper
          ? (schoolLogoOverride || "/assets/gbs_crest_badge.jpg")
          : (schoolLogoOverride || getActiveSchoolLogo(currentUser) || "/assets/gbs_crest_badge.jpg")
      );
      setAvatarSrc(getUserProfilePhoto(currentUser, role));
    };
    syncBranding();
    window.addEventListener("gbs_school_branding_updated", syncBranding);
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("gbs_user_avatar_changed", syncBranding);
    window.addEventListener("gbs_avatar_rotated", syncBranding);
    window.addEventListener("storage", syncBranding);
    return () => {
      window.removeEventListener("gbs_school_branding_updated", syncBranding);
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("gbs_user_avatar_changed", syncBranding);
      window.removeEventListener("gbs_avatar_rotated", syncBranding);
      window.removeEventListener("storage", syncBranding);
    };
  }, [isDeveloper, schoolNameOverride, schoolLogoOverride, currentUser, role]);

  // Ctrl+K / Cmd+K quick search shortcut
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || "").toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape" && mobileDrawerOpen) {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawerOpen]);

  // Allow Operating Guide AI Voice Assistant to switch tabs live while narrating
  useEffect(() => {
    const handleGuideTabSwitch = (e) => {
      const targetTab = e?.detail?.tab || e?.detail?.tabId;
      if (targetTab && typeof onSelectTab === "function") {
        const exists = menuItems.some((item) => item.id === targetTab);
        if (exists) {
          onSelectTab(targetTab);
          setMobileDrawerOpen(false);
        }
      }
    };
    window.addEventListener("gbs_guide_switch_tab", handleGuideTabSwitch);
    return () => window.removeEventListener("gbs_guide_switch_tab", handleGuideTabSwitch);
  }, [menuItems, onSelectTab]);

  // Allow "Hey GBS" AI Voice Assistant to automatically open matching institutional tabs (STRICTLY EXCLUDING Developer Portal)
  const applyVoiceAutoTabSelection = useMemo(() => {
    return (detail) => {
      if (!detail) return false;
      const currentPath =
        routerLocation?.pathname ||
        (typeof window !== "undefined" ? window.location.pathname : "");
      if (isDeveloper || isDeveloperRoute(currentPath)) {
        return false;
      }

      const targetTab = String(detail.tab || "").trim().toLowerCase();
      if (targetTab === "overview" || targetTab === "dashboard-overview") {
        const overviewItem = menuItems.find(
          (m) => String(m.id || "").toLowerCase() === "overview" || String(m.label || "").toLowerCase() === "overview"
        );
        if (overviewItem && typeof onSelectTab === "function") {
          onSelectTab(overviewItem.id);
        } else if (typeof onOverviewClick === "function") {
          onOverviewClick();
        } else if (routerNavigate && routeInfo?.baseDashboardPath) {
          routerNavigate(routeInfo.baseDashboardPath);
        }
        setMobileDrawerOpen(false);
        setSwitchMenuOpen(false);
        try {
          window.__gbsLastVoiceOpenedTab = "overview";
          window.scrollTo({ top: 0, behavior: "smooth" });
          window.dispatchEvent(new CustomEvent("gbs_voice_tab_opened", { detail: { tabId: "overview", label: "Overview" } }));
        } catch { }
        return true;
      }

      const match = resolveVoiceAutoTabMatch(menuItems, detail);
      if (match && typeof onSelectTab === "function") {
        onSelectTab(match.id);
        setMobileDrawerOpen(false);
        setSwitchMenuOpen(false);
        try {
          window.__gbsLastVoiceOpenedTab = match.id;
          window.scrollTo({ top: 0, behavior: "smooth" });
          window.dispatchEvent(
            new CustomEvent("gbs_voice_tab_opened", {
              detail: { tabId: match.id, label: match.label, queryText: detail.queryText || "" }
            })
          );
        } catch { }
        return true;
      }
      return false;
    };
  }, [isDeveloper, menuItems, onOverviewClick, onSelectTab, routeInfo?.baseDashboardPath, routerLocation?.pathname, routerNavigate]);

  useEffect(() => {
    const onVoiceAutoTab = (ev) => {
      applyVoiceAutoTabSelection(ev?.detail);
    };
    window.addEventListener("gbs_voice_auto_open_tab", onVoiceAutoTab);
    return () => window.removeEventListener("gbs_voice_auto_open_tab", onVoiceAutoTab);
  }, [applyVoiceAutoTabSelection]);

  useEffect(() => {
    const currentPath =
      routerLocation?.pathname ||
      (typeof window !== "undefined" ? window.location.pathname : "");
    if (isDeveloper || isDeveloperRoute(currentPath)) return undefined;
    try {
      const rawPending = sessionStorage.getItem("gbs_pending_voice_tab");
      if (!rawPending) return undefined;
      const pending = JSON.parse(rawPending);
      if (!pending || Date.now() - Number(pending.createdAt || 0) > 25000) {
        sessionStorage.removeItem("gbs_pending_voice_tab");
        return undefined;
      }
      if (Array.isArray(menuItems) && menuItems.length > 0) {
        const timer = setTimeout(() => {
          const opened = applyVoiceAutoTabSelection(pending);
          if (opened) {
            try {
              sessionStorage.removeItem("gbs_pending_voice_tab");
            } catch { }
          }
        }, 120);
        return () => clearTimeout(timer);
      }
    } catch { }
    return undefined;
  }, [isDeveloper, menuItems, routerLocation?.pathname, applyVoiceAutoTabSelection]);

  useEffect(() => {
    if (typeof searchValue === "string" && searchValue !== localSearch) {
      setLocalSearch(searchValue);
    }
  }, [searchValue]);

  const resolvedUserName = useMemo(() => {
    let fallbackStored = null;
    try {
      if (typeof window !== "undefined") {
        fallbackStored = isDeveloper
          ? JSON.parse(localStorage.getItem("gbs_developer") || "null")
          : JSON.parse(localStorage.getItem("gbs_user") || "null");
      }
    } catch { }
    const src = currentUser && Object.keys(currentUser).length > 0 ? currentUser : (fallbackStored || {});
    const parts = [
      src?.firstName || fallbackStored?.firstName || "",
      src?.middleName || src?.otherNames || fallbackStored?.middleName || "",
      src?.lastName || fallbackStored?.lastName || ""
    ]
      .map((s) => String(s || "").trim())
      .filter(Boolean);
    const assembled = parts.join(" ").trim();
    const explicitFull = String(
      src?.fullName ||
      src?.name ||
      fallbackStored?.fullName ||
      fallbackStored?.name ||
      ""
    )
      .replace(/\s*\(System Developer\)\s*$/i, "")
      .trim();

    if (isDeveloper) {
      if (assembled && assembled.toLowerCase().includes("kubi")) return assembled;
      if (explicitFull && explicitFull.toLowerCase().includes("kubi")) return explicitFull;
      return "Gabriel Osei-Appiah Kubi";
    }
    return assembled || explicitFull || src?.email || roleLabel;
  }, [currentUser, isDeveloper, roleLabel]);

  const formattedDate = useMemo(() => {
    try {
      return nowDate.toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      });
    } catch {
      return nowDate.toDateString();
    }
  }, [nowDate]);

  const formattedTime = useMemo(() => {
    try {
      return nowDate.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      });
    } catch {
      return "";
    }
  }, [nowDate]);

  const filteredMenuItems = useMemo(() => {
    const q = String(menuFilter || "").trim().toLowerCase();
    if (!q) return menuItems;
    return menuItems.filter((item) => {
      const text = `${item.label || ""} ${item.group || ""} ${item.description || ""} ${item.id || ""}`.toLowerCase();
      return text.includes(q);
    });
  }, [menuItems, menuFilter]);

  // Group sidebar menu items neatly if groups are provided
  const groupedMenu = useMemo(() => {
    const groups = [];
    const seen = new Map();
    for (const item of filteredMenuItems) {
      const grpName = item.group || "";
      if (!seen.has(grpName)) {
        const entry = { name: grpName, items: [] };
        seen.set(grpName, entry);
        groups.push(entry);
      }
      seen.get(grpName).items.push(item);
    }
    return groups;
  }, [filteredMenuItems]);

  const activeItem = useMemo(
    () => menuItems.find((item) => item.id === activeTab) || menuItems[0] || null,
    [menuItems, activeTab]
  );

  const heroBannerSrc = heroPhotoOverride || getRoleHeroBanner(role);
  const fallbackAvatar = getLocalFallbackAvatar(role);

  const handleMenuToggle = () => {
    if (typeof window !== "undefined" && window.innerWidth <= 960) {
      setMobileDrawerOpen((prev) => !prev);
    } else {
      setSidebarCollapsed((prev) => !prev);
    }
  };

  const handleTabSelect = (tabId) => {
    if (typeof onSelectTab === "function") {
      onSelectTab(tabId);
    }
    setMobileDrawerOpen(false);
    setSwitchMenuOpen(false);
  };

  const handleSearchInput = (e) => {
    const val = e.target.value;
    setLocalSearch(val);
    if (typeof onSearchChange === "function") {
      onSearchChange(val);
    } else {
      setMenuFilter(val);
    }
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === "Enter" && filteredMenuItems.length > 0 && !onSearchChange) {
      handleTabSelect(filteredMenuItems[0].id);
    }
  };

  const handleDedicatedBack = () => {
    setSwitchMenuOpen(false);
    if (typeof onBack === "function") {
      onBack();
      return;
    }
    if (routerNavigate && routerLocation) {
      performSmartBack(routerNavigate, routerLocation, routeInfo?.baseDashboardPath || null);
    } else if (typeof window !== "undefined") {
      window.history.back();
    }
  };

  const handleGoToDashboardOverview = () => {
    setSwitchMenuOpen(false);
    if (typeof onOverviewClick === "function") {
      onOverviewClick();
      return;
    }
    saveActiveScrollSnapshot();
    if (routerNavigate && routeInfo?.baseDashboardPath) {
      routerNavigate(routeInfo.baseDashboardPath);
    }
  };

  if (isDedicatedModulePage) {
    const portalLabel = isDeveloper
      ? "Developer Control Center • LIVE_PRODUCTION"
      : getInstitutionalPortalLabel(routeInfo?.role || role || "");
    const dedicatedTitle = activeItem?.label || resolveModuleTitle(routeInfo?.moduleId || activeTab);
    const dedicatedIcon = activeItem?.icon || "📄";

    return (
      <div
        className="gbs-bp-shell gbs-bp-dedicated-module-page"
        data-gbs-theme={bpTheme}
        data-testid={testId}
        data-gbs-dedicated-module-page="true"
        data-gbs-active-module={routeInfo?.moduleId || activeTab}
        {...(isDeveloper ? { "data-gbs-developer-portal": "true" } : {})}
      >
        <div className="gbs-bp-main-col gbs-bp-dedicated-main-col">
          {/* UNIFIED ROYAL MAROON & GOLD DEDICATED NEW PAGE HEADER BAR */}
          <header
            className="gbs-bp-dedicated-header"
            data-testid="gbs-dedicated-module-page-header"
            aria-label={`${dedicatedTitle} dedicated module page`}
          >
            <div className="gbs-bp-dedicated-header-left">
              <button
                type="button"
                className="gbs-bp-dedicated-back-btn"
                data-testid="module-page-back-btn"
                onClick={handleDedicatedBack}
                aria-label="Return to previous dashboard page and restore scroll position"
              >
                <span aria-hidden="true">←</span>
                <span>Back</span>
              </button>

              <img
                src={liveSchoolLogo}
                alt="Institution Crest"
                className="gbs-bp-dedicated-crest"
                data-no-preview="true"
                onError={(e) => {
                  e.currentTarget.src = "/assets/gbs_crest_badge.jpg";
                }}
              />

              <div className="gbs-bp-dedicated-title-group">
                <div className="gbs-bp-dedicated-kicker">
                  {String(liveSchoolName || "OFFICIAL INSTITUTION").toUpperCase()} • {portalLabel} • INTELLIGENCE TALKS TO WISDOM
                </div>
                <h1 className="gbs-bp-dedicated-title" data-testid="module-page-title">
                  <span aria-hidden="true">{dedicatedIcon}</span>
                  <span>{dedicatedTitle}</span>
                </h1>
              </div>
            </div>

            <div className="gbs-bp-dedicated-header-right">
              {Array.isArray(menuItems) && menuItems.length > 0 && (
                <div className="gbs-bp-switch-wrap" ref={switchMenuRef}>
                  <button
                    type="button"
                    className="gbs-bp-dedicated-action-btn"
                    data-testid="gbs-switch-module-btn"
                    aria-haspopup="menu"
                    aria-expanded={switchMenuOpen}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSwitchMenuOpen((o) => !o);
                    }}
                  >
                    <span aria-hidden="true">☰</span>
                    <span>Switch Module {switchMenuOpen ? "▴" : "▾"}</span>
                  </button>
                  {switchMenuOpen && (
                    <div
                      className="gbs-bp-switch-menu gbs-bp-switch-menu-right"
                      role="menu"
                      data-testid="gbs-switch-module-menu"
                      onMouseDown={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {groupedMenu.map((group) => (
                        <React.Fragment key={group.name || "_dedicated_switch_grp"}>
                          {group.name && <div className="gbs-bp-switch-group">{group.name}</div>}
                          {group.items.map((item) => {
                            const isCur = item.id === activeTab;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                role="menuitem"
                                className={`gbs-bp-switch-item ${isCur ? "active" : ""}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleTabSelect(item.id);
                                }}
                              >
                                <span>
                                  {item.icon ? `${item.icon} ` : ""}
                                  {item.label}
                                </span>
                                {isCur && <span style={{ fontSize: "0.72rem", color: "#f8d26e" }}>● ACTIVE</span>}
                              </button>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                className="gbs-bp-dedicated-action-btn gold-outline"
                data-testid="module-page-overview-btn"
                onClick={handleGoToDashboardOverview}
                aria-label="Go to Dashboard Overview"
              >
                <span aria-hidden="true">🏠</span>
                <span>Dashboard Overview</span>
              </button>

              <GlobalLocaleSelector compact variant="topbar" />

              <button
                type="button"
                className="gbs-bp-dedicated-action-btn"
                data-testid="gbs-theme-toggle-btn"
                onClick={handleToggleBpTheme}
                aria-label={bpTheme === "dark" ? "Switch to White Light Theme" : "Switch to Dark Theme"}
              >
                <span aria-hidden="true">{bpTheme === "dark" ? "☀️" : "🌙"}</span>
                <span>{bpTheme === "dark" ? "White Theme" : "Dark Theme"}</span>
              </button>

              {!isDeveloper && typeof onOpenIdCard === "function" && (
                <button
                  type="button"
                  className="gbs-bp-dedicated-action-btn"
                  onClick={onOpenIdCard}
                  aria-label="Open Official Digital ID Card"
                >
                  <span aria-hidden="true">🪪</span>
                  <span>My ID Card</span>
                </button>
              )}

              {typeof onLogout === "function" && (
                <button
                  type="button"
                  className="gbs-bp-dedicated-action-btn danger"
                  onClick={onLogout}
                  aria-label="Sign Out"
                >
                  <span aria-hidden="true">🚪</span>
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          </header>

          {/* DEDICATED MODULE PAGE WORKSPACE — STARTS IMMEDIATELY AT TOP (y = 0) */}
          <main className="gbs-bp-content gbs-bp-dedicated-content">
            {/* Keep real-time call listeners & urgent notices mounted while static overview strips stay hidden */}
            {topNoticeBanner && (
              <div className="gbs-bp-dedicated-live-listeners">
                {topNoticeBanner}
              </div>
            )}

            {sectionActions && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
                {sectionActions}
              </div>
            )}

            <div className={`gbs-bp-workspace gbs-bp-dedicated-workspace ${bpTheme === "dark" ? "gbs-bp-dark-surface" : "gbs-bp-light-surface"}`}>
              {children}
            </div>

            <div className="gbs-bp-dedicated-bottom-bar">
              <button
                type="button"
                className="gbs-bp-btn-outline"
                data-testid="module-page-bottom-back-btn"
                onClick={handleDedicatedBack}
              >
                <span aria-hidden="true">←</span>
                <span>Return to Previous Page</span>
              </button>
              <button
                type="button"
                className="gbs-bp-btn-primary"
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              >
                <span aria-hidden="true">⬆️</span>
                <span>Back to Top</span>
              </button>
            </div>
          </main>

          <footer className="gbs-bp-footer">
            <div>
              <strong>© 2026 {isDeveloper ? "GBS School Management System" : liveSchoolName}</strong>
              {" • All Rights Reserved"}
            </div>
            <div className="gbs-bp-footer-motto">&ldquo;INTELLIGENCE TALKS TO WISDOM&rdquo;</div>
            <div className="gbs-bp-footer-links">
              <span>www.gbs-system.onrender.com</span>
              <span>•</span>
              <span>Privacy</span>
              <span>•</span>
              <span>Terms</span>
              <span>•</span>
              <span>Support</span>
              <span className="gbs-bp-footer-online">● Online</span>
              <GlobalLocaleSelector compact />
            </div>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div
      className="gbs-bp-shell"
      data-gbs-theme={bpTheme}
      data-testid={testId}
      data-gbs-developer-portal={isDeveloper ? "true" : undefined}
    >
      {/* Mobile Drawer Backdrop */}
      <div
        className={`gbs-bp-mobile-backdrop ${mobileDrawerOpen ? "open" : ""}`}
        onClick={() => setMobileDrawerOpen(false)}
        aria-hidden="true"
      />

      {/* LEFT DEEP ROYAL MAROON NAVIGATION SIDEBAR */}
      <aside
        className={`gbs-bp-sidebar ${sidebarCollapsed ? "collapsed" : ""} ${mobileDrawerOpen ? "mobile-open" : ""}`}
        aria-label={`${roleLabel} navigation menu`}
      >
        <div className="gbs-bp-brand">
          <div className="gbs-bp-crest-wrap">
            <img
              src={liveSchoolLogo}
              alt="Institution Crest"
              className="gbs-bp-crest-img"
              data-no-preview="true"
              onError={(e) => {
                e.currentTarget.src = "/assets/gbs_crest_badge.jpg";
              }}
            />
          </div>
          <div className="gbs-bp-brand-name">{liveSchoolName}</div>
          <div className="gbs-bp-brand-motto">{brandSubtitle}</div>
        </div>

        {menuItems.length > 8 && (
          <div className="gbs-bp-nav-search-wrap">
            <input
              type="search"
              className="gbs-bp-nav-search"
              placeholder="Filter menu sections..."
              aria-label="Filter menu sections"
              value={menuFilter}
              onChange={(e) => setMenuFilter(e.target.value)}
            />
          </div>
        )}

        <nav className="gbs-bp-nav" aria-label="Dashboard sections">
          {groupedMenu.map((group) => (
            <React.Fragment key={group.name || "_default"}>
              {group.name && <div className="gbs-bp-nav-group-label">{group.name}</div>}
              {group.items.map((item) => {
                const isActive = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-bp-tab-id={item.id}
                    className={`gbs-bp-nav-item ${isActive ? "active" : ""}`}
                    onClick={() => handleTabSelect(item.id)}
                    aria-current={isActive ? "page" : undefined}
                  >
                    <span className="gbs-bp-nav-icon" aria-hidden="true">
                      {item.icon || "•"}
                    </span>
                    <span className="gbs-bp-nav-label">{item.label}</span>
                    {item.badge !== undefined && item.badge !== null && item.badge !== "" && Number(item.badge) !== 0 && (
                      <span className="gbs-bp-nav-badge">{item.badge}</span>
                    )}
                    <span className="gbs-bp-nav-chevron" aria-hidden="true">›</span>
                  </button>
                );
              })}
            </React.Fragment>
          ))}
          {filteredMenuItems.length === 0 && (
            <div style={{ padding: "14px 10px", fontSize: "0.9rem", color: "#fde68a", textAlign: "center" }}>
              No matching section found.
            </div>
          )}
        </nav>

        <div className="gbs-bp-sidebar-controls" role="group" aria-label="System Display Controls">
          <div className="gbs-bp-sidebar-controls-title">System Controls</div>
          <button
            type="button"
            className={`gbs-bp-theme-switch-row ${bpTheme === "light" ? "is-on" : ""}`}
            onClick={() => applyBpTheme("light")}
            aria-pressed={bpTheme === "light"}
          >
            <span className="gbs-bp-theme-switch-label">
              <span aria-hidden="true">☀️</span>
              <span>Light Mode</span>
            </span>
            <span className={`gbs-bp-toggle-track ${bpTheme === "light" ? "on" : ""}`} aria-hidden="true">
              <span className="gbs-bp-toggle-thumb" />
            </span>
          </button>
          <button
            type="button"
            className={`gbs-bp-theme-switch-row ${bpTheme === "dark" ? "is-on" : ""}`}
            onClick={() => applyBpTheme("dark")}
            aria-pressed={bpTheme === "dark"}
          >
            <span className="gbs-bp-theme-switch-label">
              <span aria-hidden="true">🌙</span>
              <span>Dark Mode</span>
            </span>
            <span className={`gbs-bp-toggle-track ${bpTheme === "dark" ? "on" : ""}`} aria-hidden="true">
              <span className="gbs-bp-toggle-thumb" />
            </span>
          </button>
        </div>

        <div className="gbs-bp-sidebar-footer">
          <div className="gbs-bp-powered-box">
            <div className="gbs-bp-powered-top">Powered by</div>
            <div className="gbs-bp-powered-brand">GBS School Management System</div>
            <div className="gbs-bp-powered-url">www.gbs-system.onrender.com</div>
          </div>
        </div>
      </aside>

      {/* RIGHT MAIN WORKSPACE COLUMN */}
      <div className="gbs-bp-main-col">
        {/* Optional System Walkthrough / Live Class Alert Strip */}
        {extraHeaderBanner}

        {/* CRISP WHITE TOP UTILITY HEADER BAR */}
        <header className="gbs-bp-topbar">
          <div className="gbs-bp-topbar-left">
            <button
              type="button"
              className="gbs-bp-menu-toggle"
              onClick={handleMenuToggle}
              aria-label="Toggle navigation menu"
            >
              ☰
            </button>

            <RouterAwareBackButton isDeveloper={isDeveloper} onBack={onBack} />

            {Array.isArray(menuItems) && menuItems.length > 0 && (
              <div className="gbs-bp-switch-wrap" ref={switchMenuRef}>
                <button
                  type="button"
                  className="gbs-bp-util-btn"
                  data-testid="gbs-switch-module-btn"
                  aria-haspopup="menu"
                  aria-expanded={switchMenuOpen}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSwitchMenuOpen((o) => !o);
                  }}
                >
                  <span aria-hidden="true">🔀</span>
                  <span>Switch Module {switchMenuOpen ? "▴" : "▾"}</span>
                </button>
                {switchMenuOpen && (
                  <div
                    className="gbs-bp-switch-menu"
                    role="menu"
                    data-testid="gbs-switch-module-menu"
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    {groupedMenu.map((group) => (
                      <React.Fragment key={group.name || "_switch_grp"}>
                        {group.name && <div className="gbs-bp-switch-group">{group.name}</div>}
                        {group.items.map((item) => {
                          const isCur = item.id === activeTab;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="menuitem"
                              className={`gbs-bp-switch-item ${isCur ? "active" : ""}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTabSelect(item.id);
                              }}
                            >
                              <span>
                                {item.icon ? `${item.icon} ` : ""}
                                {item.label}
                              </span>
                              {isCur && <span style={{ fontSize: "0.72rem", color: "#f8d26e" }}>● ACTIVE</span>}
                            </button>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="gbs-bp-search-wrap">
              <span className="gbs-bp-search-icon" aria-hidden="true">🔍</span>
              <input
                ref={searchInputRef}
                type="search"
                className="gbs-bp-search-input"
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                value={localSearch}
                onChange={handleSearchInput}
                onKeyDown={handleSearchKeyDown}
              />
              <span className="gbs-bp-search-kbd">Ctrl + K</span>
            </div>
          </div>

          <div className="gbs-bp-topbar-right">
            <div className="gbs-bp-topbar-datetime" aria-label="Current Date and Time">
              <span>📅 {formattedDate}</span>
              {formattedTime && (
                <>
                  <span className="gbs-bp-datetime-sep">|</span>
                  <span>🕒 {formattedTime}</span>
                </>
              )}
            </div>

            <GlobalLocaleSelector compact variant="topbar" />

            <button
              type="button"
              className="gbs-bp-util-btn"
              data-testid="gbs-theme-toggle-btn"
              onClick={handleToggleBpTheme}
              aria-label={bpTheme === "dark" ? "Switch to White Light Theme" : "Switch to Dark Theme"}
            >
              <span aria-hidden="true">{bpTheme === "dark" ? "☀️" : "🌙"}</span>
              <span>{bpTheme === "dark" ? "Light Mode" : "Dark Mode"}</span>
            </button>

            <button
              type="button"
              className="gbs-bp-util-btn gbs-bp-fullscreen-btn"
              onClick={handleToggleFullscreen}
              aria-label="Toggle Fullscreen View"
            >
              <span aria-hidden="true">⛶</span>
            </button>

            {extraTopActions}

            {!isDeveloper && liveAssignedPosition && (
              <RouterPositionOfficeButton activePosition={liveAssignedPosition} />
            )}

            {!isDeveloper && typeof onOpenIdCard === "function" && (
              <button
                type="button"
                className="gbs-bp-util-btn gold"
                onClick={onOpenIdCard}
                aria-label="Open Official Digital ID Card"
              >
                <span aria-hidden="true">🪪</span>
                <span>My ID Card</span>
              </button>
            )}

            <button
              type="button"
              className="gbs-bp-util-btn"
              data-testid="gbs-open-login-bg-studio-btn"
              onClick={() => setShowLoginBgStudio(true)}
              aria-label="Manage Personalised HD Login Background and Profile Photograph"
            >
              <span aria-hidden="true">🖼️</span>
              <span>Login Photo</span>
            </button>

            {typeof onOpenOperatingGuide === "function" && (
              <button
                type="button"
                className="gbs-bp-util-btn"
                onClick={onOpenOperatingGuide}
                aria-label="Open Interactive Operating Guide"
              >
                <span aria-hidden="true">📖</span>
                <span>Operating Guide</span>
              </button>
            )}

            <OnlinePresencePillModal isDeveloper={isDeveloper} />

            {typeof onNotificationsClick === "function" && (
              <button
                type="button"
                className="gbs-bp-util-btn"
                onClick={onNotificationsClick}
                aria-label="View Notifications"
              >
                <span aria-hidden="true">🔔</span>
                {Number(notificationCount) > 0 && (
                  <span className="gbs-bp-notif-count">
                    {notificationCount > 99 ? "99+" : notificationCount}
                  </span>
                )}
              </button>
            )}

            {typeof onMessagesClick === "function" && (
              <button
                type="button"
                className="gbs-bp-util-btn"
                onClick={onMessagesClick}
                aria-label="Open Messages and Calls"
              >
                <span aria-hidden="true">✉️</span>
                {Number(messageCount) > 0 && (
                  <span className="gbs-bp-notif-count">
                    {messageCount > 99 ? "99+" : messageCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              className="gbs-bp-profile-chip"
              onClick={() => {
                if (typeof onProfileClick === "function") onProfileClick();
                else setShowLoginBgStudio(true);
              }}
              aria-label={`Signed in as ${resolvedUserName}, ${roleLabel}`}
            >
              <span className="gbs-bp-profile-avatar-wrap">
                <img
                  src={avatarSrc}
                  alt={resolvedUserName}
                  className="gbs-bp-profile-avatar"
                  data-no-preview="true"
                  onError={(e) => {
                    e.currentTarget.src = fallbackAvatar;
                  }}
                />
                <span className="gbs-bp-online-dot" aria-hidden="true" />
              </span>
              <span className="gbs-bp-profile-meta">
                <span className="gbs-bp-profile-name">{resolvedUserName}</span>
                <span className="gbs-bp-profile-role">{roleLabel}</span>
              </span>
            </button>

            {typeof onLogout === "function" && (
              <button
                type="button"
                className="gbs-bp-util-btn danger"
                onClick={() => {
                  try { window.dispatchEvent(new Event("gbs_presence_signout")); } catch { }
                  onLogout();
                }}
                aria-label="Sign Out"
              >
                <span aria-hidden="true">🚪</span>
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </header>

        {/* MAIN SCROLLING CONTENT AREA */}
        <main className="gbs-bp-content">
          {/* Live Ongoing Alerts / Important Notices Slot (e.g., Headmaster Ongoing Online Class Alert) */}
          {topNoticeBanner}

          {/* ROLE HERO WELCOME BANNER WITH VERIFIED REAL PHOTOGRAPH */}
          {showHero && (
            <section className="gbs-bp-hero" aria-label="Dashboard welcome overview">
              <img
                src={heroBannerSrc}
                alt={`${roleLabel} campus view`}
                className="gbs-bp-hero-photo"
                data-no-preview="true"
                onError={(e) => {
                  e.currentTarget.src = fallbackAvatar;
                }}
              />
              <div className="gbs-bp-hero-scrim" aria-hidden="true" />

              <div className="gbs-bp-hero-left">
                <h1 className="gbs-bp-hero-title" data-testid="dashboard-welcome-heading">
                  <span className="gbs-bp-hero-welcome-label">Welcome Back,</span>{" "}
                  <span className="gbs-bp-hero-welcome-name" data-gbs-no-translate="true">
                    {resolvedUserName}
                  </span>
                </h1>
                <p className="gbs-bp-hero-subtitle">
                  {heroSubtitle || `${liveSchoolName} — ${roleLabel}`}
                </p>
                <div className="gbs-bp-hero-date-pill">
                  <span>📅 {formattedDate}</span>
                  {formattedTime && (
                    <>
                      <span>|</span>
                      <span>🕒 {formattedTime}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="gbs-bp-hero-right">
                <div className="gbs-bp-hero-motto">{heroMotto}</div>
                {heroRightSlot}
              </div>
            </section>
          )}

          {/* 4-COLUMN EXECUTIVE BLUEPRINT KPI STAT CARDS (MEDALLION + METRIC + GOLDEN SPARKLINE BARS) */}
          {Array.isArray(kpis) && kpis.length > 0 && (
            <section className="gbs-bp-kpi-grid" aria-label="Key metrics">
              {kpis.map((kpi, idx) => (
                <button
                  key={kpi.id || `${kpi.label}_${idx}`}
                  type="button"
                  className="gbs-bp-kpi-card"
                  onClick={() => {
                    if (typeof kpi.onClick === "function") {
                      kpi.onClick();
                    } else if (kpi.targetTab) {
                      handleTabSelect(kpi.targetTab);
                    }
                  }}
                >
                  <div className="gbs-bp-kpi-top-row">
                    <div
                      className={`gbs-bp-kpi-icon ${idx % 2 === 0 ? "medallion-maroon" : "medallion-gold"}`}
                      aria-hidden="true"
                    >
                      {kpi.icon || "📊"}
                    </div>
                    <div className="gbs-bp-kpi-body">
                      <div className="gbs-bp-kpi-label">{kpi.label}</div>
                      <div className="gbs-bp-kpi-value-row">
                        <span className="gbs-bp-kpi-value">{kpi.value ?? 0}</span>
                      </div>
                    </div>
                  </div>
                  <div className="gbs-bp-kpi-footer-row">
                    <span className="gbs-bp-kpi-trend">
                      {kpi.trend || kpi.meta || "Live verified"}
                    </span>
                    <svg
                      className="gbs-bp-kpi-sparkline"
                      viewBox="0 0 46 28"
                      width="46"
                      height="28"
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id={`gbsKpiBar_${idx}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={idx % 2 === 0 ? "#F59E0B" : "#D97706"} />
                          <stop offset="100%" stopColor={idx % 2 === 0 ? "#7F1D1D" : "#FDE68A"} />
                        </linearGradient>
                      </defs>
                      <rect x="2" y="20" width="5" height="8" rx="1.5" fill={`url(#gbsKpiBar_${idx})`} opacity="0.45" />
                      <rect x="10" y="17" width="5" height="11" rx="1.5" fill={`url(#gbsKpiBar_${idx})`} opacity="0.58" />
                      <rect x="18" y="14" width="5" height="14" rx="1.5" fill={`url(#gbsKpiBar_${idx})`} opacity="0.72" />
                      <rect x="26" y="10" width="5" height="18" rx="1.5" fill={`url(#gbsKpiBar_${idx})`} opacity="0.84" />
                      <rect x="34" y="6" width="5" height="22" rx="1.5" fill={`url(#gbsKpiBar_${idx})`} opacity="0.94" />
                      <rect x="41" y="2" width="5" height="26" rx="1.5" fill={`url(#gbsKpiBar_${idx})`} />
                    </svg>
                  </div>
                </button>
              ))}
            </section>
          )}

          {/* STAGE 2 EXECUTIVE BLUEPRINT COMMAND DECK (ANALYTICS, QUICK ACTIONS, SYSTEM STATUS, ACTIVITIES, CALENDAR, NOTIFICATIONS) */}
          {showExecutiveDeck && (
            <BlueprintExecutiveOverviewDeck
              role={role}
              roleLabel={roleLabel}
              isDeveloper={isDeveloper}
              kpis={kpis}
              menuItems={menuItems}
              notificationCount={notificationCount}
              messageCount={messageCount}
              onSelectTab={handleTabSelect}
              onNotificationsClick={onNotificationsClick}
              onMessagesClick={onMessagesClick}
              blueprintOverview={blueprintOverview}
              nowDate={nowDate}
            />
          )}

          {/* ACTIVE SECTION HEADER */}
          {showSectionHeader && activeItem && (
            <div className="gbs-bp-section-head">
              <div>
                <h2 className="gbs-bp-section-title">
                  <span aria-hidden="true">{activeItem.icon || "📌"}</span>
                  <span>{activeItem.label}</span>
                </h2>
                {activeItem.description && (
                  <p className="gbs-bp-section-desc">{activeItem.description}</p>
                )}
              </div>
              {sectionActions && (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  {sectionActions}
                </div>
              )}
            </div>
          )}

          {/* ACTIVE TAB WORKSPACE CONTENT */}
          <div className={`gbs-bp-workspace ${bpTheme === "dark" ? "gbs-bp-dark-surface" : "gbs-bp-light-surface"}`}>
            {children}
          </div>
        </main>

        {/* MAROON & ROYAL GOLD FOOTER BAR */}
        <footer className="gbs-bp-footer">
          <div>
            <strong>© 2026 {isDeveloper ? "GBS School Management System" : liveSchoolName}</strong>
            {" • All Rights Reserved"}
          </div>
          <div className="gbs-bp-footer-motto">&ldquo;INTELLIGENCE TALKS TO WISDOM&rdquo;</div>
          <div className="gbs-bp-footer-links">
            <span>www.gbs-system.onrender.com</span>
            <span>•</span>
            <span>Privacy</span>
            <span>•</span>
            <span>Terms</span>
            <span>•</span>
            <span>Support</span>
            <span className="gbs-bp-footer-online">● Online</span>
            <GlobalLocaleSelector compact />
          </div>
        </footer>
      </div>

      <PersonalisedLoginBackgroundModal
        isOpen={showLoginBgStudio}
        onClose={() => setShowLoginBgStudio(false)}
        currentUser={currentUser}
        role={role}
        isDeveloper={isDeveloper}
      />
    </div>
  );
}
