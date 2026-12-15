import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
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
import UniversalRoleGuideModal from "../../../../../components/common/UniversalRoleGuideModal";
import { acquireCameraStream, attachStreamToVideo, stopMediaStream } from "../../../../../utils/universalCameraEngine";
import { startCctvAutoRecording, formatRecordingDuration } from "../../../../../utils/cctvAutoRecorder";
import { clearAuthStorage } from "../../../../../utils/tokenStorage";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../../../utils/schoolBranding";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../../../utils/currencyEngine";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";

function formatGradeLevelLabel(gl) {
  const n = Number(gl);
  if (!Number.isFinite(n)) return "Standard";
  if (n < 0) return `Nursery / Creche (${n})`;
  if (n === 0) return "Kindergarten (KG)";
  if (n <= 6) return `Primary ${n}`;
  if (n <= 9) return `JHS ${n - 6} (Basic ${n})`;
  if (n <= 12) return `SHS ${n - 9} (Grade ${n})`;
  return `Tertiary / Level ${(n - 12) * 100}`;
}

function formatDateTimeSafe(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}

/**
 * InstitutionalPositionDashboard
 * Dedicated working executive & departmental workspace for EVERY position created by
 * the Headmaster or Chancellor (e.g., Assistant Headmaster, Vice Chancellor,
 * Head of Department, Head of Academics, Examinations Officer, Dean of Students, etc.).
 * Dynamically exposes all real operational modules authorized by the Headmaster/Chancellor.
 * Strictly zero HTML title tooltips.
 */
