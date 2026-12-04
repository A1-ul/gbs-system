import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import apiClient from "../../../../../api/client/apiClient";
import GBSDashboardBlueprintShell from "../../../../../components/common/GBSDashboardBlueprintShell";
import ExamVettingHubPanel from "../../../../../components/common/ExamVettingHubPanel";
import StudentDefaultersCompliancePanel from "../../../../../components/common/StudentDefaultersCompliancePanel";
import HeadmasterStaffAttendanceView from "../../../../../components/common/HeadmasterStaffAttendanceView";
import SchoolStationeryHubPanel from "../../../../../components/common/SchoolStationeryHubPanel";
import UniversityOperationsPanel from "../../../../../components/common/UniversityOperationsPanel";
import CCTVFootageDecisionModal from "../../../../../components/common/CCTVFootageDecisionModal";
import CCTVRecordedVaultSection from "../../../../../components/common/CCTVRecordedVaultSection";
import UniversalDigitalIDCardModal from "../../../../../components/common/UniversalDigitalIDCardModal";
import { acquireCameraStream, attachStreamToVideo, stopMediaStream } from "../../../../../utils/universalCameraEngine";
import { startCctvAutoRecording, formatRecordingDuration } from "../../../../../utils/cctvAutoRecorder";
import { clearAuthStorage } from "../../../../../utils/tokenStorage";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../../../utils/schoolBranding";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";

/**
 * InstitutionalPositionDashboard
 * Dedicated working executive & departmental workspace for EVERY position created by
 * the Headmaster or Chancellor (e.g., Assistant Headmaster, Vice Chancellor,
 * Head of Department, Head of Academics, Examinations Officer, Dean of Students, etc.).
 * Dynamically exposes all real operational modules authorized by the Headmaster/Chancellor.
 * Strictly zero HTML title tooltips.
 */
