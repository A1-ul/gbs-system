import React, { useState, useEffect, useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { login } from "../api/auth.api";
import { getServerBaseUrl } from "../../../api/client/apiConfig";
import { syncSystemModeFlags, clearWorkspaceMutableKeys } from "../../../utils/tokenStorage";
import { copyTextSafely } from "../../../utils/safeWindow";
import { useDynamicLoginBackground } from "../../../hooks/useDynamicLoginBackground";
import GlobalLocaleSelector from "../../../components/common/GlobalLocaleSelector";
import CartoonRoleVideoHubModal from "../../../components/common/CartoonRoleVideoHubModal";
import MobileAppPushHubModal from "../../../components/common/MobileAppPushHubModal";
import "./MainLoginPage.css";

const ROLE_GROUPS = [
  {
    groupLabel: "Leadership & Administration",
    roles: [
      {
        id: "ADMIN",
        label: "Administrator / Headmaster",
        shortName: "Headmaster",
        portalName: "Headmaster Executive Dashboard",
        desc: "School Approvals, Oversight & Governance",
        directPath: "/login/admin",
        signupPath: "/signup/institution"
      },
      {
        id: "SECRETARY",
        label: "Secretary / Front Office Desk",
        shortName: "Secretary",
        portalName: "Secretary Front-Office Workspace",
        desc: "Reception, Official Letters, Circulars & Appointments",
        directPath: "/login/secretary",
        signupPath: "/signup/secretary"
      },
      {
        id: "POSITION",
        label: "Appointed Position Office",
        shortName: "Position Office",
        portalName: "Institutional Position Office",
        desc: "Asst. Headmaster, Vice Chancellor, HOD & Dean",
        directPath: "/login?role=POSITION",
        signupPath: "/signup/staff"
      }
    ]
  },
  {
    groupLabel: "Teaching & Learning",
    roles: [
      {
        id: "TEACHER",
        label: "Teacher / Lecturer",
        shortName: "Teacher",
        portalName: "Teacher Academic Suite",
        desc: "Classes, Attendance, Lesson Plans & Exam Grading",
        directPath: "/login/teacher",
        signupPath: "/signup/teacher"
      },
      {
        id: "STUDENT",
        label: "Student",
        shortName: "Student",
        portalName: "Student Learning Portal",
        desc: "Courses, Assignments, Online Exams & Report Cards",
        directPath: "/login/student",
        signupPath: "/signup/student"
      },
      {
        id: "PARENT",
        label: "Parent / Guardian",
        shortName: "Parent",
        portalName: "Parent & Guardian Portal",
        desc: "Ward Attendance, Grades, School Fees & Safety Alerts",
        directPath: "/login/parent",
        signupPath: "/signup/parent"
      }
    ]
  },
  {
    groupLabel: "Finance, HR & Operations",
    roles: [
      {
        id: "ACCOUNTANT",
        label: "Accountant / Bursar",
        shortName: "Accountant",
        portalName: "Finance & Treasury Workspace",
        desc: "School Fees, Invoices, Payroll & Audit Ledger",
        directPath: "/login/accountant",
        signupPath: "/signup/accountant"
      },
      {
        id: "HR",
        label: "Human Resources (HR)",
        shortName: "HR Director",
        portalName: "Human Resources Workspace",
        desc: "Staff Registry, Leave Approvals & Contracts",
        directPath: "/login/hr",
        signupPath: "/signup/hr"
      },
      {
        id: "STAFF",
        label: "Operations & Campus Staff",
        shortName: "Staff",
        portalName: "Campus Operations Portal",
        desc: "Gate Security, Transport, Inventory & Maintenance",
        directPath: "/login/staff",
        signupPath: "/signup/staff"
      }
    ]
  },
  {
    groupLabel: "Health & Alumni Community",
    roles: [
      {
        id: "CLINIC_DOCTOR",
        label: "School Clinic — Doctor",
        shortName: "Clinic Doctor",
        portalName: "School Clinic Medical Portal",
        desc: "Medical Consultations, Diagnoses & Referrals",
        directPath: "/login/clinic_doctor",
        signupPath: "/signup/clinic_doctor"
      },
      {
        id: "CLINIC_NURSE",
        label: "School Clinic — Nurse",
        shortName: "Clinic Nurse",
        portalName: "School Clinic Sickbay Portal",
        desc: "Patient Triage, Vitals, Sickbay & First Aid",
        directPath: "/login/clinic_nurse",
        signupPath: "/signup/clinic_nurse"
      },
      {
        id: "ALUMNI",
        label: "Alumni Network",
        shortName: "Alumni",
        portalName: "Alumni & Convocation Portal",
        desc: "Official Transcripts, Chapters & Mentorship",
        directPath: "/login/alumni",
        signupPath: "/signup/alumni"
      }
    ]
  }
];

const ROLES = ROLE_GROUPS.flatMap((group) => group.roles);

const ROLE_CREDENTIALS = {
  ADMIN: { email: "admin@gbs.com", password: "Admin123!" },
  TEACHER: { email: "teacher@gbs.com", password: "Teacher123!" },
  SECRETARY: { email: "secretary@gbs.com", password: "Secretary123!" },
  STUDENT: { email: "student@gbs.com", password: "Student123!" },
  PARENT: { email: "parent@gbs.com", password: "Parent123!" },
  ACCOUNTANT: { email: "accountant@gbs.com", password: "Accountant123!" },
  STAFF: { email: "staff@gbs.com", password: "Staff123!" },
  HR: { email: "hr@gbs.com", password: "Hr123!" },
  CLINIC_DOCTOR: { email: "doctor@gbs.com", password: "Doctor123!" },
  CLINIC_NURSE: { email: "nurse@gbs.com", password: "Nurse123!" },
  ALUMNI: { email: "alumni@gbs.com", password: "Alumni123!" },
  POSITION: { email: "admin@gbs.com", password: "Admin123!" }
};

const REMEMBER_PREF_KEY = "gbs_remembered_login_pref";

function readRememberedPreference() {
  try {
    const raw = localStorage.getItem(REMEMBER_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed;
  } catch { }
  return null;
}

export default function MainLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const initialPref = useMemo(() => readRememberedPreference(), []);

  const [loginMode, setLoginMode] = useState(() => {
    try {
      return localStorage.getItem("gbs_system_mode") || "LIVE_PRODUCTION";
    } catch {
      return "LIVE_PRODUCTION";
    }
  });

  const [selectedRole, setSelectedRole] = useState(() => {
    const savedRole = String(initialPref?.role || "").toUpperCase();
    return ROLES.some((r) => r.id === savedRole) ? savedRole : "ADMIN";
  });
  const [email, setEmail] = useState(() => (initialPref?.rememberMe && initialPref?.email ? String(initialPref.email) : ""));
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(() => (initialPref ? Boolean(initialPref.rememberMe) : true));
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Utility & Action Modals
  const [showCreateAccountModal, setShowCreateAccountModal] = useState(false);
  const [showDirectPortalsModal, setShowDirectPortalsModal] = useState(false);
  const [showMobileInstallModal, setShowMobileInstallModal] = useState(false);
  const [showVideoHubModal, setShowVideoHubModal] = useState(false);
  const [videoHubRole, setVideoHubRole] = useState("MASTER");

  // Realtime System Health & Network Info
  const [systemChecks, setSystemChecks] = useState({
    apiGateway: true,
    postgresDb: true,
    postgresRole: "CHECKING"
  });
  const [publicInstitutions, setPublicInstitutions] = useState([]);
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [disambigTenantCode, setDisambigTenantCode] = useState("");
  const [mobileLanUrl, setMobileLanUrl] = useState("");
  const [copiedLanUrl, setCopiedLanUrl] = useState(false);

  // Online Admission Application Modal State
  const [showAdmissionModal, setShowAdmissionModal] = useState(false);
  const [admissionSubmitting, setAdmissionSubmitting] = useState(false);
  const [admissionSubmitted, setAdmissionSubmitted] = useState(false);
  const [submittedAppDetails, setSubmittedAppDetails] = useState(null);
  const [admissionError, setAdmissionError] = useState(null);

  const [admissionForm, setAdmissionForm] = useState({
    studentFirstName: "",
    studentLastName: "",
    dateOfBirth: "2018-05-14",
    gender: "MALE",
    targetGradeLevel: 1,
    targetClassTier: "Primary 1 (Lower Primary)",
    previousSchool: "",
    previousGpa: "",
    guardianName: "",
    guardianPhone: "",
    guardianEmail: "",
    guardianRelationship: "FATHER",
    residentialAddress: "",
    residencyType: "DAY_STUDENT",
    academicTrack: "STEM & BILINGUAL",
    notes: ""
  });

  const activeRoleMeta = useMemo(() => {
    return ROLES.find((r) => r.id === selectedRole) || ROLES[0];
  }, [selectedRole]);

  const {
    backgroundSrc: dynamicBgSrc,
    fallbackImage: mainFallbackBg,
    isPersonalised: isMainBgPersonalised,
    isResolving: isMainBgResolving,
    requiresTenantContext: mainBgNeedsTenant,
    imageMeta: mainBgMeta,
    clearPersonalisedBackground: resetMainLoginBg,
    resolveNow: resolveMainBgNow
  } = useDynamicLoginBackground({
    identifier: email,
    fallbackImage: "/assets/gbs-login-hero-campus.jpg",
    productId: "GBS_SCHOOL",
    tenantCode: disambigTenantCode || null
  });

  // Scope body class while Main Login Page is active so floating bottom-corner widgets never obstruct the footer
  useEffect(() => {
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.add("gbs-main-login-active");
    }
    return () => {
      if (typeof document !== "undefined" && document.body) {
        document.body.classList.remove("gbs-main-login-active");
      }
    };
  }, []);

  useEffect(() => {
    fetch(`${getServerBaseUrl()}/health`)
      .then((res) => res.json())
      .then((data) => {
        if (data.status === "success") {
          setSystemChecks({
            apiGateway: true,
            postgresDb: Boolean(data?.databaseActive),
            postgresRole: data?.databaseRole || (data?.databaseActive ? "ACTIVE PRIMARY" : "STANDBY_LOCAL")
          });
        }
      })
      .catch(() => {
        setSystemChecks({ apiGateway: false, postgresDb: false, postgresRole: "OFFLINE" });
      });

    fetch(`${getServerBaseUrl()}/api/v1/auth/public-institutions`)
      .then((res) => res.json())
      .then((json) => {
        const list = Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json?.data?.institutions)
            ? json.data.institutions
            : Array.isArray(json)
              ? json
              : [];
        if (list.length > 0) {
          setPublicInstitutions(list);
          setSelectedTenantId((prev) => prev || String(list[0].id));
        }
      })
      .catch(() => { });

    if (typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
      fetch(`${getServerBaseUrl()}/api/v1/network-info`)
        .then((res) => res.json())
        .then((json) => {
          const url = json?.data?.lanUrls?.[0]?.frontendUrl || "";
          if (url) setMobileLanUrl(url);
        })
        .catch(() => { });
    }

    // Standalone Installed Mobile/Desktop PWA Session Auto-Resume & Shortcut Role Pre-select
    // Strictly NEVER hijacks explicit "I am already in" / "/login" navigation and NEVER auto-redirects into Developer Dashboard.
    if (typeof window !== "undefined") {
      try {
        const params = new URLSearchParams(window.location.search);
        const roleQuery = String(params.get("role") || "").trim().toUpperCase();
        if (roleQuery && ROLES.some((r) => r.id === roleQuery)) {
          setSelectedRole(roleQuery);
        }
        const isExplicitLoginNav = Boolean(
          location?.state?.explicitLogin ||
          params.get("choose") === "1" ||
          roleQuery
        );
        const isInitialPwaIconLaunch =
          params.get("source") === "pwa" &&
          !isExplicitLoginNav &&
          sessionStorage.getItem("gbs_pwa_resumed_once") !== "true";
        const activeToken = localStorage.getItem("gbs_token");
        const hasDevToken = Boolean(localStorage.getItem("gbs_dev_token"));
        const storedUser = JSON.parse(localStorage.getItem("gbs_user") || "null");
        const userRole = String(storedUser?.role || "").trim().toUpperCase();
        if (isInitialPwaIconLaunch && activeToken && !hasDevToken && userRole && userRole !== "DEVELOPER") {
          const roleRouteMap = {
            ADMIN: "/portal/admin/dashboard",
            SUPER_ADMIN: "/portal/admin/dashboard",
            HEADMASTER: "/portal/admin/dashboard",
            PRINCIPAL: "/portal/admin/dashboard",
            CHANCELLOR: "/portal/admin/dashboard",
            TEACHER: "/portal/teacher/dashboard",
            SECRETARY: "/portal/secretary/dashboard",
            STUDENT: "/portal/student/dashboard",
            PARENT: "/portal/parent/dashboard",
            ACCOUNTANT: "/portal/accountant/dashboard",
            STAFF: "/portal/staff/dashboard",
            HR: "/portal/hr/dashboard",
            CLINIC_DOCTOR: "/portal/clinic/dashboard",
            CLINIC_NURSE: "/portal/clinic/dashboard",
            ALUMNI: "/portal/alumni/dashboard"
          };
          const resumeTarget = roleRouteMap[userRole];
          if (resumeTarget) {
            sessionStorage.setItem("gbs_pwa_resumed_once", "true");
            navigate(resumeTarget, { replace: true });
          }
        }
      } catch { }
    }
  }, [location?.state?.explicitLogin, navigate]);

  const handleFillCredentials = (roleId) => {
    const cred = ROLE_CREDENTIALS[roleId] || ROLE_CREDENTIALS.ADMIN;
    setEmail(cred.email);
    setPassword(cred.password);
    setError(null);
  };

  const handleRoleChange = (nextRole) => {
    setSelectedRole(nextRole);
    setError(null);
    if (loginMode === "DEMO_SANDBOX") {
      handleFillCredentials(nextRole);
    }
  };

  const handleModeSwitch = (mode) => {
    setLoginMode(mode);
    syncSystemModeFlags(mode);
    clearWorkspaceMutableKeys({ clearBranding: true });
    setDisambigTenantCode("");
    resetMainLoginBg();
    setError(null);
    if (mode === "DEMO_SANDBOX") {
      handleFillCredentials(selectedRole);
    } else {
      setEmail("");
      setPassword("");
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      syncSystemModeFlags(loginMode);

      if (rememberMe && loginMode === "LIVE_PRODUCTION") {
        try {
          localStorage.setItem(
            REMEMBER_PREF_KEY,
            JSON.stringify({ rememberMe: true, role: selectedRole, email: email.trim() })
          );
        } catch { }
      } else if (!rememberMe) {
        try {
          localStorage.removeItem(REMEMBER_PREF_KEY);
        } catch { }
      }

      const result = await login({
        email: email.trim(),
        password,
        portalRole: selectedRole
      });

      if (!result?.status || result.status !== "success") {
        throw new Error(result?.message || "Authentication failed");
      }

      const rawRole = String(result?.data?.user?.role || selectedRole).toUpperCase();
      const hasAssignedPositions =
        Array.isArray(result?.data?.user?.assignedPositions) &&
        result.data.user.assignedPositions.length > 0;

      if (rawRole === "DEVELOPER") {
        navigate("/developer-control-center/dashboard");
      } else if (selectedRole === "POSITION" && (hasAssignedPositions || ["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR"].includes(rawRole))) {
        navigate("/portal/position/dashboard");
      } else if (["SUPER_ADMIN", "ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR"].includes(rawRole)) {
        navigate("/portal/admin/dashboard");
      } else if (["CLINIC_DOCTOR", "CLINIC_NURSE", "DOCTOR", "NURSE", "CLINIC"].includes(rawRole)) {
        navigate("/portal/clinic/dashboard");
      } else {
        navigate(`/portal/${rawRole.toLowerCase()}/dashboard`);
      }
    } catch (err) {
      const message =
        err?.response?.data?.message ||
        err?.message ||
        "Invalid credentials. Please verify your email and password.";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleInstallAppClick = async () => {
    const promptObj = typeof window !== "undefined" ? window.__gbsDeferredInstallPrompt : null;
    if (promptObj) {
      try {
        const p = promptObj.prompt();
        window.__gbsDeferredInstallPrompt = null;
        await p;
        const choice = await promptObj.userChoice;
        if (choice?.outcome === "accepted") {
          window.__gbsAppInstalled = true;
          if (window.showGBSOpenNotice) {
            window.showGBSOpenNotice(
              "GBS App installed onto your device Home Screen / App Launcher.",
              "success",
              "MOBILE APP INSTALLED"
            );
          }
          return;
        }
      } catch {
        window.__gbsDeferredInstallPrompt = null;
      }
    }
    setShowMobileInstallModal(true);
  };

  const handleOpenVoiceAssistant = () => {
    if (window.gbsVoiceAssistant) {
      window.gbsVoiceAssistant.open();
    } else {
      window.dispatchEvent(new CustomEvent("gbs_open_voice_assistant"));
    }
  };

  const handleOpenTranslator = () => {
    if (typeof window.openGBSTranslator === "function") {
      window.openGBSTranslator({});
    } else {
      window.dispatchEvent(new CustomEvent("gbs_open_translator", { detail: {} }));
    }
  };

  const handleAdmissionSubmit = async (e) => {
    e.preventDefault();
    if (
      !admissionForm.studentFirstName.trim() ||
      !admissionForm.studentLastName.trim() ||
      !admissionForm.guardianPhone.trim() ||
      !admissionForm.guardianName.trim()
    ) {
      setAdmissionError("Please fill in student names, guardian name, and parent phone contact.");
      return;
    }
    setAdmissionSubmitting(true);
    setAdmissionError(null);

    const matchedInst =
      publicInstitutions.find((inst) => String(inst.id) === String(selectedTenantId)) ||
      publicInstitutions[0] ||
      null;
    const effectiveTenantId =
      loginMode === "DEMO_SANDBOX" ? 1 : Number(selectedTenantId || matchedInst?.id) || 1;
    const trackingNumber = `ADM-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const newApplication = {
      id: Date.now(),
      tenantId: effectiveTenantId,
      tenantCode: matchedInst?.code || (effectiveTenantId === 1 ? "GBS-MAIN" : undefined),
      institutionName: matchedInst?.name || "GBS International School (Sovereign Campus)",
      applicationNumber: trackingNumber,
      studentFirstName: admissionForm.studentFirstName.trim(),
      studentLastName: admissionForm.studentLastName.trim(),
      dateOfBirth: admissionForm.dateOfBirth,
      gender: admissionForm.gender,
      targetGradeLevel: parseInt(admissionForm.targetGradeLevel, 10) || 1,
      targetClassTier: admissionForm.targetClassTier,
      previousSchool: admissionForm.previousSchool || "N/A",
      previousGpa: admissionForm.previousGpa || "",
      guardianName: admissionForm.guardianName.trim(),
      guardianPhone: admissionForm.guardianPhone.trim(),
      guardianEmail:
        admissionForm.guardianEmail.trim() ||
        `${admissionForm.studentFirstName.toLowerCase()}@parent.gbs.edu`,
      guardianRelationship: admissionForm.guardianRelationship,
      residentialAddress: admissionForm.residentialAddress.trim() || "Campus Perimeter",
      residencyType: admissionForm.residencyType,
      academicTrack: admissionForm.academicTrack,
      notes: admissionForm.notes || "Online intake admission application submitted.",
      status: "PENDING",
      stage: "SUBMITTED",
      createdAt: new Date().toISOString()
    };

    try {
      const response = await fetch(`${getServerBaseUrl()}/api/v1/admissions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-tenant-id": String(effectiveTenantId)
        },
        body: JSON.stringify(newApplication)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload?.success === false) {
        if (loginMode === "LIVE_PRODUCTION") {
          throw new Error(payload?.message || `Server rejected admission (${response.status}).`);
        }
      }

      const savedRecord = {
        ...newApplication,
        ...(payload?.data && typeof payload.data === "object" ? payload.data : {})
      };
      const existing = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
      localStorage.setItem("gbs_submitted_admissions", JSON.stringify([savedRecord, ...existing]));

      setSubmittedAppDetails(savedRecord);
      setAdmissionSubmitted(true);
    } catch (err) {
      setAdmissionError(err.message || "Failed to submit admission application.");
    } finally {
      setAdmissionSubmitting(false);
    }
  };

  return (
    <div className="gbs-main-login-page">
      {/* UPPER EXECUTIVE ARCHITECTURAL SHOWCASE CANVAS */}
      <div
        className={`gbs-ml-canvas ${isMainBgPersonalised ? "gbs-ml-canvas--personalised" : ""}`}
        data-bg-mode={isMainBgPersonalised ? "PERSONALISED" : "STANDARD"}
      >
        <div className="gbs-ml-bg-photo" aria-hidden="true">
          <img
            src={mainFallbackBg}
            alt=""
            className={`gbs-ml-bg-photo-img gbs-ml-bg-photo-img--base ${isMainBgPersonalised ? "is-dimmed" : ""}`}
            loading="eager"
            decoding="async"
            fetchPriority="high"
          />
          {isMainBgPersonalised && dynamicBgSrc && dynamicBgSrc !== mainFallbackBg && (
            <img
              src={dynamicBgSrc}
              alt=""
              data-testid="main-login-personalised-hd-img"
              className="gbs-ml-bg-photo-img gbs-ml-bg-photo-img--personalised"
              loading="eager"
              decoding="async"
              fetchPriority="high"
              onError={resetMainLoginBg}
            />
          )}
        </div>
        <div className="gbs-ml-bg-scrim" aria-hidden="true" />

        {/* Sweeping Maroon, Metallic Gold & Pearl-Silver Curved Ribbons (Blueprint Backdrop) */}
        <div className="gbs-ml-ribbon-layer" aria-hidden="true">
          <svg
            className="gbs-ml-ribbon-svg"
            viewBox="0 0 1440 820"
            preserveAspectRatio="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="gbsGoldRibbon" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#b88416" />
                <stop offset="32%" stopColor="#f7da7c" />
                <stop offset="68%" stopColor="#d49e26" />
                <stop offset="100%" stopColor="#f4cf5d" />
              </linearGradient>
              <linearGradient id="gbsMaroonRibbon" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#7c0c13" />
                <stop offset="48%" stopColor="#4f0408" />
                <stop offset="100%" stopColor="#6a080f" />
              </linearGradient>
              <linearGradient id="gbsSilverField" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#e5e7eb" />
                <stop offset="45%" stopColor="#c9cdd6" />
                <stop offset="78%" stopColor="#9fa6b2" />
                <stop offset="100%" stopColor="#d5d9e1" />
              </linearGradient>
            </defs>

            {/* Right-side brushed pearl-silver architectural surface behind Login Card */}
            <path
              d="M 1010,0 L 1440,0 L 1440,820 L 0,820 L 0,765 C 290,822 570,795 755,665 C 905,558 930,400 885,245 C 858,150 915,52 1010,0 Z"
              fill="url(#gbsSilverField)"
            />

            {/* Outer glowing metallic gold ribbon wave */}
            <path
              d="M 970,0 L 1035,0 C 930,68 880,165 908,265 C 958,438 908,605 732,714 C 545,830 245,840 0,775 L 0,746 C 245,810 530,802 710,692 C 882,586 930,425 882,258 C 854,158 898,60 970,0 Z"
              fill="url(#gbsGoldRibbon)"
            />

            {/* Primary deep royal maroon satin ribbon wave */}
            <path
              d="M 998,0 L 1110,0 C 992,72 925,172 952,278 C 998,460 936,625 748,735 C 548,852 225,848 0,792 L 0,760 C 232,818 538,818 726,708 C 904,603 956,445 910,270 C 882,166 930,68 998,0 Z"
              fill="url(#gbsMaroonRibbon)"
            />

            {/* Upper-right metallic gold & maroon accent sweep behind top of card */}
            <path
              d="M 1110,0 L 1440,0 L 1440,94 C 1315,62 1205,74 1118,125 C 1020,182 978,108 1110,0 Z"
              fill="url(#gbsGoldRibbon)"
              opacity="0.88"
            />
            <path
              d="M 1170,0 L 1440,0 L 1440,56 C 1335,34 1245,42 1170,86 Z"
              fill="url(#gbsMaroonRibbon)"
              opacity="0.82"
            />

            {/* Lower-right metallic gold horizontal base sweep */}
            <path
              d="M 790,820 C 995,786 1225,774 1440,736 L 1440,820 Z"
              fill="url(#gbsGoldRibbon)"
              opacity="0.92"
            />
          </svg>
        </div>

        {/* TOP COMPACT UTILITY RIBBON (Uncluttered Quick Access to Key System Services) */}
        <header className="gbs-ml-top-utility">
          <div className="gbs-ml-utility-group gbs-ml-locale-slot">
            <GlobalLocaleSelector compact={true} />
            <button
              type="button"
              className="gbs-ml-util-pill"
              onClick={handleInstallAppClick}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="6" y="2" width="12" height="20" rx="2.5" />
                <path d="M12 18h.01" />
              </svg>
              <span>Install App</span>
            </button>
          </div>

          <div className="gbs-ml-utility-group">
            <button
              type="button"
              className="gbs-ml-util-pill gold-accent"
              onClick={() => {
                setShowAdmissionModal(true);
                setAdmissionSubmitted(false);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                <path d="M6 12v5c3 3 9 3 12 0v-5" />
              </svg>
              <span>Online Admissions 2026/2027</span>
            </button>

            <button
              type="button"
              className="gbs-ml-util-pill"
              onClick={() => {
                setVideoHubRole("MASTER");
                setShowVideoHubModal(true);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
              <span>Role Video Guides</span>
            </button>

            <button
              type="button"
              className="gbs-ml-util-pill"
              onClick={handleOpenTranslator}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="2" y1="12" x2="22" y2="12" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
              <span>Translator</span>
            </button>

            <button
              type="button"
              className="gbs-ml-util-pill"
              onClick={handleOpenVoiceAssistant}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
              </svg>
              <span>Voice AI</span>
            </button>

            <button
              type="button"
              className="gbs-ml-util-pill"
              onClick={() => setShowDirectPortalsModal(true)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
              <span>All Portals</span>
            </button>
          </div>
        </header>

        {/* MAIN TWO-COLUMN STAGE */}
        <main className="gbs-ml-stage">
          {/* LEFT EXECUTIVE SCHOOL BRANDING & VALUE COLUMN */}
          <section className="gbs-ml-hero-col" aria-label="GBS School Management System Overview">
            {/* Exact Actual GBS System Crest Logo + Official School System Lockup */}
            <div className="gbs-ml-brand-lockup">
              <div className="gbs-ml-crest-ring">
                <img
                  src="/assets/gbs_crest_badge.jpg"
                  alt="GBS School Management System Official Crest"
                  className="gbs-ml-crest-img"
                />
              </div>
              <div className="gbs-ml-brand-text">
                <div className="gbs-ml-brand-title-row">
                  <span className="gbs-ml-brand-gbs">GBS</span>
                  <span className="gbs-ml-brand-company">SCHOOL MANAGEMENT SYSTEM</span>
                </div>
                <span className="gbs-ml-brand-motto">
                  INTELLIGENCE TALKS TO WISDOM
                </span>
                <span className="gbs-ml-brand-sub-pill">
                  PRIMARY • JHS • SHS • TVET • UNIVERSITY CAMPUS PLATFORM
                </span>
              </div>
            </div>

            {/* Welcome Hero Statement */}
            <div className="gbs-ml-welcome-block">
              {(isMainBgPersonalised || isMainBgResolving) && (
                <div className="gbs-ml-hd-indicator" data-testid="main-login-bg-status">
                  <span className="gbs-ml-hd-indicator-dot" aria-hidden="true" />
                  <span>
                    {isMainBgResolving
                      ? "Resolving Account Backdrop..."
                      : `HD Personalised Backdrop${mainBgMeta?.width && mainBgMeta?.height ? ` • ${mainBgMeta.width}×${mainBgMeta.height}` : ""}`}
                  </span>
                </div>
              )}
              <p className="gbs-ml-welcome-kicker">Welcome to</p>
              <h1 className="gbs-ml-welcome-heading">GBS SCHOOL MANAGEMENT SYSTEM</h1>

              {/* 3-Check Value Strip */}
              <div className="gbs-ml-pillars-pill">
                <span className="gbs-ml-pillar-item">
                  <span className="gbs-ml-check-badge" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                  Academics
                </span>
                <span className="gbs-ml-pillar-item">
                  <span className="gbs-ml-check-badge" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                  Discipline
                </span>
                <span className="gbs-ml-pillar-item">
                  <span className="gbs-ml-check-badge" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                  Excellence
                </span>
              </div>

              <p className="gbs-ml-welcome-desc">
                One unified school platform for admissions, attendance, lesson delivery, examinations, school fees, clinic care, and real-time parent engagement.
              </p>
            </div>

            {/* 4-Column Frosted Gold-Bronze School Operations Strip */}
            <div className="gbs-ml-feature-strip" aria-label="School System Operations">
              <div className="gbs-ml-feature-cell">
                <span className="gbs-ml-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <rect x="9" y="11" width="6" height="5" rx="1" />
                    <path d="M10.5 11V9.5a1.5 1.5 0 0 1 3 0V11" />
                  </svg>
                </span>
                <span className="gbs-ml-feature-label">Campus<br />Security</span>
              </div>

              <div className="gbs-ml-feature-cell">
                <span className="gbs-ml-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                    <path d="M6 12v5c3 3 9 3 12 0v-5" />
                  </svg>
                </span>
                <span className="gbs-ml-feature-label">Academic<br />Excellence</span>
              </div>

              <div className="gbs-ml-feature-cell">
                <span className="gbs-ml-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 20h18" />
                    <path d="M6 16v-3" />
                    <path d="M11 16v-6" />
                    <path d="M16 16V8" />
                    <polyline points="5 11 11 6 15 8 20 3" />
                    <polyline points="16 3 20 3 20 7" />
                  </svg>
                </span>
                <span className="gbs-ml-feature-label">Live School<br />Records</span>
              </div>

              <div className="gbs-ml-feature-cell">
                <span className="gbs-ml-feature-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                    <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z" />
                    <path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                  </svg>
                </span>
                <span className="gbs-ml-feature-label">24/7 School<br />Help Desk</span>
              </div>
            </div>
          </section>

          {/* RIGHT ELEVATED IVORY-WHITE SIGN-IN CARD */}
          <section className="gbs-ml-card-wrap" aria-label="Sign In Form">
            <div className="gbs-ml-card">
              <div className="gbs-ml-card-top-accent" aria-hidden="true" />

              {/* Protruding Top Circular Medallion with Actual Official GBS System Crest */}
              <div className="gbs-ml-card-medallion">
                <img
                  src="/assets/gbs_crest_badge.jpg"
                  alt="GBS Crest Seal"
                />
              </div>

              <div className="gbs-ml-card-header">
                <h2 className="gbs-ml-card-title">Sign In to Your Account</h2>
                <p className="gbs-ml-card-subtitle">
                  Select your role and enter your credentials to continue
                </p>
              </div>

              {/* Clean Segmented Switch: Live School Login vs Demo Sandbox */}
              <div className="gbs-ml-mode-switch" role="group" aria-label="Login environment mode">
                <button
                  type="button"
                  className={`gbs-ml-mode-btn live ${loginMode === "LIVE_PRODUCTION" ? "active" : ""}`}
                  onClick={() => handleModeSwitch("LIVE_PRODUCTION")}
                >
                  <span className="gbs-ml-mode-dot live" aria-hidden="true" />
                  <span>Live School Login</span>
                </button>
                <button
                  type="button"
                  className={`gbs-ml-mode-btn demo ${loginMode === "DEMO_SANDBOX" ? "active" : ""}`}
                  onClick={() => handleModeSwitch("DEMO_SANDBOX")}
                >
                  <span className="gbs-ml-mode-dot demo" aria-hidden="true" />
                  <span>Demo Sandbox</span>
                </button>
              </div>

              {loginMode === "DEMO_SANDBOX" && (
                <div className="gbs-ml-demo-banner">
                  <span>Trial Mode: Sample school records active.</span>
                  <button
                    type="button"
                    className="gbs-ml-demo-fill-btn"
                    onClick={() => handleFillCredentials(selectedRole)}
                  >
                    Auto-Fill {activeRoleMeta.shortName}
                  </button>
                </div>
              )}

              <form onSubmit={handleLogin} noValidate={false}>
                {/* Orderly Grouped Role Dropdown matching Blueprint Layout */}
                <div className="gbs-ml-role-row">
                  <div className="gbs-ml-role-avatar-badge" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                    </svg>
                  </div>

                  <div className="gbs-ml-role-field">
                    <label htmlFor="portal-role-select" className="gbs-ml-role-label">
                      Select Your Role <span>*</span>
                    </label>
                    <div className="gbs-ml-select-wrap">
                      <select
                        id="portal-role-select"
                        name="portalRole"
                        className="gbs-ml-select"
                        value={selectedRole}
                        onChange={(e) => handleRoleChange(e.target.value)}
                      >
                        {ROLE_GROUPS.map((group) => (
                          <optgroup key={group.groupLabel} label={group.groupLabel}>
                            {group.roles.map((role) => (
                              <option key={role.id} value={role.id}>
                                {role.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <span className="gbs-ml-select-chevron" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Plain-English Role Destination & Scope Confirmation */}
                <div className="gbs-ml-role-scope-hint">
                  <span>
                    Opens <strong>{activeRoleMeta.portalName}</strong> — {activeRoleMeta.desc}
                  </span>
                </div>

                {/* Username or Email Input */}
                <div className="gbs-ml-input-group">
                  <span className="gbs-ml-input-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm0 2c-3.33 0-10 1.67-10 5v2h20v-2c0-3.33-6.67-5-10-5z" />
                    </svg>
                  </span>
                  <input
                    id="email"
                    name="email"
                    type="text"
                    className="gbs-ml-input"
                    inputMode="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    autoComplete="username"
                    required
                    aria-label="Username or Email"
                    placeholder="Username, Email, or Staff ID"
                    value={email}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setEmail(nextVal);
                      if (!nextVal.trim()) {
                        setDisambigTenantCode("");
                        resetMainLoginBg();
                      }
                    }}
                    onBlur={resolveMainBgNow}
                  />
                </div>

                {(mainBgNeedsTenant || Boolean(disambigTenantCode)) && (
                  <div className="gbs-ml-tenant-disambig" data-testid="main-login-tenant-disambig">
                    <label htmlFor="main-login-tenant-code">
                      Select or enter your Institution Code to confirm your account backdrop:
                    </label>
                    <input
                      id="main-login-tenant-code"
                      name="institutionCode"
                      type="text"
                      list="gbs-main-tenant-codes"
                      autoComplete="organization"
                      placeholder="e.g. GBS-MAIN, SCH-01, QA-SCH-ONE"
                      value={disambigTenantCode}
                      onChange={(e) => setDisambigTenantCode(e.target.value)}
                    />
                    {publicInstitutions.length > 0 && (
                      <datalist id="gbs-main-tenant-codes">
                        {publicInstitutions.map((inst) => {
                          const code = inst.code || inst.tenantCode || String(inst.id);
                          return (
                            <option key={inst.id || code} value={code}>
                              {inst.name || inst.institutionName} ({code})
                            </option>
                          );
                        })}
                      </datalist>
                    )}
                  </div>
                )}

                {/* Password Input with Visibility Toggle */}
                <div className="gbs-ml-input-group">
                  <span className="gbs-ml-input-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z" />
                    </svg>
                  </span>
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    className="gbs-ml-input"
                    autoComplete="current-password"
                    required
                    aria-label="Password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="gbs-ml-eye-btn"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    )}
                  </button>
                </div>

                {error && (
                  <div className="gbs-ml-error-alert" role="alert">
                    {error}
                  </div>
                )}

                {/* Remember Me & Forgot Password? */}
                <div className="gbs-ml-form-meta">
                  <label htmlFor="remember-me" className="gbs-ml-remember-label">
                    <input
                      id="remember-me"
                      name="rememberMe"
                      type="checkbox"
                      className="gbs-ml-checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                    />
                    <span>Remember Me</span>
                  </label>
                  <Link
                    to="/forgot-password"
                    data-testid="forgot-password-link"
                    className="gbs-ml-forgot-link"
                  >
                    Forgot Password?
                  </Link>
                </div>

                {/* Primary Deep Royal Maroon Login Button */}
                <button
                  type="submit"
                  className="gbs-ml-submit-btn"
                  disabled={loading}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                    <polyline points="10 17 15 12 10 7" />
                    <line x1="15" y1="12" x2="3" y2="12" />
                  </svg>
                  <span>{loading ? "Signing In..." : "Login"}</span>
                </button>
              </form>

              {/* OR Divider */}
              <div className="gbs-ml-or-divider">
                <span>OR</span>
              </div>

              {/* Secondary Create Account Outline Button */}
              <button
                type="button"
                className="gbs-ml-create-btn"
                onClick={() => setShowCreateAccountModal(true)}
              >
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                </svg>
                <span>Create Account</span>
              </button>

              {/* Glowing Developer Access Pill + Static Authorised Developers Only Badge */}
              <div className="gbs-ml-dev-section">
                <span className="gbs-ml-dev-line" aria-hidden="true" />
                <div className="gbs-ml-dev-btn-wrap">
                  <Link
                    to="/developer-control-center/login"
                    className="gbs-ml-dev-btn"
                  >
                    <span className="gbs-ml-dev-code-icon" aria-hidden="true">&lt;/&gt;</span>
                    <span>Developer Access</span>
                    <svg className="gbs-ml-dev-lock-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z" />
                    </svg>
                  </Link>

                  {/* Static visual badge matching blueprint (always visible, not a hover tooltip) */}
                  <div className="gbs-ml-dev-callout" aria-hidden="true">
                    <svg className="gbs-ml-dev-arrow" viewBox="0 0 26 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M24 6 C 17 15, 10 15, 3 13" />
                      <polyline points="7 9 2 13 7 17" />
                    </svg>
                    <span className="gbs-ml-dev-callout-pill">
                      For authorised<br />developers only
                    </span>
                  </div>
                </div>
                <span className="gbs-ml-dev-line" aria-hidden="true" />
              </div>

              {/* Secure & Trusted Seal */}
              <div className="gbs-ml-trust-seal">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="M12 8v6" />
                  <path d="M9 11h6" />
                </svg>
                <span>Secure &amp; Trusted</span>
              </div>
            </div>
          </section>
        </main>
      </div>

      {/* BOTTOM EXECUTIVE MAROON & ANGLED GOLD FOOTER BAR */}
      <footer className="gbs-ml-footer">
        <div className="gbs-ml-footer-left">
          <Link to="/website" className="gbs-ml-footer-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            <span>www.gbs-system.onrender.com</span>
          </Link>

          <a href="mailto:support@gbs-school-system.edu" className="gbs-ml-footer-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="4" width="20" height="16" rx="2" />
              <polyline points="22 6 12 13 2 6" />
            </svg>
            <span>support@gbs-school-system.edu</span>
          </a>

          <button
            type="button"
            className="gbs-ml-footer-item"
            onClick={() => {
              const targetRole = ["ADMIN", "TEACHER", "STUDENT", "PARENT", "ACCOUNTANT", "STAFF"].includes(selectedRole)
                ? selectedRole
                : selectedRole === "HR"
                  ? "STAFF"
                  : "MASTER";
              setVideoHubRole(targetRole);
              setShowVideoHubModal(true);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
              <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z" />
              <path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
            </svg>
            <span>24/7 School Support</span>
          </button>

          <span className="gbs-ml-health-chip">
            <span className={`gbs-ml-health-dot ${systemChecks.apiGateway && systemChecks.postgresDb ? "" : "offline"}`} />
            <span>
              {systemChecks.apiGateway
                ? systemChecks.postgresDb
                  ? "System Online"
                  : "Backup Ready"
                : "Reconnecting"}
            </span>
          </span>
        </div>

        <div className="gbs-ml-footer-gold-wedge">
          INTELLIGENCE TALKS TO WISDOM
        </div>
      </footer>

      {/* ORDERLY CREATE ACCOUNT / REGISTRATION MODAL */}
      {showCreateAccountModal && (
        <div
          className="gbs-ml-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gbs-create-account-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateAccountModal(false);
          }}
        >
          <div className="gbs-ml-modal-card">
            <div className="gbs-ml-modal-head">
              <div>
                <h3 id="gbs-create-account-title">Create a GBS Account</h3>
                <p>Choose the exact option that matches your role for a direct setup</p>
              </div>
              <button
                type="button"
                className="gbs-ml-modal-close"
                aria-label="Close modal"
                onClick={() => setShowCreateAccountModal(false)}
              >
                ✕
              </button>
            </div>

            <div className="gbs-ml-modal-body">
              <div className="gbs-ml-choice-stack">
                <Link
                  to={activeRoleMeta.signupPath || `/signup/${selectedRole.toLowerCase()}`}
                  className="gbs-ml-choice-card"
                  onClick={() => setShowCreateAccountModal(false)}
                >
                  <span className="gbs-ml-choice-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="8.5" cy="7" r="4" />
                      <line x1="20" y1="8" x2="20" y2="14" />
                      <line x1="23" y1="11" x2="17" y2="11" />
                    </svg>
                  </span>
                  <div className="gbs-ml-choice-meta">
                    <strong>Register as {activeRoleMeta.label}</strong>
                    <span>
                      {selectedRole === "ADMIN"
                        ? "Register a new school or Headmaster account for approval."
                        : `Create your personal ${activeRoleMeta.shortName} account under your school.`}
                    </span>
                  </div>
                  <span className="gbs-ml-choice-arrow" aria-hidden="true">→</span>
                </Link>

                <Link
                  to="/onboarding?force=true"
                  className="gbs-ml-choice-card"
                  onClick={() => {
                    try {
                      localStorage.removeItem("gbs_tenant_already_onboarded");
                    } catch { }
                    setShowCreateAccountModal(false);
                  }}
                >
                  <span className="gbs-ml-choice-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 21h18" />
                      <path d="M5 21V7l7-4 7 4v14" />
                      <path d="M9 21v-6h6v6" />
                    </svg>
                  </span>
                  <div className="gbs-ml-choice-meta">
                    <strong>Onboard a New School / Institution</strong>
                    <span>For School Proprietors, Headmasters, Principals &amp; Chancellors activating a new campus.</span>
                  </div>
                  <span className="gbs-ml-choice-arrow" aria-hidden="true">→</span>
                </Link>

                <button
                  type="button"
                  className="gbs-ml-choice-card"
                  onClick={() => {
                    setShowCreateAccountModal(false);
                    setAdmissionSubmitted(false);
                    setShowAdmissionModal(true);
                  }}
                >
                  <span className="gbs-ml-choice-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                      <path d="M6 12v5c3 3 9 3 12 0v-5" />
                    </svg>
                  </span>
                  <div className="gbs-ml-choice-meta">
                    <strong>Apply for Student Admission (2026/2027)</strong>
                    <span>Prospective parents: submit your ward&apos;s admission form directly to the Headmaster.</span>
                  </div>
                  <span className="gbs-ml-choice-arrow" aria-hidden="true">→</span>
                </button>
              </div>

              <div style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px solid #eadcc6" }}>
                <p style={{ margin: "0 0 8px", fontSize: "0.76rem", fontWeight: 800, color: "#6e080e", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  Or Register Directly by Role
                </p>
                <div className="gbs-ml-direct-grid">
                  {ROLES.filter((r) => r.id !== "POSITION").map((role) => (
                    <Link
                      key={`reg-${role.id}`}
                      to={role.signupPath}
                      className="gbs-ml-direct-link"
                      onClick={() => setShowCreateAccountModal(false)}
                    >
                      <strong>{role.label}</strong>
                      <span>{role.desc}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ORDERLY DIRECT PORTAL DIRECTORY MODAL */}
      {showDirectPortalsModal && (
        <div
          className="gbs-ml-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gbs-direct-portals-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowDirectPortalsModal(false);
          }}
        >
          <div className="gbs-ml-modal-card wide">
            <div className="gbs-ml-modal-head">
              <div>
                <h3 id="gbs-direct-portals-title">All GBS Role Portals (Orderly Grouped)</h3>
                <p>Select your role below to pre-select it on this login screen or open its dedicated portal page</p>
              </div>
              <button
                type="button"
                className="gbs-ml-modal-close"
                aria-label="Close modal"
                onClick={() => setShowDirectPortalsModal(false)}
              >
                ✕
              </button>
            </div>

            <div className="gbs-ml-modal-body">
              {mobileLanUrl && (
                <div
                  style={{
                    marginBottom: "14px",
                    padding: "10px 14px",
                    borderRadius: "12px",
                    background: "#faf6f0",
                    border: "1px solid #e5c678",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    flexWrap: "wrap",
                    fontSize: "0.8rem"
                  }}
                >
                  <span>
                    Mobile Phone Wi-Fi URL: <strong className="gbs-ml-mono" style={{ color: "#6e080e" }}>{mobileLanUrl}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextSafely(mobileLanUrl);
                      if (ok) {
                        setCopiedLanUrl(true);
                        setTimeout(() => setCopiedLanUrl(false), 2500);
                      }
                    }}
                    style={{
                      padding: "5px 12px",
                      borderRadius: "8px",
                      border: "1px solid #6e080e",
                      background: "#6e080e",
                      color: "#ffffff",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    {copiedLanUrl ? "Copied!" : "Copy URL"}
                  </button>
                </div>
              )}

              {ROLE_GROUPS.map((group) => (
                <div key={group.groupLabel} className="gbs-ml-adm-section">
                  <h4>{group.groupLabel}</h4>
                  <div className="gbs-ml-direct-grid">
                    {group.roles.map((role) => (
                      <div key={role.id} className="gbs-ml-direct-link" style={{ gap: "8px" }}>
                        <div>
                          <strong>{role.label}</strong>
                          <span style={{ display: "block", marginTop: "2px" }}>{role.desc}</span>
                        </div>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "2px" }}>
                          <button
                            type="button"
                            onClick={() => {
                              handleRoleChange(role.id);
                              setShowDirectPortalsModal(false);
                            }}
                            style={{
                              padding: "5px 10px",
                              borderRadius: "7px",
                              border: "none",
                              background: "#6e080e",
                              color: "#ffffff",
                              fontSize: "0.73rem",
                              fontWeight: 700,
                              cursor: "pointer"
                            }}
                          >
                            Select Here
                          </button>
                          <Link
                            to={role.directPath}
                            onClick={() => setShowDirectPortalsModal(false)}
                            style={{
                              padding: "5px 10px",
                              borderRadius: "7px",
                              border: "1px solid #d4a024",
                              background: "#fffbeb",
                              color: "#6e080e",
                              fontSize: "0.73rem",
                              fontWeight: 700,
                              textDecoration: "none"
                            }}
                          >
                            Dedicated Login →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ONLINE ADMISSION APPLICATION MODAL (Restyled to Royal Maroon & Ivory Blueprint) */}
      {showAdmissionModal && (
        <div
          className="gbs-ml-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gbs-online-admission-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAdmissionModal(false);
          }}
        >
          <div className="gbs-ml-modal-card wide">
            <div className="gbs-ml-modal-head">
              <div>
                <h3 id="gbs-online-admission-title">GBS School Management System — Online Admission</h3>
                <p>Student Enrolment Portal • Applications Route Directly to the Headmaster for Approval</p>
              </div>
              <button
                type="button"
                className="gbs-ml-modal-close"
                aria-label="Close modal"
                onClick={() => setShowAdmissionModal(false)}
              >
                ✕
              </button>
            </div>

            <div className="gbs-ml-modal-body">
              {admissionSubmitted ? (
                <div style={{ textAlign: "center", padding: "12px 6px" }}>
                  <div
                    style={{
                      width: "56px",
                      height: "56px",
                      borderRadius: "50%",
                      background: "#dcfce7",
                      color: "#15803d",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      marginBottom: "10px",
                      fontSize: "1.6rem",
                      fontWeight: 900
                    }}
                  >
                    ✓
                  </div>
                  <h3 style={{ color: "#15803d", fontSize: "1.25rem", margin: "0 0 6px", fontWeight: 800 }}>
                    Admission Application Submitted Successfully
                  </h3>
                  <p style={{ color: "#475569", fontSize: "0.86rem", maxWidth: "560px", margin: "0 auto 16px" }}>
                    Your ward&apos;s application has been registered into the school database and routed to the{" "}
                    <strong>Headmaster&apos;s intake desk</strong> for review.
                  </p>

                  <div
                    style={{
                      background: "#faf6f0",
                      border: "1.5px solid #e5c678",
                      borderRadius: "14px",
                      padding: "14px 16px",
                      margin: "0 auto 14px",
                      maxWidth: "540px",
                      textAlign: "left"
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        borderBottom: "1px solid #eadcc6",
                        paddingBottom: "8px",
                        marginBottom: "8px"
                      }}
                    >
                      <span style={{ fontSize: "0.78rem", color: "#64748b", fontWeight: 700 }}>APPLICATION TRACKING ID</span>
                      <strong className="gbs-ml-mono" style={{ fontSize: "1.02rem", color: "#6e080e" }}>
                        {submittedAppDetails?.applicationNumber}
                      </strong>
                    </div>
                    <div style={{ fontSize: "0.84rem", color: "#334155", marginBottom: "4px" }}>
                      Student Name:{" "}
                      <strong>
                        {submittedAppDetails?.studentFirstName} {submittedAppDetails?.studentLastName}
                      </strong>
                    </div>
                    <div style={{ fontSize: "0.84rem", color: "#334155", marginBottom: "4px" }}>
                      Target Class: <strong>{submittedAppDetails?.targetClassTier}</strong>
                    </div>
                    <div style={{ fontSize: "0.84rem", color: "#334155", marginBottom: "6px" }}>
                      Parent / Guardian Contact:{" "}
                      <strong>
                        {submittedAppDetails?.guardianPhone} ({submittedAppDetails?.guardianName})
                      </strong>
                    </div>
                    <div style={{ fontSize: "0.82rem", color: "#334155" }}>
                      Status:{" "}
                      <span
                        style={{
                          background: "#fef3c7",
                          color: "#92400e",
                          padding: "2px 8px",
                          borderRadius: "6px",
                          fontWeight: 800
                        }}
                      >
                        PENDING HEADMASTER APPROVAL
                      </span>
                    </div>
                  </div>

                  <div
                    style={{
                      background: "#f0fdf4",
                      border: "1px solid #86efac",
                      borderRadius: "12px",
                      padding: "12px 14px",
                      textAlign: "left",
                      maxWidth: "540px",
                      margin: "0 auto 16px"
                    }}
                  >
                    <strong style={{ color: "#15803d", fontSize: "0.84rem", display: "block", marginBottom: "4px" }}>
                      Automatic Verification Notice Protocol
                    </strong>
                    <p style={{ margin: 0, fontSize: "0.81rem", color: "#334155", lineHeight: 1.48 }}>
                      Once approved by the Headmaster, an automatic SMS and portal notice is dispatched to{" "}
                      <strong>{submittedAppDetails?.guardianPhone}</strong> inviting you to complete physical document
                      verification at the Admissions Office.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="gbs-ml-submit-btn"
                    style={{ maxWidth: "280px", margin: "0 auto" }}
                    onClick={() => {
                      setShowAdmissionModal(false);
                      setAdmissionSubmitted(false);
                    }}
                  >
                    Return to Login
                  </button>
                </div>
              ) : (
                <form onSubmit={handleAdmissionSubmit}>
                  {admissionError && <div className="gbs-ml-error-alert">{admissionError}</div>}

                  <div
                    style={{
                      marginBottom: "16px",
                      background: "#faf6f0",
                      border: "1px solid #e5c678",
                      borderRadius: "12px",
                      padding: "12px 14px"
                    }}
                  >
                    <label
                      htmlFor="adm-institution-select"
                      style={{ display: "block", fontSize: "0.8rem", color: "#6e080e", fontWeight: 800, marginBottom: "6px" }}
                    >
                      Select Target School / Institution *
                    </label>
                    {publicInstitutions.length > 0 && loginMode !== "DEMO_SANDBOX" ? (
                      <select
                        id="adm-institution-select"
                        className="gbs-ml-select"
                        value={selectedTenantId}
                        onChange={(e) => setSelectedTenantId(e.target.value)}
                      >
                        {publicInstitutions.map((inst) => (
                          <option key={inst.id} value={String(inst.id)}>
                            {inst.name} ({inst.code || `TENANT-${inst.id}`})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div style={{ fontSize: "0.82rem", color: "#475569", fontWeight: 600 }}>
                        {loginMode === "DEMO_SANDBOX"
                          ? "Demo Sandbox Academy (Evaluation Campus #1)"
                          : "GBS Primary Campus (Approved institutions appear automatically once active)"}
                      </div>
                    )}
                  </div>

                  <div className="gbs-ml-adm-section">
                    <h4>1. Student / Ward Information</h4>
                    <div className="gbs-ml-adm-grid">
                      <div className="gbs-ml-adm-field">
                        <label>Ward First Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Julian"
                          value={admissionForm.studentFirstName}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, studentFirstName: e.target.value })}
                        />
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Ward Last Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Doe"
                          value={admissionForm.studentLastName}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, studentLastName: e.target.value })}
                        />
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Date of Birth *</label>
                        <input
                          type="date"
                          required
                          value={admissionForm.dateOfBirth}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, dateOfBirth: e.target.value })}
                        />
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Gender *</label>
                        <select
                          value={admissionForm.gender}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, gender: e.target.value })}
                        >
                          <option value="MALE">Male</option>
                          <option value="FEMALE">Female</option>
                        </select>
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Target Class / Level *</label>
                        <select
                          value={admissionForm.targetClassTier}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, targetClassTier: e.target.value })}
                        >
                          <option value="Nursery 1 (Early Years)">Nursery 1 (Early Years)</option>
                          <option value="Nursery 2 (Early Years)">Nursery 2 (Early Years)</option>
                          <option value="Kindergarten 1">Kindergarten 1</option>
                          <option value="Kindergarten 2">Kindergarten 2</option>
                          <option value="Primary 1 (Lower Primary)">Primary 1 (Lower Primary)</option>
                          <option value="Primary 2 (Lower Primary)">Primary 2 (Lower Primary)</option>
                          <option value="Primary 3 (Lower Primary)">Primary 3 (Lower Primary)</option>
                          <option value="Primary 4 (Upper Primary)">Primary 4 (Upper Primary)</option>
                          <option value="Primary 5 (Upper Primary)">Primary 5 (Upper Primary)</option>
                          <option value="Primary 6 (Upper Primary)">Primary 6 (Upper Primary)</option>
                          <option value="JHS 1 / Grade 7">JHS 1 / Grade 7</option>
                          <option value="JHS 2 / Grade 8">JHS 2 / Grade 8</option>
                          <option value="JHS 3 / Grade 9">JHS 3 / Grade 9</option>
                          <option value="SHS 1 / Grade 10 - STEM & Science">SHS 1 / Grade 10 - STEM &amp; Science</option>
                          <option value="SHS 2 / Grade 11 - Business & Finance">SHS 2 / Grade 11 - Business &amp; Finance</option>
                          <option value="SHS 3 / Grade 12 - General Arts & Law">SHS 3 / Grade 12 - General Arts &amp; Law</option>
                          <option value="Tertiary / University Level 100">Tertiary / University Level 100</option>
                          <option value="Tertiary / University Level 200">Tertiary / University Level 200</option>
                        </select>
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Previous School Name</label>
                        <input
                          type="text"
                          placeholder="e.g. St. Jude Preparatory Academy"
                          value={admissionForm.previousSchool}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, previousSchool: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="gbs-ml-adm-section">
                    <h4>2. Parent / Guardian Contact (For Automated SMS Notice)</h4>
                    <div className="gbs-ml-adm-grid">
                      <div className="gbs-ml-adm-field">
                        <label>Guardian Full Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Marcus Doe"
                          value={admissionForm.guardianName}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, guardianName: e.target.value })}
                        />
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Phone Contact (For Approval SMS) *</label>
                        <input
                          type="tel"
                          required
                          placeholder="e.g. 0244123456"
                          value={admissionForm.guardianPhone}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, guardianPhone: e.target.value })}
                        />
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Email Address</label>
                        <input
                          type="email"
                          placeholder="e.g. parent.marcus@gmail.com"
                          value={admissionForm.guardianEmail}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, guardianEmail: e.target.value })}
                        />
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Relationship to Ward *</label>
                        <select
                          value={admissionForm.guardianRelationship}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, guardianRelationship: e.target.value })}
                        >
                          <option value="FATHER">Father</option>
                          <option value="MOTHER">Mother</option>
                          <option value="LEGAL_GUARDIAN">Legal Guardian</option>
                          <option value="SPONSOR">Corporate / Educational Sponsor</option>
                        </select>
                      </div>

                      <div className="gbs-ml-adm-field" style={{ gridColumn: "1 / -1" }}>
                        <label>Residential Address</label>
                        <input
                          type="text"
                          placeholder="e.g. 142 Independence Avenue, Accra"
                          value={admissionForm.residentialAddress}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, residentialAddress: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="gbs-ml-adm-section">
                    <h4>3. Residency &amp; Program Preferences</h4>
                    <div className="gbs-ml-adm-grid">
                      <div className="gbs-ml-adm-field">
                        <label>Campus Residency</label>
                        <select
                          value={admissionForm.residencyType}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, residencyType: e.target.value })}
                        >
                          <option value="DAY_STUDENT">Day Student (Commuter)</option>
                          <option value="HOSTEL_BOARDING">Campus Hostel Boarding (Full Residency)</option>
                        </select>
                      </div>

                      <div className="gbs-ml-adm-field">
                        <label>Academic Program Focus</label>
                        <select
                          value={admissionForm.academicTrack}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, academicTrack: e.target.value })}
                        >
                          <option value="STEM & BILINGUAL">STEM &amp; Bilingual Curriculum</option>
                          <option value="ARTS & HUMANITIES">Arts, Literature &amp; Social Sciences</option>
                          <option value="BUSINESS & ICT">Business, Accounting &amp; ICT</option>
                          <option value="GENERAL_SCIENCE">Pure Sciences &amp; Pre-Medicine</option>
                        </select>
                      </div>

                      <div className="gbs-ml-adm-field" style={{ gridColumn: "1 / -1" }}>
                        <label>Additional Academic Notes or Special Requirements</label>
                        <textarea
                          rows={2}
                          placeholder="Scholarship considerations, athletic track, or dietary needs..."
                          value={admissionForm.notes}
                          onChange={(e) => setAdmissionForm({ ...admissionForm, notes: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      borderTop: "1px solid #eadcc6",
                      paddingTop: "14px",
                      flexWrap: "wrap",
                      gap: "10px"
                    }}
                  >
                    <span style={{ fontSize: "0.76rem", color: "#64748b" }}>
                      Application stays in <strong>PENDING</strong> status until Headmaster review.
                    </span>
                    <div style={{ display: "flex", gap: "10px" }}>
                      <button
                        type="button"
                        onClick={() => setShowAdmissionModal(false)}
                        style={{
                          padding: "10px 18px",
                          borderRadius: "10px",
                          background: "#f1f5f9",
                          border: "1px solid #cbd5e1",
                          color: "#334155",
                          fontWeight: 700,
                          cursor: "pointer",
                          fontSize: "0.84rem"
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={admissionSubmitting}
                        className="gbs-ml-submit-btn"
                        style={{ width: "auto", padding: "0 22px", height: "42px", fontSize: "0.86rem" }}
                      >
                        {admissionSubmitting ? "Routing to Headmaster..." : "Submit Admission Application"}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      <CartoonRoleVideoHubModal
        isOpen={showVideoHubModal}
        onClose={() => setShowVideoHubModal(false)}
        initialVideoId={videoHubRole}
      />

      <MobileAppPushHubModal
        isOpen={showMobileInstallModal}
        onClose={() => setShowMobileInstallModal(false)}
      />
    </div>
  );
}