export default function InstitutionalPositionDashboard({ initialTab = null } = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { activeTab, setActiveTab } = useDashboardTabSync("overview", "gbs_position_active_tab", null, { initialTab });

  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_user") || "{}");
    } catch {
      return {};
    }
  }, []);

  const userRole = String(currentUser?.role || "").toUpperCase();
  const isHeadmasterPreview = ["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"].includes(userRole);

  const [loading, setLoading] = useState(true);
  const hasLoadedOfficeRef = useRef(false);
  const [assignedPositions, setAssignedPositions] = useState([]);
  const [selectedPositionId, setSelectedPositionId] = useState("");
  const [workLogs, setWorkLogs] = useState([]);
  const [capabilitiesCatalog, setCapabilitiesCatalog] = useState([]);
  const [showIdCardModal, setShowIdCardModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [schoolName, setSchoolName] = useState(() => getActiveSchoolName({ isDeveloperContext: false }));
  const [schoolLogo, setSchoolLogo] = useState(() => getActiveSchoolLogo({ isDeveloperContext: false }));
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());

  // Departmental Directives & Official Report Form
  const [logForm, setLogForm] = useState({
    entryType: "OFFICIAL_REPORT",
    priority: "NORMAL",
    title: "",
    targetAudience: "Headmaster / Chancellor",
    summary: ""
  });
  const [submittingLog, setSubmittingLog] = useState(false);
  const [reviewRemarks, setReviewRemarks] = useState({});
  const [reviewingLogId, setReviewingLogId] = useState(null);

  // Delegated Module Live Data States
  const [tabLoading, setTabLoading] = useState(false);
  const [classesList, setClassesList] = useState([]);
  const [newClassForm, setNewClassForm] = useState({ name: "", code: "", gradeLevel: "10", academicYear: "2026-2027" });
  const [creatingClass, setCreatingClass] = useState(false);
  const [lessonPlansList, setLessonPlansList] = useState([]);
  const [lessonRemarks, setLessonRemarks] = useState({});
  const [vettingPlanId, setVettingPlanId] = useState(null);
  const [admissionsList, setAdmissionsList] = useState([]);
  const [decidingAdmissionId, setDecidingAdmissionId] = useState(null);
  const [staffQueue, setStaffQueue] = useState([]);
  const [processingStaffId, setProcessingStaffId] = useState(null);
  const [circularsList, setCircularsList] = useState([]);
  const [circularForm, setCircularForm] = useState({ title: "", content: "", targetAudience: "ALL" });
  const [publishingCircular, setPublishingCircular] = useState(false);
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

  const handleSessionExpired = useCallback(() => {
    try {
      clearAuthStorage();
      sessionStorage.clear();
    } catch { }
    navigate("/login", { replace: true });
  }, [navigate]);

  // Live currency, branding, and voice tour event synchronization
  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer()
      .then((c) => {
        if (mounted && c) {
          setActiveCurrency({
            ...c,
            code: c.currencyCode || c.code || "GHS",
            symbol: c.currencySymbol || c.symbol || "GH₵"
          });
        }
      })
      .catch(() => { });
    const onCur = () => setActiveCurrency(getActiveCurrency());
    const syncBranding = () => {
      setSchoolName(getActiveSchoolName({ isDeveloperContext: false }));
      setSchoolLogo(getActiveSchoolLogo({ isDeveloperContext: false }));
    };
    const onGuideSwitchTab = (e) => {
      if (e?.detail?.tabId) setActiveTab(e.detail.tabId);
    };
    const onOpenDashboardTab = (e) => {
      if (e?.detail?.tab) setActiveTab(e.detail.tab);
    };
    window.addEventListener("gbs_currency_changed", onCur);
    window.addEventListener("gbs_school_branding_updated", syncBranding);
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("storage", syncBranding);
    window.addEventListener("gbs_guide_switch_tab", onGuideSwitchTab);
    window.addEventListener("gbs_open_dashboard_tab", onOpenDashboardTab);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCur);
      window.removeEventListener("gbs_school_branding_updated", syncBranding);
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("storage", syncBranding);
      window.removeEventListener("gbs_guide_switch_tab", onGuideSwitchTab);
      window.removeEventListener("gbs_open_dashboard_tab", onOpenDashboardTab);
    };
  }, [setActiveTab]);

  // Guarantee CCTV hardware stream & recorder are released cleanly on unmount
  useEffect(() => {
    return () => {
      if (cctvRecorderRef.current) {
        try { cctvRecorderRef.current.stopAndFinalize?.(); } catch { }
        cctvRecorderRef.current = null;
      }
      if (cctvStreamRef.current) {
        try { stopMediaStream(cctvStreamRef.current, cctvVideoRef.current); } catch { }
        cctvStreamRef.current = null;
      }
    };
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
      if (err?.response?.status === 401) {
        handleSessionExpired();
        return;
      }
      notify(err?.response?.data?.message || "Unable to load your institutional position office.", true);
    } finally {
      setLoading(false);
    }
  }, [location.search, isHeadmasterPreview, notify, handleSessionExpired]);

  useEffect(() => {
    loadMyOffice();
  }, [loadMyOffice]);

  const activePosition = assignedPositions.find((p) => String(p.positionId) === String(selectedPositionId)) || assignedPositions[0] || null;
  const activeCapabilities = useMemo(
    () => new Set(activePosition?.capabilities || ["DEPARTMENT_WORKFLOW"]),
    [activePosition]
  );

  const hasCap = useCallback(
    (capId) => isHeadmasterPreview || activeCapabilities.has(capId),
    [isHeadmasterPreview, activeCapabilities]
  );

  // Sync logForm default recipient when active position changes
  useEffect(() => {
    if (activePosition?.reportsTo) {
      setLogForm((prev) => (prev.title ? prev : { ...prev, targetAudience: activePosition.reportsTo }));
    }
  }, [activePosition?.positionId, activePosition?.reportsTo]);

  // Build dynamic sidebar menu matching Headmaster-granted capabilities
  const menuItems = useMemo(() => {
    const items = [
      { id: "overview", label: "Position Command Overview", icon: "🏛️", group: "Official Office", description: "Official appointment charter, mandate & granted institutional powers" },
      { id: "directives", label: "Directives & Official Reports", icon: "📋", group: "Official Office", badge: workLogs.length || null, description: "Issue departmental directives and submit reports to Headmaster / Chancellor" }
    ];
    if (hasCap("ACADEMICS_CLASSES")) {
      items.push({ id: "academics", label: "Classes & Curriculum", icon: "📚", group: "Academic Governance", description: "Manage institutional classes, courses & academic operations" });
    }
    if (hasCap("EXAM_VETTING")) {
      items.push({ id: "examVetting", label: "Exam Vetting Desk", icon: "📝", group: "Academic Governance", description: "Inspect and approve teacher-submitted examinations" });
    }
    if (hasCap("LESSON_VETTING")) {
      items.push({ id: "lessonVetting", label: "Lesson Notes Vetting", icon: "📘", group: "Academic Governance", badge: lessonPlansList.filter((p) => p.status === "PENDING_VETTING").length || null, description: "Inspect and vet teacher NaCCA lesson notes and schemes of work" });
    }
    if (hasCap("DEFAULTERS_COMPLIANCE")) {
      items.push({ id: "defaulters", label: "Defaulters Compliance", icon: "⚠️", group: "Academic Governance", description: "Track missed exams, unsubmitted work & absentees" });
    }
    if (hasCap("ADMISSIONS_INTAKE")) {
      items.push({ id: "admissions", label: "Admissions Intake", icon: "📂", group: "Institutional Operations", description: "Review & process student admissions applications" });
    }
    if (hasCap("STAFF_APPLICATIONS")) {
      items.push({ id: "staffApplications", label: "Staff Applications", icon: "👥", group: "Institutional Operations", description: "Review & approve pending institutional staff applications" });
    }
    if (hasCap("ATTENDANCE_AUDIT")) {
      items.push({ id: "attendance", label: "Staff Clock-In Audit", icon: "⏱️", group: "Institutional Operations", description: "Verify staff workplace arrival proofs & attendance" });
    }
    if (hasCap("CIRCULARS_COMMS")) {
      items.push({ id: "circulars", label: "Official Circulars", icon: "📢", group: "Communications", description: "Publish official notices & circulars across the institution" });
    }
    if (hasCap("FINANCE_OVERSIGHT")) {
      items.push({ id: "finance", label: "Financial Audit View", icon: "💳", group: "Finance & Supplies", description: `Inspect institutional fee invoices & financial summaries (${activeCurrency.code})` });
    }
    if (hasCap("STATIONERY_DESK")) {
      items.push({ id: "stationery", label: "Stationery Oversight", icon: "🎒", group: "Finance & Supplies", description: "Review institutional stationery catalog & requests" });
    }
    if (hasCap("CAMPUS_SAFETY_CCTV")) {
      items.push({ id: "cctv", label: "Campus CCTV & Auto-Rec", icon: "📹", group: "Safety & Campus", description: "Turn CCTV cameras ON for automatic recording & manage footage vault" });
    }
    return items;
  }, [hasCap, workLogs.length, lessonPlansList, activeCurrency.code]);

  // If user switches to another held position that doesn't include current tab, safely return to Overview
  useEffect(() => {
    if (!activePosition) return;
    if (activeTab && !menuItems.some((m) => m.id === activeTab)) {
      setActiveTab("overview");
    }
  }, [activePosition?.positionId, activeTab, menuItems, setActiveTab]);

  // Load delegated module data when switching tabs (honest error handling + 401 eviction)
  useEffect(() => {
    if (!activePosition) return;
    let cancelled = false;

    const loadTab = async (requestFn, onSuccess, errorLabel) => {
      setTabLoading(true);
      try {
        const res = await requestFn();
        if (!cancelled) onSuccess(res);
      } catch (err) {
        if (cancelled) return;
        if (err?.response?.status === 401) {
          handleSessionExpired();
          return;
        }
        notify(err?.response?.data?.message || errorLabel, true);
      } finally {
        if (!cancelled) setTabLoading(false);
      }
    };

    if (activeTab === "academics" && hasCap("ACADEMICS_CLASSES")) {
      loadTab(
        () => apiClient.get("/academics/classes"),
        (r) => {
          const list = r?.data?.data?.classes || r?.data?.data || [];
          setClassesList(Array.isArray(list) ? list : []);
        },
        "Unable to load institutional classes."
      );
    } else if (activeTab === "lessonVetting" && hasCap("LESSON_VETTING")) {
      loadTab(
        () => apiClient.get("/academics/lesson-plans"),
        (r) => {
          const list = r?.data?.data?.plans || r?.data?.data?.lessonPlans || r?.data?.data || [];
          setLessonPlansList(Array.isArray(list) ? list : []);
        },
        "Unable to load teacher lesson notes for vetting."
      );
    } else if (activeTab === "admissions" && hasCap("ADMISSIONS_INTAKE")) {
      loadTab(
        () => apiClient.get("/admissions"),
        (r) => {
          const list = r?.data?.data?.applications || r?.data?.data || [];
          setAdmissionsList(Array.isArray(list) ? list : []);
        },
        "Unable to load student admissions queue."
      );
    } else if (activeTab === "staffApplications" && hasCap("STAFF_APPLICATIONS")) {
      loadTab(
        () => apiClient.get("/users/staff-applications"),
        (r) => {
          const q = r?.data?.data || {};
          setStaffQueue(Array.isArray(q.pending) ? q.pending : Array.isArray(q.pendingStaff) ? q.pendingStaff : []);
        },
        "Unable to load pending staff applications."
      );
    } else if (activeTab === "circulars" && hasCap("CIRCULARS_COMMS")) {
      loadTab(
        () => apiClient.get("/communication/announcements"),
        (r) => {
          const list = r?.data?.data?.announcements || r?.data?.data || [];
          setCircularsList(Array.isArray(list) ? list : []);
        },
        "Unable to load institutional circulars."
      );
    } else if (activeTab === "finance" && hasCap("FINANCE_OVERSIGHT")) {
      loadTab(
        () => apiClient.get("/finance/invoices"),
        (r) => {
          const list = r?.data?.data?.invoices || r?.data?.data || [];
          setInvoicesList(Array.isArray(list) ? list : []);
        },
        "Unable to load financial invoices."
      );
    }

    return () => {
      cancelled = true;
    };
  }, [activeTab, activePosition?.positionId, hasCap, notify, handleSessionExpired]);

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
    if (submittingLog) return;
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

  const handleReviewWorkLog = async (logId, status) => {
    if (reviewingLogId === logId) return;
    setReviewingLogId(logId);
    try {
      const res = await apiClient.patch(`/positions/work-logs/${encodeURIComponent(logId)}/review`, {
        status,
        headmasterRemark: String(reviewRemarks[logId] || "").trim() || `Reviewed and marked ${status} by ${activePosition?.title || "Executive Office"}.`
      });
      notify(res?.data?.message || `Position submission marked ${status}.`);
      setReviewRemarks((prev) => ({ ...prev, [logId]: "" }));
      await loadMyOffice({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to review position submission.", true);
    } finally {
      setReviewingLogId(null);
    }
  };

  const handleCreateClass = async (e) => {
    e.preventDefault();
    if (creatingClass) return;
    const cleanName = newClassForm.name.trim();
    if (!cleanName) {
      notify("Please enter a class or course name.", true);
      return;
    }
    const parsedGrade = Number(newClassForm.gradeLevel);
    if (!Number.isInteger(parsedGrade) || parsedGrade < -3 || parsedGrade > 22) {
      notify("Grade / Level must be an integer between -3 (Nursery) and 22 (Postgraduate).", true);
      return;
    }
    const autoCode =
      newClassForm.code.trim().toUpperCase() ||
      `${cleanName.replace(/[^A-Za-z0-9]+/g, "-").toUpperCase().slice(0, 12)}-${Date.now().toString().slice(-3)}`;

    setCreatingClass(true);
    try {
      await apiClient.post("/academics/classes", {
        name: cleanName,
        code: autoCode,
        gradeLevel: parsedGrade,
        academicYear: newClassForm.academicYear.trim() || "2026-2027"
      });
      notify(`Class "${cleanName}" (${autoCode}) created from ${activePosition?.title} office!`);
      setNewClassForm({ name: "", code: "", gradeLevel: "10", academicYear: newClassForm.academicYear });
      const r = await apiClient.get("/academics/classes");
      setClassesList(r?.data?.data?.classes || r?.data?.data || []);
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to create class.", true);
    } finally {
      setCreatingClass(false);
    }
  };

  const handleVetLessonPlan = async (planId, decision) => {
    if (vettingPlanId === planId) return;
    setVettingPlanId(planId);
    try {
      const res = await apiClient.put(`/academics/lesson-plans/${encodeURIComponent(planId)}/vet`, {
        vettingStatus: decision,
        headmasterRemarks:
          String(lessonRemarks[planId] || "").trim() ||
          `${decision === "VETTED_APPROVED" ? "Approved" : "Revision requested"} via ${activePosition?.title || "Academic Governance Office"}.`
      });
      notify(res?.data?.message || `Lesson plan marked ${decision}.`);
      setLessonRemarks((prev) => ({ ...prev, [planId]: "" }));
      const r = await apiClient.get("/academics/lesson-plans");
      const list = r?.data?.data?.plans || r?.data?.data?.lessonPlans || r?.data?.data || [];
      setLessonPlansList(Array.isArray(list) ? list : []);
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to vet teacher lesson plan.", true);
    } finally {
      setVettingPlanId(null);
    }
  };

  const handleAdmissionDecision = async (appId, action) => {
    if (decidingAdmissionId === appId) return;
    setDecidingAdmissionId(appId);
    try {
      await apiClient.post(`/admissions/${encodeURIComponent(appId)}/${action}`, {
        notes: `Processed by ${activePosition?.title || "Appointed Position Office"}`
      });
      notify(`Admission application #${appId} ${action === "approve" ? "approved" : "rejected"}.`);
      const r = await apiClient.get("/admissions");
      setAdmissionsList(r?.data?.data?.applications || r?.data?.data || []);
    } catch (err) {
      notify(err?.response?.data?.message || `Failed to ${action} application.`, true);
    } finally {
      setDecidingAdmissionId(null);
    }
  };

  const handleApprovePendingStaff = async (member) => {
    if (processingStaffId === (member.id || member.email)) return;
    setProcessingStaffId(member.id || member.email);
    try {
      await apiClient.post("/users/approve-staff", { staffId: member.id, email: member.email });
      notify(`Staff account ${member.email} approved via ${activePosition?.title}!`);
      setStaffQueue((prev) => prev.filter((s) => s.id !== member.id && s.email !== member.email));
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to approve staff member.", true);
    } finally {
      setProcessingStaffId(null);
    }
  };

  const handleReinterviewPendingStaff = async (member) => {
    if (processingStaffId === (member.id || member.email)) return;
    setProcessingStaffId(member.id || member.email);
    try {
      await apiClient.post("/users/reinterview-staff", {
        staffId: member.id,
        email: member.email,
        notes: `Invited for follow-up interview by ${activePosition?.title || "Appointed Position Office"}.`
      });
      notify(`Re-interview invitation recorded for ${member.email}.`);
      setStaffQueue((prev) => prev.filter((s) => s.id !== member.id && s.email !== member.email));
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to mark staff member for re-interview.", true);
    } finally {
      setProcessingStaffId(null);
    }
  };

  const handlePublishCircular = async (e) => {
    e.preventDefault();
    if (publishingCircular) return;
    if (!circularForm.title.trim() || !circularForm.content.trim()) {
      notify("Circular headline and content are required.", true);
      return;
    }
    setPublishingCircular(true);
    try {
      await apiClient.post("/communication/announcements", {
        title: `[${activePosition?.title}] ${circularForm.title.trim()}`,
        content: circularForm.content.trim(),
        targetAudience: circularForm.targetAudience || "ALL"
      });
      notify(`Official circular published from ${activePosition?.title}!`);
      setCircularForm({ title: "", content: "", targetAudience: "ALL" });
      const r = await apiClient.get("/communication/announcements");
      setCircularsList(r?.data?.data?.announcements || r?.data?.data || []);
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to publish circular.", true);
    } finally {
      setPublishingCircular(false);
    }
  };

  const returnToBasePortalPath = () => {
    if (["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR"].includes(userRole)) return "/portal/admin/dashboard";
    if (userRole === "DEVELOPER") return "/developer-control-center/dashboard";
    if (["CLINIC_DOCTOR", "CLINIC_NURSE", "DOCTOR", "NURSE", "CLINIC"].includes(userRole)) return "/portal/clinic/dashboard";
    if (userRole) return `/portal/${userRole.toLowerCase()}/dashboard`;
    return "/login";
  };

  const qLower = searchQuery.trim().toLowerCase();
  const matchesSearch = (fields = []) => {
    if (!qLower) return true;
    return fields.some((val) => String(val || "").toLowerCase().includes(qLower));
  };

  const filteredCapabilities = (activePosition?.capabilities || []).filter((capId) => {
    const capInfo = capabilitiesCatalog.find((c) => c.id === capId);
    return matchesSearch([capId, capInfo?.label, capInfo?.category, capInfo?.description]);
  });
  const filteredWorkLogs = workLogs.filter((l) => matchesSearch([l.title, l.summary, l.positionTitle, l.entryType, l.priority, l.status, l.authorName]));
  const filteredClasses = classesList.filter((c) => matchesSearch([c.name, c.code, c.academicYear, formatGradeLevelLabel(c.gradeLevel)]));
  const filteredLessonPlans = lessonPlansList.filter((p) => matchesSearch([p.title, p.subjectName, p.className, p.teacherName, p.topic, p.status]));
  const filteredAdmissions = admissionsList.filter((a) => matchesSearch([a.studentFirstName, a.firstName, a.studentLastName, a.lastName, a.applicationNumber, a.targetClassTier, a.targetGradeLevel, a.guardianName, a.status]));
  const filteredStaffQueue = staffQueue.filter((m) => matchesSearch([m.firstName, m.lastName, m.email, m.role, m.phone]));
  const filteredCirculars = circularsList.filter((c) => matchesSearch([c.title, c.content, c.message, c.targetAudience]));
  const filteredInvoices = invoicesList.filter((inv) => matchesSearch([inv.invoiceNumber, inv.studentName, inv.status, inv.currency, inv.amount, inv.totalAmount]));

  const pendingLogsCount = workLogs.filter((l) => l.status === "SUBMITTED").length;

  const kpis = [
    { label: "Active Position", value: activePosition?.code || "OFFICE", meta: activePosition?.title || "Loading...", icon: "🏛️", onClick: () => setActiveTab("overview") },
    { label: "Granted Powers", value: `${(activePosition?.capabilities || []).length} Modules`, meta: activePosition?.department || "Institution", icon: "🔐", onClick: () => setActiveTab("overview") },
    { label: "Official Reports", value: `${workLogs.length}`, meta: `${pendingLogsCount} awaiting review`, icon: "📋", onClick: () => setActiveTab("directives") },
    { label: "Reporting Line", value: "Active", meta: `Reports to ${activePosition?.reportsTo || "Headmaster / Chancellor"}`, icon: "👑", onClick: () => setActiveTab("directives") }
  ];

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout").catch(() => { });
    } catch { }
    try {
      clearAuthStorage();
      sessionStorage.clear();
    } catch { }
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
        schoolNameOverride={schoolName}
        schoolLogoOverride={schoolLogo}
        heroSubtitle={`${activePosition?.department || "Institutional Office"} • Code: ${activePosition?.code || "POS"} • Reports To: ${activePosition?.reportsTo || "Headmaster / Chancellor"}`}
        kpis={kpis}
        menuItems={menuItems}
        blueprintOverview={{
          analyticsTitle: `${activePosition?.title || "Position Office"} Operational Command`,
          primarySeriesLabel: "Active Governance Scope",
          secondarySeriesLabel: "Baseline",
          analyticsSeries: [
            { label: "Powers", current: (activePosition?.capabilities || []).length, baseline: 1 },
            { label: "Reports", current: workLogs.length, baseline: Math.max(0, workLogs.length - pendingLogsCount) },
            { label: "Classes", current: classesList.length, baseline: classesList.length },
            { label: "Admissions", current: admissionsList.length, baseline: 0 },
            { label: "Circulars", current: circularsList.length, baseline: circularsList.length }
          ],
          quickActions: menuItems.slice(0, 6).map((m) => ({
            id: `pq_${m.id}`,
            label: m.label.split(" ").slice(0, 2).join(" "),
            icon: m.icon,
            targetTab: m.id
          })),
          activitiesViewAllTab: "directives",
          recentActivities: (workLogs.length > 0
            ? workLogs.slice(0, 4).map((l) => ({
                id: l.id,
                icon: "📋",
                tone: l.status === "ENDORSED" || l.status === "COMPLETED" ? "green" : "blue",
                text: `${l.positionTitle}: ${l.title} (${l.status})`,
                time: formatDateTimeSafe(l.createdAt),
                targetTab: "directives"
              }))
            : [{ id: "pos_ready", icon: "🏛️", tone: "green", text: `${activePosition?.title || "Office"} charter active & synchronized`, time: "Live", targetTab: "overview" }]),
          calendarViewAllTab: "directives",
          calendarItems: [
            { id: "pc1", time: activePosition?.code || "OFFICE", title: `${(activePosition?.capabilities || []).length} Authorized Delegated Module(s)`, dotColor: "#DC2626", targetTab: "overview" },
            { id: "pc2", time: "Reports", title: `${pendingLogsCount} Pending / ${workLogs.length} Total Directives & Reports`, dotColor: "#2563EB", targetTab: "directives" },
            { id: "pc3", time: "Authority", title: `Reports To: ${activePosition?.reportsTo || "Headmaster / Chancellor"}`, dotColor: "#D97706", targetTab: "overview" }
          ],
          notificationsViewAllTab: "directives",
          notificationBadgeCount: pendingLogsCount,
          notifications: [
            { id: "pn1", tone: pendingLogsCount > 0 ? "red" : "green", icon: pendingLogsCount > 0 ? "!" : "✓", title: `${pendingLogsCount} Position Report(s) Awaiting Endorsement`, subtitle: "Open Directives & Official Reports desk", targetTab: "directives" },
            { id: "pn2", tone: "blue", icon: "i", title: `Delegated Office: ${activePosition?.title || "Active"}`, subtitle: `Department: ${activePosition?.department || "Institution"}`, targetTab: "overview" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchPlaceholder="Search position duties, modules, reports, classes, invoices..."
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        notificationCount={pendingLogsCount}
        onNotificationsClick={() => setActiveTab("directives")}
        onOpenOperatingGuide={() => setShowGuideModal(true)}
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
            data-testid="position-feedback-banner"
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
              🔐 Your Active Operational Powers &amp; Quick Access ({filteredCapabilities.length})
            </h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "10px" }}>
              {filteredCapabilities.map((capId) => {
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
                style={{ padding: "10px 20px", borderRadius: "10px", border: "2px solid #D4AF37", background: "#4A0404", color: "#FFFFFF", fontWeight: 900, cursor: submittingLog ? "wait" : "pointer" }}
              >
                {submittingLog ? "⏳ Submitting..." : "📤 Submit Official Record"}
              </button>
            </form>

            <div style={{ background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
              <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>
                🗂️ Position Activity &amp; Reports Ledger ({filteredWorkLogs.length})
              </h3>
              {filteredWorkLogs.length === 0 ? (
                <div style={{ color: "#64748B", fontSize: "0.88rem" }}>No matching reports or directives submitted yet.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {filteredWorkLogs.map((log) => (
                    <div key={log.id} style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderLeft: "4px solid #4A0404", borderRadius: "9px", padding: "12px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                        <strong style={{ color: "#111827" }}>{log.title}</strong>
                        <span style={{ background: "#FEF9E7", border: "1px solid #D4AF37", color: "#4A0404", padding: "2px 9px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800 }}>
                          {log.status}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#475569", margin: "4px 0" }}>
                        {log.positionTitle} • {log.entryType} • {log.priority || "NORMAL"} • {formatDateTimeSafe(log.createdAt)}
                      </div>
                      <p style={{ margin: "6px 0", fontSize: "0.86rem", color: "#1E293B" }}>{log.summary}</p>
                      {log.headmasterRemark && (
                        <div style={{ background: "#ECFDF5", color: "#065F46", padding: "6px 10px", borderRadius: "6px", fontSize: "0.8rem", marginBottom: "8px" }}>
                          <strong>Executive Response ({log.reviewedBy}):</strong> {log.headmasterRemark}
                        </div>
                      )}
                      {hasCap("EXECUTIVE_DELEGATION") && (
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginTop: "8px" }}>
                          <input
                            type="text"
                            placeholder="Add executive endorsement or instruction..."
                            value={reviewRemarks[log.id] || ""}
                            onChange={(e) => setReviewRemarks((p) => ({ ...p, [log.id]: e.target.value }))}
                            style={{ flex: "1 1 200px", padding: "7px 10px", borderRadius: "8px", border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#111827", fontSize: "0.8rem" }}
                          />
                          <button
                            type="button"
                            disabled={reviewingLogId === log.id}
                            onClick={() => handleReviewWorkLog(log.id, "ENDORSED")}
                            style={{ padding: "7px 11px", borderRadius: "7px", border: "none", background: "#059669", color: "#FFFFFF", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                          >
                            ✅ Endorse
                          </button>
                          <button
                            type="button"
                            disabled={reviewingLogId === log.id}
                            onClick={() => handleReviewWorkLog(log.id, "REVISION_REQUESTED")}
                            style={{ padding: "7px 11px", borderRadius: "7px", border: "1px solid #D97706", background: "#FFFBEB", color: "#B45309", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                          >
                            🔄 Request Revision
                          </button>
                          <button
                            type="button"
                            disabled={reviewingLogId === log.id}
                            onClick={() => handleReviewWorkLog(log.id, "COMPLETED")}
                            style={{ padding: "7px 11px", borderRadius: "7px", border: "1px solid #4A0404", background: "#FEF9E7", color: "#4A0404", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                          >
                            ✔️ Complete
                          </button>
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

        {/* TAB: LESSON NOTES VETTING (LESSON_VETTING) */}
        {activeTab === "lessonVetting" && hasCap("LESSON_VETTING") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>
              📘 Teacher Lesson Notes &amp; Schemes Vetting Desk ({filteredLessonPlans.length})
            </h3>
            {tabLoading ? (
              <div style={{ color: "#475569" }}>Loading teacher lesson plans...</div>
            ) : filteredLessonPlans.length === 0 ? (
              <div style={{ color: "#64748B" }}>No teacher lesson plans or schemes awaiting review.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {filteredLessonPlans.map((plan) => (
                  <div key={plan.id} style={{ background: "#F8FAFC", border: "1.5px solid #CBD5E1", borderLeft: "4px solid #4A0404", borderRadius: "10px", padding: "12px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                      <div>
                        <strong style={{ color: "#4A0404", fontSize: "0.96rem" }}>{plan.title}</strong>
                        <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "2px" }}>
                          Teacher: <strong>{plan.teacherName || "Faculty"}</strong> • Subject: <strong>{plan.subjectName || "General"}</strong> • Class: <strong>{plan.className || "Assigned"}</strong> • {plan.term || "Term 1"} ({plan.weekNumber || "Week"})
                        </div>
                      </div>
                      <span style={{ padding: "3px 10px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800, background: plan.status === "VETTED_APPROVED" ? "#DCFCE7" : "#FEF3C7", color: plan.status === "VETTED_APPROVED" ? "#065F46" : "#92400E" }}>
                        {plan.status}
                      </span>
                    </div>
                    {plan.topic && <div style={{ fontSize: "0.84rem", marginTop: "6px", color: "#1E293B" }}><strong>Topic:</strong> {plan.topic}</div>}
                    {plan.headmasterRemarks && (
                      <div style={{ marginTop: "6px", background: "#ECFDF5", color: "#065F46", padding: "6px 10px", borderRadius: "6px", fontSize: "0.8rem" }}>
                        <strong>Vetting Remarks ({plan.vettedBy || "Supervisor"}):</strong> {plan.headmasterRemarks}
                      </div>
                    )}
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginTop: "10px" }}>
                      <input
                        type="text"
                        placeholder="Add supervisor vetting feedback or revision guidance..."
                        value={lessonRemarks[plan.id] || ""}
                        onChange={(e) => setLessonRemarks((p) => ({ ...p, [plan.id]: e.target.value }))}
                        style={{ flex: "1 1 220px", padding: "8px 10px", borderRadius: "8px", border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#111827", fontSize: "0.82rem" }}
                      />
                      <button
                        type="button"
                        disabled={vettingPlanId === plan.id}
                        onClick={() => handleVetLessonPlan(plan.id, "VETTED_APPROVED")}
                        style={{ padding: "8px 12px", borderRadius: "8px", border: "none", background: "#059669", color: "#FFFFFF", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                      >
                        ✅ Approve Lesson Note
                      </button>
                      <button
                        type="button"
                        disabled={vettingPlanId === plan.id}
                        onClick={() => handleVetLessonPlan(plan.id, "REVISION_REQUIRED")}
                        style={{ padding: "8px 12px", borderRadius: "8px", border: "1px solid #D97706", background: "#FFFBEB", color: "#B45309", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                      >
                        🔄 Request Revision
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: DEFAULTERS COMPLIANCE */}
        {activeTab === "defaulters" && hasCap("DEFAULTERS_COMPLIANCE") && (
          <StudentDefaultersCompliancePanel mode="HEADMASTER" currentUser={currentUser} onFeedback={(msg, isErr) => notify(msg, isErr)} />
        )}

        {/* TAB: ACADEMICS & CLASSES */}
        {activeTab === "academics" && hasCap("ACADEMICS_CLASSES") && (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
              <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>📚 Classes &amp; Courses Management ({filteredClasses.length})</h3>
              <form onSubmit={handleCreateClass} style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
                <input
                  type="text"
                  required
                  placeholder="Class / Course Name (e.g. SHS 2 Science) *"
                  value={newClassForm.name}
                  onChange={(e) => setNewClassForm({ ...newClassForm, name: e.target.value })}
                  style={{ flex: "1 1 200px", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                />
                <input
                  type="text"
                  placeholder="Class Code (auto if blank, e.g. SHS2-SCI)"
                  value={newClassForm.code}
                  onChange={(e) => setNewClassForm({ ...newClassForm, code: e.target.value })}
                  style={{ flex: "1 1 150px", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                />
                <input
                  type="number"
                  min={-3}
                  max={22}
                  required
                  aria-label="Grade Level (-3 Nursery, 0 KG, 1-6 Primary, 7-9 JHS, 10-12 SHS, 13+ Tertiary)"
                  placeholder="Grade (-3..22)"
                  value={newClassForm.gradeLevel}
                  onChange={(e) => setNewClassForm({ ...newClassForm, gradeLevel: e.target.value })}
                  style={{ width: "120px", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                />
                <input
                  type="text"
                  placeholder="Academic Year (e.g. 2026-2027)"
                  value={newClassForm.academicYear}
                  onChange={(e) => setNewClassForm({ ...newClassForm, academicYear: e.target.value })}
                  style={{ width: "140px", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                />
                <button
                  type="submit"
                  disabled={creatingClass}
                  style={{ padding: "9px 16px", borderRadius: "8px", border: "2px solid #D4AF37", background: "#4A0404", color: "#FFFFFF", fontWeight: 800, cursor: creatingClass ? "wait" : "pointer" }}
                >
                  {creatingClass ? "Saving..." : "➕ Add Class"}
                </button>
              </form>
              {tabLoading ? (
                <div style={{ color: "#475569" }}>Loading institutional classes...</div>
              ) : filteredClasses.length === 0 ? (
                <div style={{ color: "#64748B" }}>No matching classes found.</div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: "10px" }}>
                  {filteredClasses.map((cls) => (
                    <div key={cls.id || cls.code || cls.name} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: "8px", padding: "10px" }}>
                      <strong style={{ color: "#4A0404" }}>{cls.name}</strong>
                      <div style={{ fontSize: "0.78rem", color: "#475569", marginTop: "3px" }}>
                        Code: <strong>{cls.code || "—"}</strong> • {formatGradeLevelLabel(cls.gradeLevel)}
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "#64748B", marginTop: "2px" }}>
                        Year: {cls.academicYear || "Active"} • Subjects: {Array.isArray(cls.subjects) ? cls.subjects.length : 0}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <UniversityOperationsPanel mode="ADMIN" currentUser={currentUser} onFeedback={(msg, isErr) => notify(msg, isErr)} />
          </div>
        )}

        {/* TAB: ADMISSIONS INTAKE */}
        {activeTab === "admissions" && hasCap("ADMISSIONS_INTAKE") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>📂 Student Admissions Review Desk ({filteredAdmissions.length})</h3>
            {tabLoading ? (
              <div style={{ color: "#475569" }}>Loading admissions queue...</div>
            ) : filteredAdmissions.length === 0 ? (
              <div style={{ color: "#64748B" }}>No matching admissions applications in queue.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {filteredAdmissions.map((app) => {
                  const statusUpper = String(app.status || "PENDING").toUpperCase();
                  const isFinalized = ["APPROVED", "ENROLLED", "REJECTED"].includes(statusUpper);
                  return (
                    <div key={app.id} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: "9px", padding: "12px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                      <div>
                        <strong>{app.studentFirstName || app.firstName} {app.studentLastName || app.lastName}</strong>{" "}
                        {app.applicationNumber && <span style={{ fontSize: "0.78rem", color: "#4A0404" }}>({app.applicationNumber})</span>}
                        <div style={{ fontSize: "0.8rem", color: "#475569" }}>
                          Track: {app.targetClassTier || app.targetGradeLevel || "General"} • Guardian: {app.guardianName || "N/A"} ({app.guardianPhone || "N/A"}) • Status: <strong>{statusUpper}</strong>
                        </div>
                      </div>
                      {isFinalized ? (
                        <span style={{ padding: "5px 12px", borderRadius: "999px", fontSize: "0.76rem", fontWeight: 800, background: statusUpper === "REJECTED" ? "#FEF2F2" : "#DCFCE7", color: statusUpper === "REJECTED" ? "#991B1B" : "#065F46" }}>
                          {statusUpper}
                        </span>
                      ) : (
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button type="button" disabled={decidingAdmissionId === app.id} onClick={() => handleAdmissionDecision(app.id, "approve")} style={{ padding: "7px 12px", borderRadius: "7px", border: "none", background: "#059669", color: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}>
                            ✅ Approve
                          </button>
                          <button type="button" disabled={decidingAdmissionId === app.id} onClick={() => handleAdmissionDecision(app.id, "reject")} style={{ padding: "7px 12px", borderRadius: "7px", border: "1px solid #DC2626", background: "#FEF2F2", color: "#991B1B", fontWeight: 800, cursor: "pointer" }}>
                            ✕ Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB: STAFF APPLICATIONS */}
        {activeTab === "staffApplications" && hasCap("STAFF_APPLICATIONS") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>👥 Pending Staff Applications ({filteredStaffQueue.length})</h3>
            {tabLoading ? (
              <div style={{ color: "#475569" }}>Loading pending staff applications...</div>
            ) : filteredStaffQueue.length === 0 ? (
              <div style={{ color: "#64748B" }}>No pending staff applications awaiting approval.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {filteredStaffQueue.map((m) => (
                  <div key={m.id || m.email} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: "9px", padding: "12px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <div>
                      <strong>{m.firstName} {m.lastName}</strong> ({m.role})
                      <div style={{ fontSize: "0.8rem", color: "#475569" }}>{m.email} • {m.phone || "No phone"}</div>
                    </div>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        disabled={processingStaffId === (m.id || m.email)}
                        onClick={() => handleApprovePendingStaff(m)}
                        style={{ padding: "7px 14px", borderRadius: "8px", border: "none", background: "#059669", color: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}
                      >
                        ✅ Approve Staff
                      </button>
                      <button
                        type="button"
                        disabled={processingStaffId === (m.id || m.email)}
                        onClick={() => handleReinterviewPendingStaff(m)}
                        style={{ padding: "7px 12px", borderRadius: "8px", border: "1px solid #D97706", background: "#FFFBEB", color: "#B45309", fontWeight: 800, cursor: "pointer" }}
                      >
                        📞 Call to Re-Interview
                      </button>
                    </div>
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
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "10px" }}>
                <input
                  type="text"
                  required
                  placeholder="Circular Headline *"
                  value={circularForm.title}
                  onChange={(e) => setCircularForm({ ...circularForm, title: e.target.value })}
                  style={{ padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                />
                <select
                  aria-label="Target Circular Audience"
                  value={circularForm.targetAudience}
                  onChange={(e) => setCircularForm({ ...circularForm, targetAudience: e.target.value })}
                  style={{ padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                >
                  <option value="ALL">All Campus Community</option>
                  <option value="PARENTS">Parents &amp; Guardians</option>
                  <option value="STUDENTS">Student Body</option>
                  <option value="TEACHERS">Teachers &amp; Lecturers</option>
                  <option value="STAFF">Institutional Staff</option>
                </select>
              </div>
              <textarea
                rows={3}
                required
                placeholder="Write the official institutional notice..."
                value={circularForm.content}
                onChange={(e) => setCircularForm({ ...circularForm, content: e.target.value })}
                style={{ padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", fontFamily: "inherit" }}
              />
              <button
                type="submit"
                disabled={publishingCircular}
                style={{ alignSelf: "flex-start", padding: "9px 18px", borderRadius: "8px", border: "2px solid #D4AF37", background: "#4A0404", color: "#FFFFFF", fontWeight: 800, cursor: publishingCircular ? "wait" : "pointer" }}
              >
                {publishingCircular ? "Publishing..." : "📢 Publish Circular"}
              </button>
            </form>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {filteredCirculars.length === 0 ? (
                <div style={{ color: "#64748B" }}>No matching circulars found.</div>
              ) : (
                filteredCirculars.map((c, idx) => (
                  <div key={c.id || idx} style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: "8px", padding: "10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                      <strong>{c.title}</strong>
                      <span style={{ fontSize: "0.74rem", color: "#4A0404", fontWeight: 800 }}>{c.targetAudience || "ALL"}</span>
                    </div>
                    <p style={{ margin: "4px 0 0", fontSize: "0.84rem", color: "#334155" }}>{c.content || c.message}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB: FINANCE OVERSIGHT */}
        {activeTab === "finance" && hasCap("FINANCE_OVERSIGHT") && (
          <div style={{ background: "#FFFFFF", border: "2px solid #4A0404", borderRadius: "14px", padding: "1.25rem", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontWeight: 900 }}>
              💳 Financial Invoices &amp; Audit Visibility ({filteredInvoices.length}) • {activeCurrency.code} ({activeCurrency.symbol})
            </h3>
            {tabLoading ? (
              <div style={{ color: "#475569" }}>Loading financial invoices...</div>
            ) : filteredInvoices.length === 0 ? (
              <div style={{ color: "#64748B" }}>No matching fee invoices available for display.</div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "10px" }}>
                {filteredInvoices.slice(0, 30).map((inv, idx) => {
                  const curCode = inv.currency || activeCurrency.code;
                  const total = Number(inv.totalAmount ?? inv.amount ?? 0);
                  const paid = Number(inv.amountPaid ?? inv.paidAmount ?? 0);
                  const balance = Math.max(0, total - paid);
                  return (
                    <div key={inv.id || idx} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: "9px", padding: "10px" }}>
                      <strong style={{ color: "#4A0404" }}>{inv.invoiceNumber || `INV-${inv.id}`}</strong>
                      {inv.studentName && <div style={{ fontSize: "0.8rem", color: "#1E293B", fontWeight: 700 }}>{inv.studentName}</div>}
                      <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px" }}>
                        Total: <strong>{curCode} {total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> • Status: <strong>{inv.status || "OPEN"}</strong>
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "#475569", marginTop: "2px" }}>
                        Paid: {curCode} {paid.toFixed(2)} • Balance: <strong>{curCode} {balance.toFixed(2)}</strong>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB: STATIONERY */}
        {activeTab === "stationery" && hasCap("STATIONERY_DESK") && (
          <SchoolStationeryHubPanel
            mode={isHeadmasterPreview ? "ADMIN" : "STAFF"}
            currentUser={currentUser}
            externalSearchQuery={searchQuery}
          />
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

      <UniversalRoleGuideModal
        role={userRole || "STAFF"}
        isOpen={showGuideModal}
        onClose={() => setShowGuideModal(false)}
      />

      <UniversalDigitalIDCardModal
        isOpen={showIdCardModal}
        onClose={() => setShowIdCardModal(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