export default function InstitutionalPositionDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const { activeTab, setActiveTab } = useDashboardTabSync("overview", "gbs_position_active_tab");

  const currentUser = (() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_user") || "{}");
    } catch {
      return {};
    }
  })();

  const userRole = String(currentUser?.role || "").toUpperCase();
  const isHeadmasterPreview = ["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "DEVELOPER"].includes(userRole);

  const [loading, setLoading] = useState(true);
  const hasLoadedOfficeRef = useRef(false);
  const [assignedPositions, setAssignedPositions] = useState([]);
  const [selectedPositionId, setSelectedPositionId] = useState("");
  const [workLogs, setWorkLogs] = useState([]);
  const [capabilitiesCatalog, setCapabilitiesCatalog] = useState([]);
  const [showIdCardModal, setShowIdCardModal] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Departmental Directives & Official Report Form
  const [logForm, setLogForm] = useState({
    entryType: "OFFICIAL_REPORT",
    priority: "NORMAL",
    title: "",
    targetAudience: "Headmaster / Chancellor",
    summary: ""
  });
  const [submittingLog, setSubmittingLog] = useState(false);

  // Delegated Module Live Data States
  const [classesList, setClassesList] = useState([]);
  const [newClassForm, setNewClassForm] = useState({ name: "", level: "", section: "A" });
  const [admissionsList, setAdmissionsList] = useState([]);
  const [staffQueue, setStaffQueue] = useState([]);
  const [circularsList, setCircularsList] = useState([]);
  const [circularForm, setCircularForm] = useState({ title: "", content: "", targetAudience: "ALL" });
  const [invoicesList, setInvoicesList] = useState([]);

  // Delegated CCTV Auto-Recording State (when position holds CAMPUS_SAFETY_CCTV)
  const [cctvCamOn, setCctvCamOn] = useState(false);
  const [cctvElapsed, setCctvElapsed] = useState(0);
  const [pendingCctvFootage, setPendingCctvFootage] = useState(null);
  const [cctvVaultRefresh, setCctvVaultRefresh] = useState(0);
  const cctvVideoRef = useRef(null);
  const cctvCanvasRef = useRef(null);
  const cctvStreamRef = useRef(null);
  const cctvRecorderRef = useRef(null);

  const notify = useCallback((message, isErr = false) => {
    setFeedback({ type: isErr ? "error" : "success", message });
    if (typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
      window.showGBSOpenNotice(message, isErr ? "error" : "success", "INSTITUTIONAL POSITION OFFICE");
    }
  }, []);

  const loadMyOffice = useCallback(async ({ silent = false } = {}) => {
    if (!hasLoadedOfficeRef.current && !silent) {
      setLoading(true);
    }
    try {
      const params = new URLSearchParams(location.search);
      const queryPosId = params.get("positionId");

      const myRes = await apiClient.get("/positions/my-office");
      const data = myRes?.data?.data || {};
      let list = Array.isArray(data.assignedPositions) ? data.assignedPositions : [];
      setCapabilitiesCatalog(Array.isArray(data.capabilitiesCatalog) ? data.capabilitiesCatalog : []);
      setWorkLogs(Array.isArray(data.workLogs) ? data.workLogs : []);

      // If Headmaster/Chancellor opened a created position directly to inspect it
      if ((list.length === 0 || queryPosId) && isHeadmasterPreview) {
        const allRes = await apiClient.get("/positions");
        const allPos = Array.isArray(allRes?.data?.data?.positions) ? allRes.data.data.positions : [];
        const mapped = allPos.map((p) => ({
          positionId: p.id,
          title: p.title,
          code: p.code,
          category: p.category,
          department: p.department,
          reportsTo: p.reportsTo,
          mandate: p.mandate,
          capabilities: Array.isArray(p.capabilities) ? p.capabilities : ["DEPARTMENT_WORKFLOW"],
          appointedBy: p.createdByName || "Headmaster / Chancellor",
          appointedAt: p.createdAt,
          isPreviewMode: true
        }));
        if (mapped.length > 0) {
          list = mapped;
        }
      }

      setAssignedPositions(list);
      if (queryPosId && list.some((p) => String(p.positionId) === String(queryPosId))) {
        setSelectedPositionId(queryPosId);
      } else if (list.length > 0) {
        setSelectedPositionId((prev) => (prev && list.some((p) => p.positionId === prev) ? prev : list[0].positionId));
      }
      hasLoadedOfficeRef.current = true;
    } catch (err) {
      notify(err?.response?.data?.message || "Unable to load your institutional position office.", true);
    } finally {
      setLoading(false);
    }
  }, [location.search, isHeadmasterPreview, notify]);

  useEffect(() => {
    loadMyOffice();
  }, [loadMyOffice]);

  const activePosition = assignedPositions.find((p) => String(p.positionId) === String(selectedPositionId)) || assignedPositions[0] || null;
  const activeCapabilities = new Set(activePosition?.capabilities || ["DEPARTMENT_WORKFLOW"]);

  const hasCap = (capId) => isHeadmasterPreview || activeCapabilities.has(capId);

  // Load delegated module data when switching tabs
  useEffect(() => {
    if (!activePosition) return;
    if (activeTab === "academics" && hasCap("ACADEMICS_CLASSES")) {
      apiClient.get("/academics/classes").then((r) => {
        const list = r?.data?.data?.classes || r?.data?.data || [];
        setClassesList(Array.isArray(list) ? list : []);
      }).catch(() => { });
    }
    if (activeTab === "admissions" && hasCap("ADMISSIONS_INTAKE")) {
      apiClient.get("/admissions").then((r) => {
        const list = r?.data?.data?.applications || r?.data?.data || [];
        setAdmissionsList(Array.isArray(list) ? list : []);
      }).catch(() => { });
    }
    if (activeTab === "staffApplications" && hasCap("STAFF_APPLICATIONS")) {
      apiClient.get("/users/staff-applications").then((r) => {
        const q = r?.data?.data || {};
        setStaffQueue(Array.isArray(q.pending) ? q.pending : Array.isArray(q.pendingStaff) ? q.pendingStaff : []);
      }).catch(() => { });
    }
    if (activeTab === "circulars" && hasCap("CIRCULARS_COMMS")) {
      apiClient.get("/communication/announcements").then((r) => {
        const list = r?.data?.data?.announcements || r?.data?.data || [];
        setCircularsList(Array.isArray(list) ? list : []);
      }).catch(() => { });
    }
    if (activeTab === "finance" && hasCap("FINANCE_OVERSIGHT")) {
      apiClient.get("/finance/invoices").then((r) => {
        const list = r?.data?.data?.invoices || r?.data?.data || [];
        setInvoicesList(Array.isArray(list) ? list : []);
      }).catch(() => { });
    }
  }, [activeTab, activePosition?.positionId]);

  // CCTV timer & canvas loop when position CCTV camera is turned ON
  useEffect(() => {
    if (!cctvCamOn) return undefined;
    const t = setInterval(() => setCctvElapsed((s) => s + 1), 1000);
    let rafId;
    let tick = 0;
    const draw = () => {
      tick += 1;
      const canvas = cctvCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.fillStyle = "#0b1528";
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "rgba(56, 189, 248, 0.16)";
          for (let x = 0; x < w; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
          ctx.strokeStyle = "#34d399";
          ctx.lineWidth = 2;
          ctx.strokeRect(((tick * 1.4) % (w - 80)) + 20, 60, 46, 56);
          ctx.fillStyle = "rgba(2,6,23,0.85)";
          ctx.fillRect(0, 0, w, 26);
          ctx.fillStyle = "#ef4444";
          ctx.beginPath(); ctx.arc(14, 13, 5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.font = "bold 11px monospace";
          ctx.fillText(`AUTO-REC • ${activePosition?.code || "POS-CCTV"} • ${new Date().toLocaleTimeString()}`, 26, 17);
        }
      }
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => {
      clearInterval(t);
      cancelAnimationFrame(rafId);
    };
  }, [cctvCamOn, activePosition?.code]);

  const handleTogglePositionCctv = async () => {
    if (cctvCamOn) {
      const session = cctvRecorderRef.current;
      cctvRecorderRef.current = null;
      const footage = session ? await session.stopAndFinalize() : null;
      if (cctvStreamRef.current) {
        stopMediaStream(cctvStreamRef.current, cctvVideoRef.current);
        cctvStreamRef.current = null;
      }
      setCctvCamOn(false);
      setCctvElapsed(0);
      if (footage) setPendingCctvFootage(footage);
      return;
    }

    let liveStream = null;
    try {
      const acquired = await acquireCameraStream({ facingMode: "environment", audio: false, width: 1280, height: 720, timeoutMs: 4500 });
      liveStream = acquired?.stream || null;
    } catch {
      liveStream = null;
    }
    cctvStreamRef.current = liveStream;
    setCctvCamOn(true);
    setCctvElapsed(0);
    setTimeout(() => {
      if (liveStream && cctvVideoRef.current) {
        attachStreamToVideo(cctvVideoRef.current, liveStream, { muted: true });
      }
      cctvRecorderRef.current = startCctvAutoRecording({
        stream: liveStream,
        canvasEl: cctvCanvasRef.current,
        cameraCode: activePosition?.code || "CAM-POS-01",
        cameraName: `${activePosition?.title || "Position"} Security Camera`,
        location: activePosition?.department || "Campus Security Desk",
        captureMode: liveStream ? "HARDWARE_OPTICAL_CAMERA" : "CAMPUS_CHANNEL_FEED"
      });
    }, 120);
    notify("🔴 CCTV Camera turned ON — Automatic recording started! Turn camera OFF to Save or Ignore footage.");
  };

  const handleSubmitWorkLog = async (e) => {
    e.preventDefault();
    if (!logForm.title.trim() || !logForm.summary.trim()) {
      notify("Please enter both a subject title and detailed summary.", true);
      return;
    }
    setSubmittingLog(true);
    try {
      const res = await apiClient.post("/positions/work-logs", {
        ...logForm,
        positionId: activePosition?.positionId
      });
      notify(res?.data?.message || "Official position report submitted!");
      setLogForm({
        entryType: "OFFICIAL_REPORT",
        priority: "NORMAL",
        title: "",
        targetAudience: activePosition?.reportsTo || "Headmaster / Chancellor",
        summary: ""
      });
      await loadMyOffice({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to submit position report.", true);
    } finally {
      setSubmittingLog(false);
    }
  };

  const handleCreateClass = async (e) => {
    e.preventDefault();
    if (!newClassForm.name.trim()) return;
    try {
      await apiClient.post("/academics/classes", newClassForm);
      notify(`Class "${newClassForm.name}" created from ${activePosition?.title} office!`);
      setNewClassForm({ name: "", level: "", section: "A" });
      const r = await apiClient.get("/academics/classes");
      setClassesList(r?.data?.data?.classes || r?.data?.data || []);
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to create class.", true);
    }
  };

  const handleAdmissionDecision = async (appId, action) => {
    try {
      await apiClient.post(`/admissions/${appId}/${action}`, {
        notes: `Processed by ${activePosition?.title || "Appointed Position Office"}`
      });
      notify(`Admission application #${appId} ${action === "approve" ? "approved" : "rejected"}.`);
      const r = await apiClient.get("/admissions");
      setAdmissionsList(r?.data?.data?.applications || r?.data?.data || []);
    } catch (err) {
      notify(err?.response?.data?.message || `Failed to ${action} application.`, true);
    }
  };

  const handleApprovePendingStaff = async (member) => {
    try {
      await apiClient.post("/users/approve-staff", { staffId: member.id, email: member.email });
      notify(`Staff account ${member.email} approved via ${activePosition?.title}!`);
      setStaffQueue((prev) => prev.filter((s) => s.id !== member.id));
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to approve staff member.", true);
    }
  };

  const handlePublishCircular = async (e) => {
    e.preventDefault();
    if (!circularForm.title.trim() || !circularForm.content.trim()) return;
    try {
      await apiClient.post("/communication/announcements", {
        title: `[${activePosition?.title}] ${circularForm.title.trim()}`,
        content: circularForm.content.trim(),
        targetAudience: circularForm.targetAudience
      });
      notify(`Official circular published from ${activePosition?.title}!`);
      setCircularForm({ title: "", content: "", targetAudience: "ALL" });
      const r = await apiClient.get("/communication/announcements");
      setCircularsList(r?.data?.data?.announcements || r?.data?.data || []);
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to publish circular.", true);
    }
  };

  const returnToBasePortalPath = () => {
    if (["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL"].includes(userRole)) return "/portal/admin/dashboard";
    if (userRole === "DEVELOPER") return "/developer-control-center/dashboard";
    if (["CLINIC_DOCTOR", "CLINIC_NURSE", "DOCTOR", "NURSE"].includes(userRole)) return "/portal/clinic/dashboard";
    if (userRole) return `/portal/${userRole.toLowerCase()}/dashboard`;
    return "/login";
  };

  // Build dynamic sidebar menu matching Headmaster-granted capabilities
  const menuItems = [
    { id: "overview", label: "Position Command Overview", icon: "🏛️", group: "Official Office", description: "Official appointment charter, mandate & granted institutional powers" },
    { id: "directives", label: "Directives & Official Reports", icon: "📋", group: "Official Office", badge: workLogs.length || null, description: "Issue departmental directives and submit reports to Headmaster / Chancellor" }
  ];
  if (hasCap("ACADEMICS_CLASSES")) {
    menuItems.push({ id: "academics", label: "Classes & Curriculum", icon: "📚", group: "Academic Governance", description: "Manage institutional classes, courses & academic operations" });
  }
  if (hasCap("EXAM_VETTING")) {
    menuItems.push({ id: "examVetting", label: "Exam Vetting Desk", icon: "📝", group: "Academic Governance", description: "Inspect and approve teacher-submitted examinations" });
  }
  if (hasCap("DEFAULTERS_COMPLIANCE")) {
    menuItems.push({ id: "defaulters", label: "Defaulters Compliance", icon: "⚠️", group: "Academic Governance", description: "Track missed exams, unsubmitted work & absentees" });
  }
  if (hasCap("ADMISSIONS_INTAKE")) {
    menuItems.push({ id: "admissions", label: "Admissions Intake", icon: "📂", group: "Institutional Operations", description: "Review & process student admissions applications" });
  }
  if (hasCap("STAFF_APPLICATIONS")) {
    menuItems.push({ id: "staffApplications", label: "Staff Applications", icon: "👥", group: "Institutional Operations", description: "Review & approve pending institutional staff applications" });
  }
  if (hasCap("ATTENDANCE_AUDIT")) {
    menuItems.push({ id: "attendance", label: "Staff Clock-In Audit", icon: "⏱️", group: "Institutional Operations", description: "Verify staff workplace arrival proofs & attendance" });
  }
  if (hasCap("CIRCULARS_COMMS")) {
    menuItems.push({ id: "circulars", label: "Official Circulars", icon: "📢", group: "Communications", description: "Publish official notices & circulars across the institution" });
  }
  if (hasCap("FINANCE_OVERSIGHT")) {
    menuItems.push({ id: "finance", label: "Financial Audit View", icon: "💳", group: "Finance & Supplies", description: "Inspect institutional fee invoices & financial summaries" });
  }
  if (hasCap("STATIONERY_DESK")) {
    menuItems.push({ id: "stationery", label: "Stationery Oversight", icon: "🎒", group: "Finance & Supplies", description: "Review institutional stationery catalog & requests" });
  }
  if (hasCap("CAMPUS_SAFETY_CCTV")) {
    menuItems.push({ id: "cctv", label: "Campus CCTV & Auto-Rec", icon: "📹", group: "Safety & Campus", description: "Turn CCTV cameras ON for automatic recording & manage footage vault" });
  }

  const kpis = [
    { label: "Active Position", value: activePosition?.code || "OFFICE", meta: activePosition?.title || "Loading...", icon: "🏛️", onClick: () => setActiveTab("overview") },
    { label: "Granted Powers", value: `${(activePosition?.capabilities || []).length} Modules`, meta: activePosition?.department || "Institution", icon: "🔐", onClick: () => setActiveTab("overview") },
    { label: "Official Reports", value: `${workLogs.length}`, meta: "Directives & Executive Submissions", icon: "📋", onClick: () => setActiveTab("directives") },
    { label: "Reporting Line", value: "Active", meta: `Reports to ${activePosition?.reportsTo || "Headmaster / Chancellor"}`, icon: "👑", onClick: () => setActiveTab("directives") }
  ];

  const handleLogout = () => {
    clearAuthStorage();
    sessionStorage.clear();
    navigate("/login");
  };

  if (!loading && !activePosition) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#2D0303", padding: "20px", fontFamily: "'Times New Roman', Times, Georgia, serif" }}>
        <div style={{ maxWidth: "520px", width: "100%", background: "#FFFFFF", border: "2.5px solid #D4AF37", borderRadius: "16px", padding: "28px", textAlign: "center", color: "#111827" }}>
          <div style={{ fontSize: "2.5rem", marginBottom: "10px" }}>🏛️</div>
          <h2 style={{ margin: "0 0 8px", color: "#4A0404" }}>No Active Institutional Position Assigned</h2>
          <p style={{ color: "#475569", fontSize: "0.92rem", lineHeight: 1.55, marginBottom: "18px" }}>
            Your account does not currently hold an active Headmaster- or Chancellor-created institutional position. Please contact your Headmaster / Chancellor or return to your primary dashboard.
          </p>
          <button
            type="button"
            onClick={() => navigate(returnToBasePortalPath())}
            style={{ background: "#4A0404", color: "#FFFFFF", border: "2px solid #D4AF37", borderRadius: "10px", padding: "10px 20px", fontWeight: 900, cursor: "pointer" }}
          >
            ← Return to My Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="gbs-bp-light-surface">
      <GBSDashboardBlueprintShell
        role={userRole || "STAFF"}
        roleLabel={activePosition?.title || "Institutional Position Office"}
        currentUser={currentUser}
        schoolNameOverride={getActiveSchoolName(currentUser)}
        schoolLogoOverride={getActiveSchoolLogo()}
        heroSubtitle={`${activePosition?.department || "Institutional Office"} • Code: ${activePosition?.code || "POS"} • Reports To: ${activePosition?.reportsTo || "Headmaster / Chancellor"}`}
        kpis={kpis}
        menuItems={menuItems}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchPlaceholder="Search position duties, modules, reports..."
        onOpenIdCard={() => setShowIdCardModal(true)}
        onLogout={handleLogout}
        testId="institutional-position-dashboard"
        extraTopActions={
          <button
            type="button"
            className="gbs-bp-top-btn gold"
            onClick={() => navigate(returnToBasePortalPath())}
          >
            ← Return to {isHeadmasterPreview ? "Headmaster Command" : `${userRole || "My"} Portal`}
          </button>
        }
      >
        {feedback && (
          <div
            style={{
              padding: "11px 14px",
              borderRadius: "10px",
              marginBottom: "14px",
              background: feedback.type === "error" ? "#FEF2F2" : "#ECFDF5",
              border: `1.5px solid ${feedback.type === "error" ? "#DC2626" : "#059669"}`,
              color: feedback.type === "error" ? "#991B1B" : "#065F46",
              fontWeight: 800,
              fontSize: "0.86rem"
            }}
          >
            {feedback.type === "error" ? "⚠️" : "✅"} {feedback.message}
          </div>
        )}

        {/* Multi-Position Switcher if user holds more than 1 position */}
        {assignedPositions.length > 1 && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginBottom: "14px", background: "#FEF9E7", border: "1.5px solid #D4AF37", borderRadius: "10px", padding: "10px 14px" }}>
            <strong style={{ color: "#4A0404", fontSize: "0.82rem" }}>Switch Active Office:</strong>
            {assignedPositions.map((p) => (
              <button
                key={p.positionId}
                type="button"
                onClick={() => setSelectedPositionId(p.positionId)}
                style={{
                  padding: "6px 12px",
                  borderRadius: "8px",
                  border: String(activePosition?.positionId) === String(p.positionId) ? "2px solid #D4AF37" : "1px solid #CBD5E1",
                  background: String(activePosition?.positionId) === String(p.positionId) ? "#4A0404" : "#FFFFFF",
                  color: String(activePosition?.positionId) === String(p.positionId) ? "#FFFFFF" : "#111827",
                  fontWeight: 800,
                  fontSize: "0.8rem",
                  cursor: "pointer"
                }}
              >
                🏛️ {p.title}
              </button>
            ))}
          </div>
        )}

        {/* TAB: OVERVIEW */}
        {activeTab === "overview" && activePosition && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.5rem", color: "#111827" }}>
            <div style={{ borderBottom: "2px solid #F3E5AB", paddingBottom: "12px", marginBottom: "14px" }}>
              <span style={{ background: "#4A0404", color: "#FEF3C7", padding: "3px 10px", borderRadius: "6px", fontSize: "0.75rem", fontWeight: 800 }}>
                OFFICIAL INSTITUTIONAL CHARTER • {activePosition.code}
              </span>
              <h2 style={{ margin: "8px 0 4px", color: "#4A0404", fontSize: "1.35rem", fontWeight: 900 }}>
                {activePosition.title}
              </h2>
              <div style={{ fontSize: "0.88rem", color: "#475569" }}>
                Department / Unit: <strong>{activePosition.department}</strong> • Reports To: <strong>{activePosition.reportsTo}</strong> • Appointed By: <strong>{activePosition.appointedBy}</strong>
              </div>
            </div>

            <div style={{ background: "#FEF9E7", border: "1.5px solid #D4AF37", borderRadius: "10px", padding: "14px", marginBottom: "16px" }}>
              <div style={{ fontSize: "0.78rem", fontWeight: 900, color: "#4A0404", textTransform: "uppercase", marginBottom: "4px" }}>
                Official Mandate &amp; Responsibilities
              </div>
              <p style={{ margin: 0, fontSize: "0.92rem", color: "#1E293B", lineHeight: 1.6 }}>
                {activePosition.mandate}
              </p>
            </div>

            <h3 style={{ margin: "0 0 10px", color: "#4A0404", fontSize: "1rem", fontWeight: 900 }}>
              🔐 Your Active Operational Powers &amp; Quick Access
            </h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "10px" }}>
              {(activePosition.capabilities || []).map((capId) => {
                const capInfo = capabilitiesCatalog.find((c) => c.id === capId);
                return (
                  <div
                    key={capId}
                    style={{
                      background: "#F8FAFC",
                      border: "1.5px solid #CBD5E1",
                      borderLeft: "4px solid #4A0404",
                      borderRadius: "9px",
                      padding: "10px 12px"
                    }}
                  >
                    <strong style={{ color: "#111827", fontSize: "0.86rem", display: "block" }}>
                      ✓ {capInfo ? capInfo.label : capId}
                    </strong>
                    <span style={{ fontSize: "0.77rem", color: "#475569", lineHeight: 1.4 }}>
                      {capInfo ? capInfo.description : "Authorized institutional module."}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB: DIRECTIVES & OFFICIAL REPORTS */}
        {activeTab === "directives" && activePosition && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "16px" }}>
            <form onSubmit={handleSubmitWorkLog} style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
              <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>
                📝 File Official Report or Issue Departmental Directive ({activePosition.title})
              </h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", marginBottom: "10px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, marginBottom: "4px" }}>Submission Type</label>
                  <select
                    value={logForm.entryType}
                    onChange={(e) => setLogForm({ ...logForm, entryType: e.target.value })}
                    style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                  >
                    <option value="OFFICIAL_REPORT">Official Position Report (to Headmaster / Chancellor)</option>
                    <option value="DEPARTMENT_DIRECTIVE">Departmental Directive / Action Item</option>
                    <option value="ACADEMIC_ACTION">Academic Inspection / Quality Action</option>
                    <option value="ESCALATION">Urgent Executive Escalation</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, marginBottom: "4px" }}>Priority</label>
                  <select
                    value={logForm.priority}
                    onChange={(e) => setLogForm({ ...logForm, priority: e.target.value })}
                    style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, marginBottom: "4px" }}>Target Recipient</label>
                  <input
                    type="text"
                    value={logForm.targetAudience}
                    onChange={(e) => setLogForm({ ...logForm, targetAudience: e.target.value })}
                    style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                  />
                </div>
              </div>
              <div style={{ marginBottom: "10px" }}>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, marginBottom: "4px" }}>Subject / Title *</label>
                <input
                  type="text"
                  required
                  value={logForm.title}
                  onChange={(e) => setLogForm({ ...logForm, title: e.target.value })}
                  placeholder="e.g. Week 6 Academic Department Audit & Exam Readiness Report"
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                />
              </div>
              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, marginBottom: "4px" }}>Detailed Report / Directive *</label>
                <textarea
                  rows={4}
                  required
                  value={logForm.summary}
                  onChange={(e) => setLogForm({ ...logForm, summary: e.target.value })}
                  placeholder="Provide full operational findings, decisions taken, and recommendations..."
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box", fontFamily: "inherit" }}
                />
              </div>
              <button
                type="submit"
                disabled={submittingLog}
                style={{ padding: "10px 20px", borderRadius: "10px", border: "2px solid #D4AF37", background: "#4A0404", color: "#FFFFFF", fontWeight: 900, cursor: "pointer" }}
              >
                {submittingLog ? "⏳ Submitting..." : "📤 Submit Official Record"}
              </button>
            </form>

            <div style={{ background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
              <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>
                🗂️ Position Activity &amp; Reports Ledger ({workLogs.length})
              </h3>
              {workLogs.length === 0 ? (
                <div style={{ color: "#64748B", fontSize: "0.88rem" }}>No reports or directives submitted yet.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {workLogs.map((log) => (
                    <div key={log.id} style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderLeft: "4px solid #4A0404", borderRadius: "9px", padding: "12px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                        <strong style={{ color: "#111827" }}>{log.title}</strong>
                        <span style={{ background: "#FEF9E7", border: "1px solid #D4AF37", color: "#4A0404", padding: "2px 9px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800 }}>
                          {log.status}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#475569", margin: "4px 0" }}>
                        {log.positionTitle} • {log.entryType} • {new Date(log.createdAt).toLocaleString()}
                      </div>
                      <p style={{ margin: "6px 0", fontSize: "0.86rem", color: "#1E293B" }}>{log.summary}</p>
                      {log.headmasterRemark && (
                        <div style={{ background: "#ECFDF5", color: "#065F46", padding: "6px 10px", borderRadius: "6px", fontSize: "0.8rem" }}>
                          <strong>Executive Response ({log.reviewedBy}):</strong> {log.headmasterRemark}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: EXAM VETTING */}
        {activeTab === "examVetting" && hasCap("EXAM_VETTING") && (
          <ExamVettingHubPanel mode="HEADMASTER" currentUser={currentUser} onFeedback={(msg, isErr) => notify(msg, isErr)} />
        )}

        {/* TAB: DEFAULTERS COMPLIANCE */}
        {activeTab === "defaulters" && hasCap("DEFAULTERS_COMPLIANCE") && (
          <StudentDefaultersCompliancePanel mode="HEADMASTER" currentUser={currentUser} onFeedback={(msg, isErr) => notify(msg, isErr)} />
        )}

        {/* TAB: ACADEMICS & CLASSES */}
        {activeTab === "academics" && hasCap("ACADEMICS_CLASSES") && (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
              <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>📚 Classes &amp; Courses Management ({classesList.length})</h3>
              <form onSubmit={handleCreateClass} style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
                <input
                  type="text"
                  required
                  placeholder="Class / Course Name (e.g. SHS 2 Science)"
                  value={newClassForm.name}
                  onChange={(e) => setNewClassForm({ ...newClassForm, name: e.target.value })}
                  style={{ flex: "1 1 200px", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                />
                <input
                  type="text"
                  placeholder="Level / Grade (e.g. Level 200)"
                  value={newClassForm.level}
                  onChange={(e) => setNewClassForm({ ...newClassForm, level: e.target.value })}
                  style={{ flex: "1 1 150px", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                />
                <button type="submit" style={{ padding: "9px 16px", borderRadius: "8px", border: "2px solid #D4AF37", background: "#4A0404", color: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}>
                  ➕ Add Class
                </button>
              </form>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "10px" }}>
                {classesList.map((cls) => (
                  <div key={cls.id || cls.name} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: "8px", padding: "10px" }}>
                    <strong style={{ color: "#4A0404" }}>{cls.name}</strong>
                    <div style={{ fontSize: "0.78rem", color: "#475569" }}>Level: {cls.level || "Standard"} • Section: {cls.section || "A"}</div>
                  </div>
                ))}
              </div>
            </div>
            <UniversityOperationsPanel userRole="ADMIN" currentUser={currentUser} onFeedback={(msg, isErr) => notify(msg, isErr)} />
          </div>
        )}

        {/* TAB: ADMISSIONS INTAKE */}
        {activeTab === "admissions" && hasCap("ADMISSIONS_INTAKE") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>📂 Student Admissions Review Desk ({admissionsList.length})</h3>
            {admissionsList.length === 0 ? (
              <div style={{ color: "#64748B" }}>No admissions applications currently in queue.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {admissionsList.map((app) => (
                  <div key={app.id} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: "9px", padding: "12px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <div>
                      <strong>{app.studentFirstName || app.firstName} {app.studentLastName || app.lastName}</strong>
                      <div style={{ fontSize: "0.8rem", color: "#475569" }}>
                        Track: {app.targetClassTier || app.targetGradeLevel || "General"} • Guardian: {app.guardianName || "N/A"} ({app.guardianPhone || "N/A"}) • Status: <strong>{app.status || "PENDING"}</strong>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button type="button" onClick={() => handleAdmissionDecision(app.id, "approve")} style={{ padding: "7px 12px", borderRadius: "7px", border: "none", background: "#059669", color: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}>
                        ✅ Approve
                      </button>
                      <button type="button" onClick={() => handleAdmissionDecision(app.id, "reject")} style={{ padding: "7px 12px", borderRadius: "7px", border: "1px solid #DC2626", background: "#FEF2F2", color: "#991B1B", fontWeight: 800, cursor: "pointer" }}>
                        ✕ Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: STAFF APPLICATIONS */}
        {activeTab === "staffApplications" && hasCap("STAFF_APPLICATIONS") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>👥 Pending Staff Applications ({staffQueue.length})</h3>
            {staffQueue.length === 0 ? (
              <div style={{ color: "#64748B" }}>No pending staff applications awaiting approval.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {staffQueue.map((m) => (
                  <div key={m.id || m.email} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: "9px", padding: "12px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <div>
                      <strong>{m.firstName} {m.lastName}</strong> ({m.role})
                      <div style={{ fontSize: "0.8rem", color: "#475569" }}>{m.email} • {m.phone || "No phone"}</div>
                    </div>
                    <button type="button" onClick={() => handleApprovePendingStaff(m)} style={{ padding: "7px 14px", borderRadius: "8px", border: "none", background: "#059669", color: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}>
                      ✅ Approve Staff
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: ATTENDANCE AUDIT */}
        {activeTab === "attendance" && hasCap("ATTENDANCE_AUDIT") && (
          <HeadmasterStaffAttendanceView currentUser={currentUser} onFeedback={(msg, isErr) => notify(msg, isErr)} />
        )}

        {/* TAB: OFFICIAL CIRCULARS */}
        {activeTab === "circulars" && hasCap("CIRCULARS_COMMS") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>📢 Publish Institutional Circular ({activePosition?.title})</h3>
            <form onSubmit={handlePublishCircular} style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "16px" }}>
              <input
                type="text"
                required
                placeholder="Circular Headline *"
                value={circularForm.title}
                onChange={(e) => setCircularForm({ ...circularForm, title: e.target.value })}
                style={{ padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
              />
              <textarea
                rows={3}
                required
                placeholder="Write the official institutional notice..."
                value={circularForm.content}
                onChange={(e) => setCircularForm({ ...circularForm, content: e.target.value })}
                style={{ padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", fontFamily: "inherit" }}
              />
              <button type="submit" style={{ alignSelf: "flex-start", padding: "9px 18px", borderRadius: "8px", border: "2px solid #D4AF37", background: "#4A0404", color: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}>
                📢 Publish Circular
              </button>
            </form>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {circularsList.map((c, idx) => (
                <div key={c.id || idx} style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: "8px", padding: "10px" }}>
                  <strong>{c.title}</strong>
                  <p style={{ margin: "4px 0 0", fontSize: "0.84rem", color: "#334155" }}>{c.content || c.message}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB: FINANCE OVERSIGHT */}
        {activeTab === "finance" && hasCap("FINANCE_OVERSIGHT") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>💳 Financial Invoices &amp; Audit Visibility ({invoicesList.length})</h3>
            {invoicesList.length === 0 ? (
              <div style={{ color: "#64748B" }}>No fee invoices available for display.</div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "10px" }}>
                {invoicesList.slice(0, 24).map((inv, idx) => (
                  <div key={inv.id || idx} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: "9px", padding: "10px" }}>
                    <strong style={{ color: "#4A0404" }}>{inv.invoiceNumber || `INV-${inv.id}`}</strong>
                    <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px" }}>
                      Amount: <strong>{inv.amount || inv.totalAmount || 0}</strong> • Status: <strong>{inv.status || "OPEN"}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: STATIONERY */}
        {activeTab === "stationery" && hasCap("STATIONERY_DESK") && (
          <SchoolStationeryHubPanel userRole={userRole || "STAFF"} currentUser={currentUser} />
        )}

        {/* TAB: CAMPUS CCTV & AUTO-RECORDING */}
        {activeTab === "cctv" && hasCap("CAMPUS_SAFETY_CCTV") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "12px" }}>
              <div>
                <h3 style={{ margin: 0, color: "#4A0404", fontWeight: 900 }}>📹 Delegated Campus CCTV Surveillance &amp; Auto-Recording</h3>
                <div style={{ fontSize: "0.82rem", color: "#475569" }}>
                  Turning the CCTV camera ON automatically starts video recording; turning it OFF asks you to Save or Ignore footage.
                </div>
              </div>
              <button
                type="button"
                data-no-hud-notice="true"
                onClick={handleTogglePositionCctv}
                style={{
                  padding: "10px 18px",
                  borderRadius: "10px",
                  border: "none",
                  background: cctvCamOn ? "#DC2626" : "#059669",
                  color: "#FFFFFF",
                  fontWeight: 900,
                  cursor: "pointer"
                }}
              >
                {cctvCamOn ? `⏹️ Turn Camera OFF (AUTO-REC ${formatRecordingDuration(cctvElapsed)})` : "🔴 Turn CCTV Camera ON (Auto-Record)"}
              </button>
            </div>

            <div style={{ position: "relative", width: "100%", height: "300px", background: "#020617", borderRadius: "12px", overflow: "hidden", border: "2px solid #4A0404" }}>
              {cctvCamOn && (
                <video ref={cctvVideoRef} autoPlay playsInline muted style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", zIndex: 2 }} />
              )}
              <canvas ref={cctvCanvasRef} width={640} height={320} style={{ width: "100%", height: "100%", display: "block", objectFit: "cover" }} />
              {!cctvCamOn && (
                <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#E2E8F0", fontWeight: 800, background: "rgba(2,6,23,0.75)" }}>
                  📷 CCTV Camera Standby — Click &ldquo;Turn CCTV Camera ON&rdquo; to Start Live Feed &amp; Automatic Recording
                </div>
              )}
            </div>

            <CCTVRecordedVaultSection
              refreshSignal={cctvVaultRefresh}
              onFeedback={(msg, isErr) => notify(msg, isErr)}
            />
          </div>
        )}
      </GBSDashboardBlueprintShell>

      <CCTVFootageDecisionModal
        pendingFootage={pendingCctvFootage}
        onSaved={(rec) => {
          setPendingCctvFootage(null);
          setCctvVaultRefresh((v) => v + 1);
          notify(`💾 CCTV footage "${rec?.title || "Clip"}" saved to Security Vault!`);
        }}
        onIgnored={() => {
          setPendingCctvFootage(null);
          notify("🗑️ Recorded CCTV footage ignored and discarded.");
        }}
      />

      {showIdCardModal && (
        <UniversalDigitalIDCardModal
          isOpen={showIdCardModal}
          onClose={() => setShowIdCardModal(false)}
          currentUser={currentUser}
        />
      )}
    </div>
  );
}
