import React, { useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { login } from "../api/auth.api";
import { getServerBaseUrl } from "../../../api/client/apiConfig";
import { getRoleBackgroundImage } from "../../../utils/userAvatars";
import { syncSystemModeFlags, clearWorkspaceMutableKeys } from "../../../utils/tokenStorage";
import { copyTextSafely } from "../../../utils/safeWindow";
import GlobalLocaleSelector from "../../../components/common/GlobalLocaleSelector";
import CartoonRoleVideoHubModal from "../../../components/common/CartoonRoleVideoHubModal";
import MobileAppPushHubModal from "../../../components/common/MobileAppPushHubModal";
import "./MainLoginPage.css";

const ROLES = [
  { id: "ADMIN", title: "Headmaster Portal", icon: "🎓", desc: "Executive School Control", color: "#3b82f6" },
  { id: "TEACHER", title: "Teacher Portal", icon: "👨‍🏫", desc: "Academics & Grading", color: "#10b981" },
  { id: "SECRETARY", title: "Secretary Desk", icon: "🗂️", desc: "Front Office & Records", color: "#0ea5e9" },
  { id: "STUDENT", title: "Student Portal", icon: "🎓", desc: "Results & Courses", color: "#8b5cf6" },
  { id: "PARENT", title: "Parent Portal", icon: "👨‍👩‍👧", desc: "Attendance & Fees", color: "#f59e0b" },
  { id: "ACCOUNTANT", title: "Finance Portal", icon: "📊", desc: "Payroll & Invoices", color: "#ec4899" },
  { id: "STAFF", title: "Staff Portal", icon: "💼", desc: "Operations & Logistics", color: "#64748b" },
  { id: "HR", title: "HR Portal", icon: "👔", desc: "Staff & Institutional HR", color: "#a855f7" },
  { id: "CLINIC_DOCTOR", title: "School Clinic (Doctor)", icon: "🩺", desc: "Medical Doctors Only", color: "#10b981" },
  { id: "CLINIC_NURSE", title: "School Clinic (Nurse)", icon: "🏥", desc: "Clinic Nurses & Sickbay", color: "#14b8a6" },
  { id: "ALUMNI", title: "Alumni Portal", icon: "🏛️", desc: "Transcripts & Batches", color: "#06b6d4" },
  { id: "POSITION", title: "Appointed Position", icon: "🎖️", desc: "Asst. HM, VC, HOD, Dean", color: "#d4af37" }
];

export default function MainLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [loginMode, setLoginMode] = useState(() => {
    return localStorage.getItem("gbs_system_mode") || "LIVE_PRODUCTION";
  });
  const [selectedRole, setSelectedRole] = useState("ADMIN");
  const [showMobileInstallModal, setShowMobileInstallModal] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Realtime System Checks state
  const [systemChecks, setSystemChecks] = useState({
    apiGateway: true,
    postgresDb: true,
    postgresRole: "CHECKING",
    voiceSecurity: true,
    omrScanner: true,
    cdnStatus: true
  });

  // Public approved institutions list for Online Admissions routing
  const [publicInstitutions, setPublicInstitutions] = useState([]);
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [mobileLanUrl, setMobileLanUrl] = useState("");
  const [copiedLanUrl, setCopiedLanUrl] = useState(false);

  // Real-Life Action Video Tour Modal State
  const [showVideoHubModal, setShowVideoHubModal] = useState(false);
  const [videoHubRole, setVideoHubRole] = useState("MASTER");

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

  const handleAdmissionSubmit = async (e) => {
    e.preventDefault();
    if (!admissionForm.studentFirstName.trim() || !admissionForm.studentLastName.trim() || !admissionForm.guardianPhone.trim() || !admissionForm.guardianName.trim()) {
      setAdmissionError("Please fill in student names, guardian name, and parent phone contact.");
      return;
    }
    setAdmissionSubmitting(true);
    setAdmissionError(null);

    const matchedInst = publicInstitutions.find((inst) => String(inst.id) === String(selectedTenantId)) || publicInstitutions[0] || null;
    const effectiveTenantId = loginMode === "DEMO_SANDBOX" ? 1 : (Number(selectedTenantId || matchedInst?.id) || 1);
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
      previousGpa: admissionForm.previousGpa || "3.80",
      guardianName: admissionForm.guardianName.trim(),
      guardianPhone: admissionForm.guardianPhone.trim(),
      guardianEmail: admissionForm.guardianEmail.trim() || `${admissionForm.studentFirstName.toLowerCase()}@parent.gbs.edu`,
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

  useEffect(() => {
    // Quick ping to check real backend & database health
    fetch(`${getServerBaseUrl()}/health`)
      .then((res) => res.json())
      .then((data) => {
        if (data.status === "success") {
          setSystemChecks((prev) => ({
            ...prev,
            apiGateway: true,
            postgresDb: Boolean(data?.databaseActive),
            postgresRole: data?.databaseRole || (data?.databaseActive ? "ACTIVE PRIMARY" : "STANDBY_LOCAL")
          }));
        }
      })
      .catch(() => {
        setSystemChecks((prev) => ({ ...prev, apiGateway: false, postgresDb: false, postgresRole: "OFFLINE" }));
      });

    // Hydrate approved schools list so public applicants select their real institution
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
  }, []);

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
    ALUMNI: { email: "alumni@gbs.com", password: "Alumni123!" }
  };

  const handleFillCredentials = (role) => {
    const cred = ROLE_CREDENTIALS[role] || ROLE_CREDENTIALS.ADMIN;
    setEmail(cred.email);
    setPassword(cred.password);
    setError(null);
  };

  const handleRoleSelect = (roleId) => {
    setSelectedRole(roleId);
    setError(null);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      syncSystemModeFlags(loginMode);

      const result = await login({
        email: email.trim(),
        password,
        portalRole: selectedRole
      });

      if (!result?.status || result.status !== "success") {
        throw new Error(result?.message || "Authentication failed");
      }

      const rawRole = String(result?.data?.user?.role || selectedRole).toUpperCase();
      const hasAssignedPositions = Array.isArray(result?.data?.user?.assignedPositions) && result.data.user.assignedPositions.length > 0;
      if (rawRole === "DEVELOPER") {
        navigate("/developer-control-center/dashboard");
      } else if (selectedRole === "POSITION" && (hasAssignedPositions || rawRole === "ADMIN" || rawRole === "SUPER_ADMIN")) {
        navigate("/portal/position/dashboard");
      } else if (rawRole === "SUPER_ADMIN" || rawRole === "ADMIN") {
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

  return (
    <div className="login-container">
      {/* Real School Campus Background Image - Dynamically switches by selected user role */}
      <div
        className="login-campus-bg"
        style={{
          backgroundImage: `url('${getRoleBackgroundImage(selectedRole)}')`,
          transition: "background-image 0.6s ease-in-out"
        }}
      ></div>
      <div className="login-overlay"></div>

      {/* Blueprint Architecture Header Live Status Ticker */}
      <div className="system-live-bar">
        <div className="live-status-item">
          <span className={`status-dot ${systemChecks.apiGateway ? "online" : "offline"}`}></span>
          API Gateway: <strong>{systemChecks.apiGateway ? "ONLINE (API v1)" : "RECONNECTING"}</strong>
        </div>
        <div className="live-status-item">
          <span className={`status-dot ${systemChecks.postgresDb ? "online" : "offline"}`}></span>
          School Database: <strong>{systemChecks.postgresDb ? "ONLINE & READY" : `BACKUP MODE (${systemChecks.postgresRole})`}</strong>
        </div>
        <div className="live-status-item">
          <span className="status-dot online"></span>
          Voice Security Engine: <strong>ENFORCED</strong>
        </div>
        <div className="live-status-item">
          <span className="status-dot online"></span>
          AI Exam Scanner: <strong>ACTIVE</strong>
        </div>
      </div>

      <div className="login-glass-card">
        {/* Crest Logo & Brand Title */}
        <div className="brand-header">
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", marginBottom: "12px" }}>
            <img
              src="/assets/gbs_crest_badge.jpg"
              alt="GBS Crest Badge"
              className="brand-crest-logo"
            />
          </div>
          <h2>GBS SCHOOL MANAGEMENT SYSTEM</h2>
          <p className="brand-sub" style={{ fontSize: "0.95rem", fontWeight: "800", color: "#d4af37", letterSpacing: "2.5px", textTransform: "uppercase", margin: "6px 0 0 0" }}>
            INTELLIGENCE TALKS TO WISDOM
          </p>
          <p style={{ fontSize: "0.75rem", color: "#94a3b8", letterSpacing: "1px", textTransform: "uppercase", marginTop: "2px" }}>
            ENTERPRISE MANAGEMENT SYSTEM — MASTER BLUEPRINT
          </p>
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "8px", flexWrap: "wrap", marginTop: "10px" }}>
            <GlobalLocaleSelector compact={false} />
            <button
              type="button"
              onClick={async () => {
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
                        window.showGBSOpenNotice("✅ GBS App installed onto your device Home Screen / App Launcher!", "success", "MOBILE APP INSTALLED");
                      }
                      return;
                    }
                  } catch {
                    window.__gbsDeferredInstallPrompt = null;
                  }
                }
                setShowMobileInstallModal(true);
              }}
              style={{
                padding: "7px 14px",
                borderRadius: "10px",
                background: "linear-gradient(135deg, #081833 0%, #0d2247 100%)",
                border: "1.5px solid #d4af37",
                color: "#f6dd84",
                fontWeight: 800,
                fontSize: "0.78rem",
                cursor: "pointer"
              }}
            >
              📲 Install GBS App
            </button>
          </div>
        </div>

        {/* Siri-Style AI Voice Assistant Quick Trigger Banner for Accessibility & Remote Voice Operation */}
        <div style={{ margin: "0 0 1rem" }}>
          <button
            type="button"
            onClick={() => {
              if (window.gbsVoiceAssistant) {
                window.gbsVoiceAssistant.open();
              } else {
                window.dispatchEvent(new CustomEvent("gbs_open_voice_assistant"));
              }
            }}
            style={{
              width: "100%",
              padding: "12px 16px",
              borderRadius: "14px",
              background: "linear-gradient(135deg, rgba(56, 189, 248, 0.2) 0%, rgba(212, 175, 55, 0.25) 100%)",
              border: "2px solid #38bdf8",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              cursor: "pointer",
              boxShadow: "0 6px 20px rgba(56, 189, 248, 0.2)",
              transition: "transform 0.2s ease, box-shadow 0.2s ease"
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px", textAlign: "left" }}>
              <span style={{ fontSize: "1.6rem" }}>🎙️</span>
              <div>
                <strong style={{ display: "block", fontSize: "0.88rem", letterSpacing: "0.5px", color: "#38bdf8" }}>
                  GBS AI VOICE ASSISTANT (SIRI REMOTE)
                </strong>
                <span style={{ fontSize: "0.74rem", color: "#e2e8f0" }}>
                  Tap to speak or call "Hey GBS" • Accessibility & Hands-Free Control
                </span>
              </div>
            </div>
            <span style={{ background: "#38bdf8", color: "#020617", fontSize: "0.72rem", fontWeight: 800, padding: "5px 10px", borderRadius: "20px" }}>
              SPEAK NOW
            </span>
          </button>
        </div>

        {/* Online Admissions Quick Portal Callout for Prospective Parents */}
        <div style={{ margin: "0 0 1.25rem" }}>
          <button
            type="button"
            onClick={() => { setShowAdmissionModal(true); setAdmissionSubmitted(false); }}
            style={{
              width: "100%",
              padding: "14px 18px",
              borderRadius: "14px",
              background: "linear-gradient(135deg, rgba(245, 158, 11, 0.2) 0%, rgba(16, 185, 129, 0.2) 100%)",
              border: "2px solid #f59e0b",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              cursor: "pointer",
              boxShadow: "0 6px 20px rgba(245, 158, 11, 0.25)",
              transition: "transform 0.2s ease, box-shadow 0.2s ease"
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px", textAlign: "left" }}>
              <span style={{ fontSize: "2rem" }}>📝</span>
              <div>
                <strong style={{ display: "block", fontSize: "0.95rem", color: "#fbbf24", letterSpacing: "0.3px" }}>
                  ENROLL YOUR WARD — ONLINE ADMISSIONS 2026/2027
                </strong>
                <span style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>
                  Prospective Parents: Fill admission forms & submit directly to the Headmaster
                </span>
              </div>
            </div>
            <span style={{ background: "#f59e0b", color: "#000", padding: "6px 14px", borderRadius: "999px", fontSize: "0.78rem", fontWeight: "900", whiteSpace: "nowrap" }}>
              APPLY NOW →
            </span>
          </button>
        </div>

        {/* Real-Life Action System Video Tour Callout (All 6 Roles + MP4 Downloads) */}
        <div style={{ margin: "0 0 1.25rem", display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => {
              setVideoHubRole("MASTER");
              setShowVideoHubModal(true);
            }}
            style={{
              flex: "1 1 260px",
              padding: "12px 16px",
              borderRadius: "14px",
              background: "linear-gradient(135deg, rgba(56, 189, 248, 0.2) 0%, rgba(15, 23, 42, 0.9) 100%)",
              border: "1.5px solid #38bdf8",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              cursor: "pointer",
              boxShadow: "0 4px 16px rgba(56, 189, 248, 0.2)"
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px", textAlign: "left" }}>
              <span style={{ fontSize: "1.65rem" }}>🎬</span>
              <div>
                <strong style={{ display: "block", fontSize: "0.86rem", color: "#7dd3fc" }}>
                  WATCH REAL-LIFE SYSTEM ACTION VIDEOS (ALL 6 ROLES)
                </strong>
                <span style={{ fontSize: "0.73rem", color: "#cbd5e1" }}>
                  See real-life campus footage + live actions & download MP4 guides before signing in
                </span>
              </div>
            </div>
            <span style={{ background: "#38bdf8", color: "#020617", padding: "5px 12px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 900, whiteSpace: "nowrap" }}>
              ▶ WATCH VIDEOS
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const targetRole = ["ADMIN", "TEACHER", "STUDENT", "PARENT", "ACCOUNTANT", "STAFF"].includes(selectedRole)
                ? selectedRole
                : selectedRole === "HR"
                  ? "STAFF"
                  : "MASTER";
              setVideoHubRole(targetRole);
              setShowVideoHubModal(true);
            }}
            style={{
              padding: "12px 14px",
              borderRadius: "14px",
              background: "rgba(245, 158, 11, 0.16)",
              border: "1.5px solid #f59e0b",
              color: "#fde68a",
              fontWeight: 800,
              fontSize: "0.78rem",
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            🎥 {selectedRole} Action Guide
          </button>
        </div>

        {/* Role Portal Selector */}
        <div className="role-selector">
          <p className="section-label">SELECT PORTAL ACCESS</p>
          <div className="role-grid">
            {ROLES.map((role) => (
              <button
                key={role.id}
                type="button"
                className={`role-chip ${selectedRole === role.id ? "active" : ""}`}
                onClick={() => handleRoleSelect(role.id)}
              >
                <span className="role-icon">{role.icon}</span>
                <span className="role-title">{role.title}</span>
                <span className="role-desc">{role.desc}</span>
              </button>
            ))}
          </div>
          <div className="dedicated-links-row" style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px", justifyContent: "center", fontSize: "0.75rem", color: "#94a3b8" }}>
            <span>Direct Role Portals:</span>
            <Link to="/login/admin" style={{ color: "#60a5fa", textDecoration: "none" }}>Headmaster</Link> •
            <Link to="/login/teacher" style={{ color: "#34d399", textDecoration: "none" }}>Teacher</Link> •
            <Link to="/login/secretary" style={{ color: "#38bdf8", textDecoration: "none" }}>Secretary</Link> •
            <Link to="/login/student" style={{ color: "#c084fc", textDecoration: "none" }}>Student</Link> •
            <Link to="/login/parent" style={{ color: "#fbbf24", textDecoration: "none" }}>Parent</Link> •
            <Link to="/login/accountant" style={{ color: "#f472b6", textDecoration: "none" }}>Accountant</Link> •
            <Link to="/login/staff" style={{ color: "#cbd5e1", textDecoration: "none" }}>Staff</Link> •
            <Link to="/login/hr" style={{ color: "#c084fc", textDecoration: "none", fontWeight: "700" }}>HR Portal</Link> •
            <Link to="/login/clinic" style={{ color: "#34d399", textDecoration: "none", fontWeight: "700" }}>School Clinic</Link> •
            <Link to="/login/alumni" style={{ color: "#06b6d4", textDecoration: "none" }}>Alumni</Link>
          </div>
        </div>

        {/* Environment Separation: Live Production vs Demo Sandbox Mode */}
        <div style={{ display: "flex", gap: "8px", margin: "0 0 1.2rem", background: "rgba(15, 23, 42, 0.75)", padding: "6px", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.12)" }}>
          <button
            type="button"
            onClick={() => {
              setLoginMode("LIVE_PRODUCTION");
              syncSystemModeFlags("LIVE_PRODUCTION");
              clearWorkspaceMutableKeys({ clearBranding: true });
              setEmail("");
              setPassword("");
              setError(null);
            }}
            style={{
              flex: 1,
              padding: "10px 14px",
              borderRadius: "8px",
              fontWeight: 800,
              fontSize: "0.85rem",
              cursor: "pointer",
              border: loginMode === "LIVE_PRODUCTION" ? "1.5px solid #10b981" : "1px solid transparent",
              background: loginMode === "LIVE_PRODUCTION" ? "linear-gradient(135deg, rgba(16, 185, 129, 0.35), rgba(5, 150, 105, 0.2))" : "transparent",
              color: loginMode === "LIVE_PRODUCTION" ? "#34d399" : "#94a3b8",
              boxShadow: loginMode === "LIVE_PRODUCTION" ? "0 4px 12px rgba(16, 185, 129, 0.25)" : "none",
              transition: "all 0.2s"
            }}
          >
            🟢 Live Production Login
          </button>
          <button
            type="button"
            onClick={() => {
              setLoginMode("DEMO_SANDBOX");
              syncSystemModeFlags("DEMO_SANDBOX");
              clearWorkspaceMutableKeys({ clearBranding: true });
              handleFillCredentials(selectedRole);
            }}
            style={{
              flex: 1,
              padding: "10px 14px",
              borderRadius: "8px",
              fontWeight: 800,
              fontSize: "0.85rem",
              cursor: "pointer",
              border: loginMode === "DEMO_SANDBOX" ? "1.5px solid #f59e0b" : "1px solid transparent",
              background: loginMode === "DEMO_SANDBOX" ? "linear-gradient(135deg, rgba(245, 158, 11, 0.35), rgba(217, 119, 6, 0.2))" : "transparent",
              color: loginMode === "DEMO_SANDBOX" ? "#fbbf24" : "#94a3b8",
              boxShadow: loginMode === "DEMO_SANDBOX" ? "0 4px 12px rgba(245, 158, 11, 0.25)" : "none",
              transition: "all 0.2s"
            }}
          >
            🟡 Demo / Sandbox Mode
          </button>
        </div>

        {loginMode === "LIVE_PRODUCTION" ? (
          <div style={{ background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "8px", padding: "8px 12px", marginBottom: "1rem", fontSize: "0.78rem", color: "#34d399", display: "flex", alignItems: "center", gap: "8px" }}>
            <span>🔒</span>
            <span><strong>GENUINE PRODUCTION PORTAL:</strong> Log in with your registered school email/valid Gmail to access your actual real records, students, and attendance.</span>
          </div>
        ) : (
          <div style={{ background: "rgba(245, 158, 11, 0.12)", border: "1px solid rgba(245, 158, 11, 0.35)", borderRadius: "8px", padding: "8px 12px", marginBottom: "1rem", fontSize: "0.78rem", color: "#fbbf24", display: "flex", alignItems: "center", gap: "8px" }}>
            <span>⚠️</span>
            <span><strong>DEMO / TRIAL SANDBOX:</strong> Preloaded with dummy test data for exploration and evaluation. Changes made in demo mode do not affect genuine production schools.</span>
          </div>
        )}

        {/* Real Login Form */}
        <form onSubmit={handleLogin} className="login-form">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <span style={{ fontSize: "0.75rem", color: "#94a3b8", fontWeight: "600" }}>CREDENTIALS ENTRY</span>
            {loginMode === "DEMO_SANDBOX" && (
              <button
                type="button"
                onClick={() => handleFillCredentials(selectedRole)}
                style={{
                  background: "rgba(56, 189, 248, 0.15)",
                  border: "1px solid rgba(56, 189, 248, 0.4)",
                  color: "#38bdf8",
                  padding: "4px 12px",
                  borderRadius: "16px",
                  fontSize: "0.75rem",
                  fontWeight: "700",
                  cursor: "pointer"
                }}
              >
                ⚡ Fill {selectedRole} Demo Login
              </button>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="email">Email Address or Username</label>
            <input
              id="email"
              type="text"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              required
              placeholder="e.g. admin@gbs.com or superadmin"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Security Password</label>
            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ width: "100%", paddingRight: "44px" }}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "View password"}
                onClick={() => setShowPassword((prev) => !prev)}
                style={{
                  position: "absolute",
                  right: "10px",
                  background: "none",
                  border: "none",
                  color: "#94a3b8",
                  cursor: "pointer",
                  fontSize: "1.05rem",
                  padding: "4px"
                }}
              >
                {showPassword ? "🙈" : "👁️"}
              </button>
            </div>
          </div>

          {error && <div className="error-alert">{error}</div>}

          <div className="form-actions">
            <label className="remember-me">
              <input type="checkbox" defaultChecked /> Remember Session
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
              <Link
                to="/forgot-password"
                data-testid="forgot-password-link"
                style={{
                  color: "#f5d061",
                  fontWeight: 700,
                  fontSize: "0.85rem",
                  textDecoration: "none"
                }}
              >
                🔑 Forgot Password?
              </Link>
              <Link to="/developer-control-center/login" className="dev-link">
                🔒 Developer Control Center
              </Link>
            </div>
          </div>

          <button type="submit" className="submit-btn" disabled={loading}>
            {loading
              ? "VERIFYING CREDENTIALS..."
              : selectedRole === "POSITION"
                ? "SIGN IN TO APPOINTED POSITION OFFICE"
                : `SIGN IN TO ${selectedRole} PORTAL`}
          </button>

          {/* Master Blueprint Section 5: Sign Up & Onboarding Actions */}
          <div className="signup-callouts-box" style={{ marginTop: "18px", display: "flex", flexDirection: "column", gap: "10px", textAlign: "center" }}>
            <Link
              to={`/signup/${selectedRole === "POSITION" ? "staff" : selectedRole.toLowerCase()}`}
              className="signup-member-btn"
              style={{
                display: "block",
                padding: "10px 14px",
                borderRadius: "8px",
                background: "rgba(59, 130, 246, 0.12)",
                border: "1px solid rgba(59, 130, 246, 0.35)",
                color: "#93c5fd",
                textDecoration: "none",
                fontSize: "0.85rem",
                fontWeight: "700"
              }}
            >
              {selectedRole === "POSITION"
                ? "✨ New institutional officer? Register Staff Account for Headmaster Appointment →"
                : `✨ New to GBS? Register as a ${selectedRole} Member →`}
            </Link>
            <Link
              to="/onboarding?force=true"
              className="signup-institution-btn"
              onClick={() => {
                try {
                  localStorage.removeItem("gbs_tenant_already_onboarded");
                } catch { }
              }}
              style={{
                display: "block",
                padding: "10px 14px",
                borderRadius: "8px",
                background: "rgba(16, 185, 129, 0.12)",
                border: "1px solid rgba(16, 185, 129, 0.35)",
                color: "#6ee7b7",
                textDecoration: "none",
                fontSize: "0.85rem",
                fontWeight: "700"
              }}
            >
              🏫 Onboard Your Educational Institution / School →
            </Link>
          </div>
        </form>

        {/* Blueprint Live Security Badge */}
        <div className="blueprint-badge">
          <span>SECURE</span> • <span>MULTI-TENANT</span> • <span>VOICE PROTECTED</span> • <span>REAL-TIME</span>
        </div>

        {mobileLanUrl && (
          <div style={{ marginTop: "10px", padding: "8px 12px", borderRadius: "10px", background: "rgba(15, 23, 42, 0.72)", border: "1px solid rgba(56, 189, 248, 0.35)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", fontSize: "0.74rem", color: "#cbd5e1" }}>
            <span>📱 Mobile Phone Wi-Fi URL: <strong style={{ color: "#38bdf8" }}>{mobileLanUrl}</strong></span>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyTextSafely(mobileLanUrl);
                if (ok) {
                  setCopiedLanUrl(true);
                  setTimeout(() => setCopiedLanUrl(false), 2500);
                }
              }}
              style={{ padding: "4px 10px", borderRadius: "6px", border: "1px solid rgba(56, 189, 248, 0.5)", background: "rgba(56, 189, 248, 0.16)", color: "#7dd3fc", cursor: "pointer", fontWeight: 700, fontSize: "0.72rem" }}
            >
              {copiedLanUrl ? "✓ Copied!" : "📋 Copy URL"}
            </button>
          </div>
        )}
      </div>

      {/* Online Admission Application Modal */}
      {showAdmissionModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(2, 6, 23, 0.88)",
            backdropFilter: "blur(10px)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem"
          }}
        >
          <div
            style={{
              maxHeight: "92dvh",
              width: "100%",
              maxWidth: "800px",
              background: "linear-gradient(145deg, #0f172a 0%, #1e293b 100%)",
              border: "2px solid rgba(245, 158, 11, 0.5)",
              borderRadius: "18px",
              padding: "2rem",
              overflowY: "auto",
              boxShadow: "0 25px 60px rgba(0, 0, 0, 0.8)",
              color: "#f8fafc",
              position: "relative"
            }}
          >
            {/* Modal Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1px solid rgba(255, 255, 255, 0.1)", paddingBottom: "1rem", marginBottom: "1.5rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "2.2rem" }}>📝</span>
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.3rem", color: "#f8fafc", fontWeight: "800" }}>
                    GBS SCHOOL MANAGEMENT SYSTEM — ONLINE ADMISSION
                  </h2>
                  <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "#fbbf24" }}>
                    Student Enrolment Portal • Applications Route Directly to Headmaster for Approval
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdmissionModal(false)}
                style={{
                  background: "rgba(255, 255, 255, 0.1)",
                  border: "none",
                  color: "#cbd5e1",
                  fontSize: "1.2rem",
                  width: "36px",
                  height: "36px",
                  borderRadius: "50%",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                ✕
              </button>
            </div>

            {admissionSubmitted ? (
              /* Success / Pending Confirmation View */
              <div style={{ textAlign: "center", padding: "1.5rem 1rem" }}>
                <div style={{ fontSize: "3.5rem", marginBottom: "1rem" }}>🎉</div>
                <h3 style={{ color: "#34d399", fontSize: "1.4rem", margin: "0 0 0.5rem", fontWeight: "800" }}>
                  ADMISSION APPLICATION SUBMITTED SUCCESSFULLY!
                </h3>
                <p style={{ color: "#cbd5e1", fontSize: "0.9rem", maxWidth: "600px", margin: "0 auto 1.5rem" }}>
                  Your ward's application has been registered into the institutional database and placed in the <strong>Headmaster's intake desk</strong> for executive evaluation.
                </p>

                <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1.5px solid rgba(56, 189, 248, 0.4)", borderRadius: "12px", padding: "1.25rem", margin: "1rem auto 1.5rem", maxWidth: "550px", textAlign: "left" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "8px", marginBottom: "8px" }}>
                    <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>APPLICATION TRACKING ID:</span>
                    <strong style={{ fontSize: "1.1rem", color: "#38bdf8", fontFamily: "monospace" }}>{submittedAppDetails?.applicationNumber}</strong>
                  </div>
                  <div style={{ fontSize: "0.85rem", color: "#cbd5e1", marginBottom: "4px" }}>
                    Student Name: <strong style={{ color: "#f8fafc" }}>{submittedAppDetails?.studentFirstName} {submittedAppDetails?.studentLastName}</strong>
                  </div>
                  <div style={{ fontSize: "0.85rem", color: "#cbd5e1", marginBottom: "4px" }}>
                    Target Class: <strong style={{ color: "#f8fafc" }}>{submittedAppDetails?.targetClassTier}</strong>
                  </div>
                  <div style={{ fontSize: "0.85rem", color: "#cbd5e1", marginBottom: "4px" }}>
                    Parent / Guardian Contact: <strong style={{ color: "#f8fafc" }}>{submittedAppDetails?.guardianPhone} ({submittedAppDetails?.guardianName})</strong>
                  </div>
                  <div style={{ fontSize: "0.85rem", color: "#cbd5e1" }}>
                    Current Status: <span style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fbbf24", padding: "2px 8px", borderRadius: "4px", fontWeight: "700" }}>⏳ PENDING HEADMASTER APPROVAL</span>
                  </div>
                </div>

                {/* System Automatic Notice Protocol Box */}
                <div style={{ background: "rgba(16, 185, 129, 0.1)", border: "1.5px solid rgba(16, 185, 129, 0.3)", borderRadius: "12px", padding: "1.25rem", textAlign: "left", maxWidth: "550px", margin: "0 auto 1.5rem" }}>
                  <strong style={{ color: "#34d399", fontSize: "0.9rem", display: "block", marginBottom: "4px" }}>
                    📱 AUTOMATIC VERIFICATION NOTICE PROTOCOL:
                  </strong>
                  <p style={{ margin: 0, fontSize: "0.85rem", color: "#f1f5f9", lineHeight: "1.5" }}>
                    When the Headmaster reviews and approves your application, the system will automatically send an SMS and portal notice to your contact (<strong>{submittedAppDetails?.guardianPhone}</strong>) saying:
                  </p>
                  <blockquote style={{ margin: "10px 0 0", background: "rgba(0, 0, 0, 0.25)", padding: "10px 14px", borderRadius: "8px", fontStyle: "italic", color: "#a7f3d0", fontSize: "0.85rem", borderLeft: "3px solid #10b981" }}>
                    "Congratulations! Your ward {submittedAppDetails?.studentFirstName} {submittedAppDetails?.studentLastName}'s application to {submittedAppDetails?.institutionName || "your school"} has been approved by the Headmaster. Please bring your ward to the campus Admissions Office with original birth certificates and academic transcripts for physical verification to finalize main admission."
                  </blockquote>
                </div>

                <button
                  type="button"
                  className="submit-btn"
                  style={{ background: "#10b981", color: "#000", fontWeight: "800", maxWidth: "320px", margin: "0 auto" }}
                  onClick={() => { setShowAdmissionModal(false); setAdmissionSubmitted(false); }}
                >
                  Return to Portal Home
                </button>
              </div>
            ) : (
              /* Admission Form */
              <form onSubmit={handleAdmissionSubmit}>
                {admissionError && (
                  <div style={{ background: "rgba(239, 68, 68, 0.2)", border: "1px solid #ef4444", color: "#fca5a5", padding: "10px 14px", borderRadius: "8px", marginBottom: "1.25rem", fontSize: "0.85rem" }}>
                    ⚠️ {admissionError}
                  </div>
                )}

                {/* Target Educational Institution Selector (Routes Live Applications Directly to School Tenant) */}
                <div style={{ marginBottom: "1.25rem", background: "rgba(56, 189, 248, 0.08)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "10px", padding: "12px" }}>
                  <label style={{ display: "block", fontSize: "0.82rem", color: "#38bdf8", fontWeight: "700", marginBottom: "6px" }}>
                    🏫 Select Target Institution / School Campus *
                  </label>
                  {publicInstitutions.length > 0 && loginMode !== "DEMO_SANDBOX" ? (
                    <select
                      className="filter-input"
                      style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.95)", border: "1px solid rgba(56, 189, 248, 0.45)", color: "#f8fafc", borderRadius: "8px", fontWeight: "600" }}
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
                    <div style={{ fontSize: "0.82rem", color: "#cbd5e1", fontWeight: "600" }}>
                      {loginMode === "DEMO_SANDBOX"
                        ? "🟡 Demo Sandbox Academy (Sovereign Evaluation Campus #1)"
                        : "🏫 GBS Primary Campus (Default Routing — Approved institutions appear automatically once active)"}
                    </div>
                  )}
                </div>

                {/* Section 1: Ward / Student Information */}
                <div style={{ marginBottom: "1.5rem" }}>
                  <h4 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 10px", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                    1. Student / Ward Demographics
                  </h4>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Ward First Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Julian"
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.studentFirstName}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, studentFirstName: e.target.value })}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Ward Last Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Doe"
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.studentLastName}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, studentLastName: e.target.value })}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Date of Birth *</label>
                      <input
                        type="date"
                        required
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.dateOfBirth}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, dateOfBirth: e.target.value })}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Gender *</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.gender}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, gender: e.target.value })}
                      >
                        <option value="MALE">Male</option>
                        <option value="FEMALE">Female</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Target Class / Level *</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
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
                        <option value="SHS 1 / Grade 10 - STEM & Science">SHS 1 / Grade 10 - STEM & Science</option>
                        <option value="SHS 2 / Grade 11 - Business & Finance">SHS 2 / Grade 11 - Business & Finance</option>
                        <option value="SHS 3 / Grade 12 - General Arts & Law">SHS 3 / Grade 12 - General Arts & Law</option>
                        <option value="Tertiary / University Level 100">Tertiary / University Level 100</option>
                        <option value="Tertiary / University Level 200">Tertiary / University Level 200</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Previous School Name</label>
                      <input
                        type="text"
                        placeholder="e.g. St. Jude Preparatory Academy"
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.previousSchool}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, previousSchool: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                {/* Section 2: Parent / Guardian Contact Information */}
                <div style={{ marginBottom: "1.5rem" }}>
                  <h4 style={{ fontSize: "0.95rem", color: "#fbbf24", margin: "0 0 10px", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                    2. Parent / Guardian Contact (Mandatory for Automated SMS & Notice)
                  </h4>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Guardian Full Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Marcus Doe"
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.guardianName}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, guardianName: e.target.value })}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#34d399", fontWeight: "700", marginBottom: "4px" }}>
                        Phone Contact (For Approval SMS Notice) *
                      </label>
                      <input
                        type="tel"
                        required
                        placeholder="e.g. +1-555-0199 or 0244123456"
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1.5px solid #10b981", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.guardianPhone}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, guardianPhone: e.target.value })}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Email Address</label>
                      <input
                        type="email"
                        placeholder="e.g. parent.marcus@gmail.com"
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.guardianEmail}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, guardianEmail: e.target.value })}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Relationship to Ward *</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.guardianRelationship}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, guardianRelationship: e.target.value })}
                      >
                        <option value="FATHER">Father</option>
                        <option value="MOTHER">Mother</option>
                        <option value="LEGAL_GUARDIAN">Legal Guardian</option>
                        <option value="SPONSOR">Corporate / Educational Sponsor</option>
                      </select>
                    </div>

                    <div style={{ gridColumn: "1 / -1" }}>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Physical Residential Address</label>
                      <input
                        type="text"
                        placeholder="e.g. 142 Oakridge Avenue, Silicon Valley / Greater Accra"
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.residentialAddress}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, residentialAddress: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Residency & Notes */}
                <div style={{ marginBottom: "1.5rem" }}>
                  <h4 style={{ fontSize: "0.95rem", color: "#a855f7", margin: "0 0 10px", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                    3. Residency & Enrolment Preferences
                  </h4>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Campus Residency</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.residencyType}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, residencyType: e.target.value })}
                      >
                        <option value="DAY_STUDENT">Day Student (Commuter)</option>
                        <option value="HOSTEL_BOARDING">Campus Hostel Boarding (Full Residency)</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Academic Program Focus</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={admissionForm.academicTrack}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, academicTrack: e.target.value })}
                      >
                        <option value="STEM & BILINGUAL">STEM & Bilingual Curriculum</option>
                        <option value="ARTS & HUMANITIES">Arts, Literature & Social Sciences</option>
                        <option value="BUSINESS & ICT">Business, Accounting & ICT</option>
                        <option value="GENERAL_SCIENCE">Pure Sciences & Pre-Medicine</option>
                      </select>
                    </div>

                    <div style={{ gridColumn: "1 / -1" }}>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Additional Academic Notes or Special Requirements</label>
                      <textarea
                        rows={2}
                        placeholder="e.g. Inquiring about scholarship considerations, athletic track, or dietary needs..."
                        className="filter-input"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px", resize: "vertical" }}
                        value={admissionForm.notes}
                        onChange={(e) => setAdmissionForm({ ...admissionForm, notes: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid rgba(255, 255, 255, 0.1)", paddingTop: "1.25rem", flexWrap: "wrap", gap: "10px" }}>
                  <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                    🔒 Application will be held in <strong>PENDING</strong> status until Headmaster decision.
                  </span>
                  <div style={{ display: "flex", gap: "10px" }}>
                    <button
                      type="button"
                      onClick={() => setShowAdmissionModal(false)}
                      style={{ padding: "10px 18px", borderRadius: "8px", background: "rgba(255, 255, 255, 0.1)", border: "none", color: "#cbd5e1", cursor: "pointer", fontSize: "0.85rem" }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={admissionSubmitting}
                      style={{ padding: "10px 24px", borderRadius: "8px", background: "linear-gradient(135deg, #f59e0b 0%, #10b981 100%)", border: "none", color: "#000", fontWeight: "800", cursor: "pointer", fontSize: "0.88rem" }}
                    >
                      {admissionSubmitting ? "Routing to Headmaster..." : "📤 Submit Admission Application"}
                    </button>
                  </div>
                </div>
              </form>
            )}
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
