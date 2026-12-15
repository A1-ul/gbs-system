import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../../../api/client/apiClient";
import UniversalRoleGuideModal from "../../../../../components/common/UniversalRoleGuideModal";
import UniversalDigitalIDCardModal from "../../../../../components/common/UniversalDigitalIDCardModal";
import GBSDashboardBlueprintShell from "../../../../../components/common/GBSDashboardBlueprintShell";
import { navigateToDetail } from "../../../../../utils/universalNavigation";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../../../utils/schoolBranding";
import { isDemoSandboxMode, clearAuthStorage } from "../../../../../utils/tokenStorage";
import { checkDemoEntryLimit, trackDemoEntryCreated } from "../../../../../utils/demoLimitGuard";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../../../utils/currencyEngine";
import SchoolClinicHubPanel from "../../../../../components/common/SchoolClinicHubPanel";
import StaffAttendanceClockWidget from "../../../../../components/common/StaffAttendanceClockWidget";
import LiveCallLauncherAndReceiver from "../../../../../components/common/LiveCallLauncherAndReceiver";
import "../teacher/TeacherDashboard.css";

const MAROON = "#4A0404";
const MAROON_DARK = "#2D0303";
const GOLD = "#D4AF37";
const INK = "#161925";
const MUTED = "#475569";

const computePayloadDigest = async (payload) => {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload || {});
  try {
    if (typeof window !== "undefined" && window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(raw);
      const buf = await window.crypto.subtle.digest("SHA-256", encoded);
      return `SHA256:${Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    }
  } catch { }
  let h1 = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    h1 ^= raw.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `DIGEST:${(h1 >>> 0).toString(16).padStart(8, "0").toUpperCase()}`;
};

export default function HRDashboard() {
  const navigate = useNavigate();
  const [showHRGuideModal, setShowHRGuideModal] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);
  const [staffSearch, setStaffSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("ALL");
  const [hydrating, setHydrating] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const currentUser = useMemo(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("gbs_user") || "{}");
      if (parsed && (parsed.email || parsed.firstName)) return parsed;
    } catch { }
    return { firstName: "School", lastName: "HR Officer", email: "", role: "HR" };
  }, []);

  // Tab & Full-Page Display Preservation
  const { activeTab, setActiveTab } = useDashboardTabSync("staff_roster", "gbs_hr_active_tab");
  const isDemoMode = isDemoSandboxMode();

  // Live School-Wide Currency Synced from Accountant / Server
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());
  const currencySymbol = activeCurrency?.symbol || "GH₵";

  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer().then((c) => {
      if (mounted && c) {
        setActiveCurrency({ ...c, code: c.currencyCode || c.code || "GHS", symbol: c.currencySymbol || c.symbol || "GH₵" });
      }
    }).catch(() => { });
    const onCur = () => setActiveCurrency(getActiveCurrency());
    const onVoiceTab = (e) => { if (e?.detail?.tab) setActiveTab(e.detail.tab); };
    const onGuideSwitchTab = (e) => {
      const target = e?.detail?.tab || e?.detail?.tabId;
      if (target) setActiveTab(target);
    };
    window.addEventListener("gbs_currency_changed", onCur);
    window.addEventListener("gbs_open_dashboard_tab", onVoiceTab);
    window.addEventListener("gbs_guide_switch_tab", onGuideSwitchTab);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCur);
      window.removeEventListener("gbs_open_dashboard_tab", onVoiceTab);
      window.removeEventListener("gbs_guide_switch_tab", onGuideSwitchTab);
    };
  }, [setActiveTab]);

  // Toast Notification System
  const [notification, setNotification] = useState(null);
  const showToast = (type, title, message) => {
    setNotification({ type, title, message, timestamp: new Date().toLocaleTimeString() });
    if (message && typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
      window.showGBSOpenNotice(message, type || "success", title || "HR COMMAND RESPONSE");
    }
    setTimeout(() => setNotification(null), 5000);
  };

  const handleChildFeedback = (titleLabel) => (msgOrObj, isErr = false) => {
    if (!msgOrObj) return;
    if (typeof msgOrObj === "object") {
      showToast(msgOrObj.type === "error" || isErr ? "error" : "success", titleLabel, msgOrObj.message || msgOrObj.text || "");
      return;
    }
    showToast(isErr ? "error" : "success", titleLabel, String(msgOrObj));
  };

  // Dynamic School Name & Crest
  const [schoolName, setSchoolName] = useState(() => getActiveSchoolName());
  const [customSchoolLogo, setCustomSchoolLogo] = useState(() => getActiveSchoolLogo());

  useEffect(() => {
    const syncBranding = () => {
      setSchoolName(getActiveSchoolName());
      setCustomSchoolLogo(getActiveSchoolLogo());
    };
    syncBranding();
    window.addEventListener("gbs_school_branding_updated", syncBranding);
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("gbs_custom_logo_updated", syncBranding);
    window.addEventListener("storage", syncBranding);
    return () => {
      window.removeEventListener("gbs_school_branding_updated", syncBranding);
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("gbs_custom_logo_updated", syncBranding);
      window.removeEventListener("storage", syncBranding);
    };
  }, []);

  // Staff Employees State (Hydrated from /hr/staff)
  const [employees, setEmployees] = useState([]);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [hrAuditRequests, setHrAuditRequests] = useState([]);
  const [hrPositions, setHrPositions] = useState([]);
  const [staffAssignments, setStaffAssignments] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [salaryGrades, setSalaryGrades] = useState([]);
  const [hrStats, setHrStats] = useState({ totalStaff: 0, onLeaveCount: 0, pendingLeaveRequests: 0, approvedLeavesTotal: 0, monthlyPayrollObligation: 0 });

  const [editingStaff, setEditingStaff] = useState(null);
  const [newLeaveForm, setNewLeaveForm] = useState({
    staffId: "",
    leaveType: "ANNUAL",
    startDate: "",
    endDate: "",
    reason: ""
  });
  const [salaryCalcForm, setSalaryCalcForm] = useState({
    baseStepAmount: "3000",
    qualificationRatio: "1.15",
    yearsOfService: "5",
    branchAllowance: "400",
    responsibilityAllowance: "250",
    housingTransportAllowance: "350",
    performanceBonus: "200"
  });
  const [salaryCalcResult, setSalaryCalcResult] = useState(null);
  const [newGradeForm, setNewGradeForm] = useState({ gradeCode: "", name: "", minSalary: "", maxSalary: "" });
  const [newPositionForm, setNewPositionForm] = useState({ title: "", department: "Academic Directorate", schoolTier: "ALL", responsibilities: "" });
  const [assignPosForm, setAssignPosForm] = useState({ staffId: "", positionTitle: "", schoolTier: "ALL", department: "Academics" });
  const [confirmDeletePosId, setConfirmDeletePosId] = useState(null);

  const handleAuthError = (err) => {
    if (err?.response?.status === 401) {
      clearAuthStorage();
      navigate("/login/hr");
      return true;
    }
    return false;
  };

  const hydrateHrData = async () => {
    setHydrating(true);
    setLoadError(null);
    const settled = await Promise.allSettled([
      apiClient.get("/hr/staff"),
      apiClient.get("/hr/leaves"),
      apiClient.get("/headmaster-ops/hr-audits"),
      apiClient.get("/hr/stats"),
      apiClient.get("/hr/positions"),
      apiClient.get("/hr/staff-assignments"),
      apiClient.get("/staff-attendance/all"),
      apiClient.get("/finance/salary-grades")
    ]);

    if (settled.some((r) => r.status === "rejected" && r.reason?.response?.status === 401)) {
      clearAuthStorage();
      navigate("/login/hr");
      return;
    }

    const coreFailed = [0, 1, 2].every((idx) => settled[idx].status === "rejected");
    if (coreFailed) {
      const firstErr = settled[0].reason;
      setLoadError(firstErr?.response?.data?.message || firstErr?.message || "Could not load HR server workspace.");
    }

    const [staffRes, leaveRes, hrAudRes, statsRes, posRes, assignRes, attRes, gradesRes] = settled;

    if (staffRes.status === "fulfilled") {
      const backendStaff = staffRes.value?.data?.data?.staff || staffRes.value?.data?.data?.records || staffRes.value?.data?.data || [];
      if (Array.isArray(backendStaff) && (backendStaff.length > 0 || !isDemoMode)) {
        const normalized = backendStaff.map((s) => ({
          id: s.id || s.staffId,
          name: s.name || `${s.firstName || ""} ${s.lastName || ""}`.trim() || s.email || "Staff Member",
          role: s.role || "STAFF",
          jobTitle: s.jobTitle || s.role || "STAFF",
          department: s.department || "Faculty & Operations",
          email: s.email || "",
          phone: s.phone || "On File",
          qualification: s.qualification || "Verified Staff",
          salary: Number(s.baseSalary ?? s.grossSalary ?? s.salary ?? 0),
          status: s.isActive === false ? "INACTIVE" : "ACTIVE",
          compliance: s.verificationStatus || (s.isActive === false ? "INACTIVE" : "VERIFIED"),
          hireDate: s.hireDate ? String(s.hireDate).split("T")[0] : (s.createdAt ? String(s.createdAt).split("T")[0] : "—")
        }));
        setEmployees(normalized);
      } else if (isDemoMode) {
        setEmployees([
          { id: "EMP-1001", name: "Demo Academic Lead", role: "TEACHER", jobTitle: "Head of Academics", department: "Academic Directorate", email: "demo.lead@school.local", phone: "On File", salary: 5200, status: "ACTIVE", compliance: "DEMO", hireDate: "2025-09-01" },
          { id: "EMP-1002", name: "Demo Science Educator", role: "TEACHER", jobTitle: "Senior Science Teacher", department: "Science Faculty", email: "demo.science@school.local", phone: "On File", salary: 3900, status: "ACTIVE", compliance: "DEMO", hireDate: "2025-01-12" }
        ]);
      }
    }

    if (leaveRes.status === "fulfilled") {
      const backendLeaves = leaveRes.value?.data?.data?.records || leaveRes.value?.data?.data || [];
      if (Array.isArray(backendLeaves) && (backendLeaves.length > 0 || !isDemoMode)) {
        const mappedLeaves = backendLeaves.map((lv) => ({
          id: lv.id,
          employeeName: lv.staff_name || lv.employeeName || "Staff Member",
          type: lv.leave_type || lv.type || "ANNUAL",
          days: Number(lv.days_count || lv.days || 1),
          from: lv.start_date ? String(lv.start_date).split("T")[0] : (lv.from || ""),
          to: lv.end_date ? String(lv.end_date).split("T")[0] : (lv.to || ""),
          reason: lv.reason || "",
          status: lv.status || "PENDING"
        }));
        setLeaveRequests(mappedLeaves);
      } else if (isDemoMode) {
        setLeaveRequests([
          { id: "LV-DEMO-1", employeeName: "Demo Science Educator", type: "RESEARCH_CONFERENCE", days: 3, from: "2026-11-18", to: "2026-11-20", reason: "STEM conference demo sample", status: "PENDING" }
        ]);
      }
    }

    if (hrAudRes.status === "fulfilled") {
      const serverHrReqs = hrAudRes.value?.data?.data?.requests;
      if (Array.isArray(serverHrReqs)) {
        setHrAuditRequests(serverHrReqs);
      }
    }
    if (statsRes.status === "fulfilled" && statsRes.value?.data?.data) {
      setHrStats(statsRes.value.data.data);
    }
    if (posRes.status === "fulfilled") {
      setHrPositions(posRes.value?.data?.data?.positions || []);
    }
    if (assignRes.status === "fulfilled") {
      setStaffAssignments(assignRes.value?.data?.data?.assignments || []);
    }
    if (attRes.status === "fulfilled") {
      setAttendanceRecords(attRes.value?.data?.data?.records || []);
    }
    if (gradesRes.status === "fulfilled") {
      setSalaryGrades(gradesRes.value?.data?.data?.grades || gradesRes.value?.data?.data?.salaryGrades || []);
    }

    setHydrating(false);
  };

  // Sync Staff, Leaves, Positions, Attendance, Salary Grades & Headmaster Audit Directives
  useEffect(() => {
    hydrateHrData();
    const handleSync = () => {
      hydrateHrData();
    };
    window.addEventListener("gbs_hr_audit_request_updated", handleSync);
    window.addEventListener("gbs_staff_attendance_updated", handleSync);
    return () => {
      window.removeEventListener("gbs_hr_audit_request_updated", handleSync);
      window.removeEventListener("gbs_staff_attendance_updated", handleSync);
    };
  }, [isDemoMode]);

  // Form for New Staff Onboarding
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);
  const [newStaff, setNewStaff] = useState({
    name: "",
    role: "TEACHER",
    jobTitle: "Subject Teacher",
    department: "Academic Faculty",
    email: "",
    phone: "",
    salary: "3000"
  });

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    const demoCheck = checkDemoEntryLimit("users", "HR Staff Onboarding", employees.length);
    if (!demoCheck.allowed) {
      showToast("error", "Demo Trial Limit (10/10)", demoCheck.message);
      return;
    }
    const parts = newStaff.name.trim().split(/\s+/);
    const firstName = parts[0] || "";
    const lastName = parts.slice(1).join(" ") || "Member";
    if (!firstName || !newStaff.email?.trim()) {
      showToast("error", "Validation Error", "Full name and valid email address are required.");
      return;
    }

    const salaryNum = parseFloat(newStaff.salary || 0);
    if (Number.isNaN(salaryNum) || salaryNum < 0) {
      showToast("error", "Validation Error", "Monthly salary must be a valid non-negative number.");
      return;
    }

    const allowedRoles = ["TEACHER", "STAFF", "SECRETARY", "ACCOUNTANT", "HR", "CLINIC_DOCTOR", "CLINIC_NURSE"];
    const selectedRole = allowedRoles.includes(String(newStaff.role || "").toUpperCase())
      ? String(newStaff.role).toUpperCase()
      : (String(newStaff.role || "").toUpperCase().includes("TEACH") ? "TEACHER" : "STAFF");

    setSubmitting(true);
    try {
      const res = await apiClient.post("/users/register-staff-direct", {
        firstName,
        lastName,
        email: newStaff.email.trim(),
        phone: newStaff.phone.trim(),
        role: selectedRole,
        department: newStaff.department.trim() || "Academic Faculty",
        baseSalary: salaryNum,
        jobTitle: newStaff.jobTitle?.trim() || selectedRole
      });
      const createdFromApi = res.data?.data?.user || res.data?.data;
      trackDemoEntryCreated("users");
      setShowAddStaffModal(false);
      setNewStaff({ name: "", role: "TEACHER", jobTitle: "Subject Teacher", department: "Academic Faculty", email: "", phone: "", salary: "3000" });
      await hydrateHrData();
      showToast("success", "Staff Member Activated", `Successfully onboarded ${createdFromApi?.firstName || firstName} ${createdFromApi?.lastName || lastName} (${selectedRole}) to PostgreSQL.`);
    } catch (err) {
      if (handleAuthError(err)) return;
      const errCode = err.response?.data?.code;
      showToast("error", errCode === "DEMO_TRIAL_LIMIT_REACHED" ? "Demo Trial Limit (10/10)" : "Staff Onboarding Error", err.response?.data?.message || "Failed to register staff member to institutional database.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStaff = async (e) => {
    e.preventDefault();
    if (!editingStaff) return;
    const salaryNum = parseFloat(editingStaff.salary);
    if (Number.isNaN(salaryNum) || salaryNum < 0) {
      showToast("error", "Validation Error", "Base salary must be a valid non-negative number.");
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.patch(`/hr/staff/${encodeURIComponent(editingStaff.id)}`, {
        department: editingStaff.department,
        jobTitle: editingStaff.jobTitle,
        phone: editingStaff.phone,
        qualification: editingStaff.qualification,
        baseSalary: salaryNum,
        isActive: editingStaff.status === "ACTIVE"
      });
      setEditingStaff(null);
      await hydrateHrData();
      showToast("success", "Staff Updated", "Staff compensation, department & status updated in live HR ledger.");
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Update Failed", err.response?.data?.message || "Could not update staff member profile.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateLeave = async (e) => {
    e.preventDefault();
    if (!newLeaveForm.startDate || !newLeaveForm.endDate || !newLeaveForm.reason?.trim()) {
      showToast("error", "Missing Leave Fields", "Start date, end date, and reason are required.");
      return;
    }
    setSubmitting(true);
    try {
      const sel = employees.find((emp) => String(emp.id) === String(newLeaveForm.staffId));
      await apiClient.post("/hr/leaves", {
        staffId: newLeaveForm.staffId || undefined,
        staffName: sel?.name,
        staffRole: sel?.role,
        leaveType: newLeaveForm.leaveType,
        startDate: newLeaveForm.startDate,
        endDate: newLeaveForm.endDate,
        reason: newLeaveForm.reason.trim()
      });
      setNewLeaveForm({ staffId: "", leaveType: "ANNUAL", startDate: "", endDate: "", reason: "" });
      await hydrateHrData();
      showToast("success", "Leave Recorded", "Staff leave request recorded and queued for adjudication.");
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Leave Submission Error", err.response?.data?.message || "Could not submit leave request.");
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Leave Approval / Decline
  const handleUpdateLeaveStatus = async (id, nextStatus) => {
    setSubmitting(true);
    try {
      await apiClient.patch(`/hr/leaves/${encodeURIComponent(id)}/status`, { status: nextStatus });
      await hydrateHrData();
      showToast("success", `Leave ${nextStatus}`, `Leave request ${id} marked ${nextStatus} in the institutional HR ledger.`);
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Leave Status Error", err.response?.data?.message || "Could not update leave request on server.");
    } finally {
      setSubmitting(false);
    }
  };

  // Real dynamic workforce compliance rate derived from active/verified roster & attendance
  const dynamicCompliancePct = useMemo(() => {
    if (attendanceRecords.length > 0) {
      const presentCount = attendanceRecords.filter((r) => r.status !== "ABSENT").length;
      return `${Math.round((presentCount / attendanceRecords.length) * 1000) / 10}%`;
    }
    if (employees.length === 0) return "0.0%";
    const activeCount = employees.filter((e) => e.status === "ACTIVE").length;
    return `${Math.round((activeCount / employees.length) * 1000) / 10}%`;
  }, [employees, attendanceRecords]);

  // Compile & Send Official HR Audit Report to Headmaster
  const handleCompileAndSendAudit = async (requestId) => {
    const reqObj = hrAuditRequests.find((r) => String(r.id) === String(requestId));
    const activeStaff = employees.filter((e) => e.status === "ACTIVE").length;
    const totalPayroll = employees.reduce((acc, e) => acc + (parseFloat(e.salary) || 0), 0);

    const baseReport = {
      id: `HR-REPORT-${Date.now()}`,
      requestId,
      title: `HR Institutional Audit Report: ${reqObj?.title || requestId}`,
      compiledBy: `${currentUser.firstName || "School"} ${currentUser.lastName || "HR Officer"} (${currentUser.role || "HR"})`,
      compiledAt: new Date().toISOString(),
      schoolName,
      currencyCode: activeCurrency.code,
      currencySymbol,
      period: reqObj?.period || `Current Academic Term (${new Date().getFullYear()})`,
      metrics: {
        totalEmployees: employees.length,
        activeEmployees: activeStaff,
        academicFacultyCount: employees.filter((e) => String(e.department || "").toLowerCase().includes("academic") || String(e.department || "").toLowerCase().includes("science") || e.role === "TEACHER").length,
        administrativeStaffCount: employees.filter((e) => e.role !== "TEACHER").length,
        totalMonthlyPayrollBudget: totalPayroll,
        annualizedPayrollCommitment: totalPayroll * 12,
        overallStaffComplianceRate: dynamicCompliancePct,
        totalLeaveDaysUtilized: leaveRequests.filter((l) => l.status === "APPROVED").reduce((acc, l) => acc + Number(l.days || 0), 0),
        pendingLeaveRequests: leaveRequests.filter((l) => l.status === "PENDING").length
      },
      findings: `Verified ${employees.length} personnel (${activeStaff} active), ${attendanceRecords.length} logged workplace clock-ins, and ${activeCurrency.code} ${totalPayroll.toLocaleString()} monthly compensation baseline.`,
      status: "SUBMITTED_TO_HEADMASTER"
    };
    const seal = await computePayloadDigest(baseReport);
    const auditReport = { ...baseReport, cryptographicSeal: seal };

    setSubmitting(true);
    try {
      await apiClient.post("/headmaster-ops/hr-audits/reports", auditReport);
      await hydrateHrData();
      window.dispatchEvent(new CustomEvent("gbs_hr_audit_submitted", { detail: { auditReport } }));
      showToast("success", "Audit Report Dispatched to Headmaster", `HR Audit Report "${auditReport.id}" compiled, sealed (${seal.slice(0, 18)}), and delivered to the Headmaster.`);
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Audit Submission Failed", err.response?.data?.message || "Could not deliver HR Audit Report to Headmaster.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunSalaryCalc = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiClient.post("/hr/salary-grouping/calculate", {
        baseStepAmount: parseFloat(salaryCalcForm.baseStepAmount),
        qualificationRatio: parseFloat(salaryCalcForm.qualificationRatio),
        yearsOfService: parseFloat(salaryCalcForm.yearsOfService),
        branchAllowance: parseFloat(salaryCalcForm.branchAllowance),
        responsibilityAllowance: parseFloat(salaryCalcForm.responsibilityAllowance),
        housingTransportAllowance: parseFloat(salaryCalcForm.housingTransportAllowance),
        performanceBonus: parseFloat(salaryCalcForm.performanceBonus)
      });
      setSalaryCalcResult(res.data?.data || null);
      showToast("success", "Salary Progression Calculated", `Computed gross salary in ${activeCurrency.code} (${currencySymbol}).`);
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Salary Calculation Error", err.response?.data?.message || "Invalid salary calculation parameters.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSalaryGrade = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.post("/finance/salary-grades", {
        gradeCode: newGradeForm.gradeCode,
        name: newGradeForm.name,
        minSalary: parseFloat(newGradeForm.minSalary),
        maxSalary: parseFloat(newGradeForm.maxSalary)
      });
      setNewGradeForm({ gradeCode: "", name: "", minSalary: "", maxSalary: "" });
      await hydrateHrData();
      showToast("success", "Salary Grade Saved", "Official salary grade synced to Accountant & HR ledgers.");
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Salary Grade Error", err.response?.data?.message || "Could not create salary grade.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePosition = async (e) => {
    e.preventDefault();
    if (!newPositionForm.title.trim()) return;
    setSubmitting(true);
    try {
      await apiClient.post("/hr/positions", newPositionForm);
      setNewPositionForm({ title: "", department: "Academic Directorate", schoolTier: "ALL", responsibilities: "" });
      await hydrateHrData();
      showToast("success", "Position Created", "New HR institutional role registered.");
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Position Error", err.response?.data?.message || "Failed to create position.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignPosition = async (e) => {
    e.preventDefault();
    if (!assignPosForm.staffId || !assignPosForm.positionTitle) {
      showToast("error", "Validation Error", "Select both staff member and position title.");
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.post("/hr/assign-position", assignPosForm);
      setAssignPosForm({ staffId: "", positionTitle: "", schoolTier: "ALL", department: "Academics" });
      await hydrateHrData();
      showToast("success", "Position Assigned", "Staff governance assignment saved across devices.");
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Assignment Error", err.response?.data?.message || "Could not assign staff position.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteHrPosition = async (posId) => {
    setSubmitting(true);
    try {
      await apiClient.delete(`/hr/positions/${encodeURIComponent(posId)}`);
      setConfirmDeletePosId(null);
      await hydrateHrData();
      showToast("success", "Position Removed", "HR position deleted from directory.");
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast("error", "Delete Failed", err.response?.data?.message || "Could not delete position.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout");
    } catch { }
    clearAuthStorage();
    sessionStorage.clear();
    navigate("/login/hr");
  };

  const totalMonthlyPayroll = employees.reduce((acc, e) => acc + (parseFloat(e.salary) || 0), 0);
  const pendingAuditsCount = hrAuditRequests.filter((r) => ["PENDING_HR_SUBMISSION", "PENDING_HR_ACTION"].includes(r.status)).length;
  const pendingLeavesCount = leaveRequests.filter((l) => l.status === "PENDING").length;

  const uniqueDepartments = useMemo(() => {
    const set = new Set(employees.map((e) => e.department).filter(Boolean));
    return ["ALL", ...Array.from(set)];
  }, [employees]);

  const qNormalized = staffSearch.trim().toLowerCase();

  const filteredEmployees = useMemo(() => {
    return employees.filter((e) => {
      const deptOk = departmentFilter === "ALL" || e.department === departmentFilter;
      const qOk =
        !qNormalized ||
        `${e.name} ${e.role} ${e.jobTitle || ""} ${e.department} ${e.email} ${e.id}`.toLowerCase().includes(qNormalized);
      return deptOk && qOk;
    });
  }, [employees, qNormalized, departmentFilter]);

  const filteredLeaves = useMemo(() => {
    if (!qNormalized) return leaveRequests;
    return leaveRequests.filter((lv) =>
      `${lv.id} ${lv.employeeName} ${lv.type} ${lv.reason || ""} ${lv.status}`.toLowerCase().includes(qNormalized)
    );
  }, [leaveRequests, qNormalized]);

  const filteredAuditRequests = useMemo(() => {
    if (!qNormalized) return hrAuditRequests;
    return hrAuditRequests.filter((r) =>
      `${r.id} ${r.title} ${r.requestedBy} ${r.period} ${r.scope || ""} ${r.status}`.toLowerCase().includes(qNormalized)
    );
  }, [hrAuditRequests, qNormalized]);

  const filteredAttendance = useMemo(() => {
    if (!qNormalized) return attendanceRecords;
    return attendanceRecords.filter((rec) =>
      `${rec.staffName || ""} ${rec.designation || ""} ${rec.shiftDate || ""} ${rec.status || ""} ${rec.verificationStatus || ""}`.toLowerCase().includes(qNormalized)
    );
  }, [attendanceRecords, qNormalized]);

  const hrMenuItems = [
    { id: "staff_roster", label: "Staff & Faculty Directory", icon: "👥", group: "Personnel Management", badge: employees.length || null, description: "Organized directory of teaching faculty, administrative officers, governance roles & campus staff" },
    { id: "leaves", label: "Leave & Absence Desk", icon: "🏖️", group: "Personnel Management", badge: pendingLeavesCount || null, description: "Submit, approve or decline staff annual, medical, maternity & study leave requests" },
    { id: "hr_audits", label: "Attendance & Headmaster Audits", icon: "⚖️", group: "Governance & Payroll", badge: pendingAuditsCount || null, description: "Audit campus clock-ins and submit verified HR compliance reports to Headmaster" },
    { id: "payroll_structure", label: "Payroll & Salary Tiers", icon: "💰", group: "Governance & Payroll", description: `Configure staff grade tiers & progression in ${activeCurrency.code} (${currencySymbol}) synced to Accountant` },
    { id: "calls", label: "Live Interviews & Calls", icon: "🎥", group: "Comms & Welfare", description: "Two-way video and voice interviews with applicants, Headmaster & staff" },
    { id: "clinic", label: "My Health Status", icon: "🩺", group: "Comms & Welfare", description: "Read-only personal health summary and hospital referral notice" }
  ];

  const hrKpis = [
    {
      label: "Total Personnel",
      value: `${employees.length} Staff`,
      meta: `${employees.filter((e) => e.status === "ACTIVE").length} active across campus`,
      icon: "👥",
      onClick: () => setActiveTab("staff_roster")
    },
    {
      label: "Attendance & Audits",
      value: `${pendingAuditsCount} Pending`,
      meta: `${attendanceRecords.length} clock-in logs • ${dynamicCompliancePct}`,
      icon: "⚖️",
      onClick: () => setActiveTab("hr_audits")
    },
    {
      label: "Leave Applications",
      value: `${pendingLeavesCount} Pending`,
      meta: `${leaveRequests.length} leave records`,
      icon: "🏖️",
      onClick: () => setActiveTab("leaves")
    },
    {
      label: `Monthly Payroll (${activeCurrency.code})`,
      value: `${currencySymbol}${totalMonthlyPayroll.toLocaleString()}`,
      meta: "Synced with Accountant",
      icon: "💰",
      onClick: () => setActiveTab("payroll_structure")
    }
  ];

  return (
    <div className="role-theme-hr gbs-bp-light-surface">
      <GBSDashboardBlueprintShell
        role="HR"
        roleLabel="Director of Human Resources"
        currentUser={currentUser}
        schoolNameOverride={schoolName}
        schoolLogoOverride={customSchoolLogo}
        heroSubtitle={`Workforce & Personnel Operations • ${employees.length} Personnel • Compliance: ${dynamicCompliancePct} • Currency: ${activeCurrency.code} (${currencySymbol})`}
        kpis={hrKpis}
        menuItems={hrMenuItems}
        blueprintOverview={{
          analyticsTitle: "Workforce, Attendance & Payroll Governance Overview",
          primarySeriesLabel: "Live Personnel Count",
          secondarySeriesLabel: "Active Target",
          analyticsSeries: [
            { label: "Total Staff", current: employees.length, baseline: employees.filter((e) => e.status === "ACTIVE").length },
            { label: "Clock-Ins", current: attendanceRecords.length, baseline: employees.length },
            { label: "Leaves", current: leaveRequests.length, baseline: Math.max(0, leaveRequests.length - pendingLeavesCount) },
            { label: "Pending Leaves", current: pendingLeavesCount, baseline: 0 },
            { label: "Pending Audits", current: pendingAuditsCount, baseline: 0 }
          ],
          quickActions: [
            { id: "hq_ros", label: "Staff Roster", icon: "👥", targetTab: "staff_roster" },
            { id: "hq_lvs", label: "Leave Requests", icon: "🏖️", targetTab: "leaves" },
            { id: "hq_aud", label: "HR Audits", icon: "⚖️", targetTab: "hr_audits" },
            { id: "hq_pay", label: "Salary Tiers", icon: "💰", targetTab: "payroll_structure" },
            { id: "hq_cal", label: "Live Interviews", icon: "🎥", targetTab: "calls" },
            { id: "hq_cli", label: "My Health", icon: "🩺", targetTab: "clinic" }
          ],
          activitiesViewAllTab: "leaves",
          recentActivities: [
            ...(leaveRequests.slice(0, 3).map((lv, i) => ({
              id: lv.id || `hlv_${i}`,
              icon: "🏖️",
              tone: String(lv.status || "").toUpperCase() === "APPROVED" ? "green" : "gold",
              text: `Leave (${lv.status || "PENDING"}): ${lv.employeeName || lv.staffName || "Staff Member"} — ${lv.type || lv.leaveType || "ANNUAL"}`,
              time: (lv.from || lv.startDate) ? new Date(lv.from || lv.startDate).toLocaleDateString() : "Filed",
              targetTab: "leaves"
            }))),
            ...(employees.slice(0, 2).map((emp, i) => ({
              id: emp.id || `hemp_${i}`,
              icon: "👤",
              tone: "blue",
              text: `Staff Member: ${emp.name || emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || emp.email} (${emp.role || "STAFF"})`,
              time: emp.status || "ACTIVE",
              targetTab: "staff_roster"
            }))),
            ...(leaveRequests.length === 0 && employees.length === 0
              ? [{ id: "hr_sync", icon: "✅", tone: "green", text: "HR governance workspace synchronized", time: "Live", targetTab: "staff_roster" }]
              : [])
          ].slice(0, 5),
          calendarViewAllTab: "hr_audits",
          calendarItems: [
            { id: "hc1", time: "Daily Roll Call", title: `${attendanceRecords.length} Workplace Clock-In Log(s) (${dynamicCompliancePct})`, dotColor: "#16A34A", targetTab: "hr_audits" },
            { id: "hc2", time: "Leave Queue", title: `${pendingLeavesCount} Leave Request(s) Pending Review`, dotColor: "#DC2626", targetTab: "leaves" },
            { id: "hc3", time: "Monthly Cycle", title: `Payroll Estimate: ${currencySymbol}${totalMonthlyPayroll.toLocaleString()} (${activeCurrency.code})`, dotColor: "#D97706", targetTab: "payroll_structure" }
          ],
          notificationsViewAllTab: "leaves",
          notificationBadgeCount: pendingLeavesCount + pendingAuditsCount,
          notifications: [
            { id: "hn1", tone: pendingLeavesCount > 0 ? "red" : "green", icon: pendingLeavesCount > 0 ? "!" : "✓", title: `${pendingLeavesCount} Pending Staff Leave Application(s)`, subtitle: "Review & approve leave dates", targetTab: "leaves" },
            { id: "hn2", tone: pendingAuditsCount > 0 ? "gold" : "blue", icon: "i", title: `${pendingAuditsCount} HR Governance Audit(s) Pending`, subtitle: "Compile & submit SHA-256 report to Headmaster", targetTab: "hr_audits" },
            { id: "hn3", tone: "green", icon: "✓", title: `${employees.length} Institutional Personnel Active`, subtitle: `Monthly payroll synced in ${activeCurrency.code}`, targetTab: "payroll_structure" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchPlaceholder="Search staff, departments, leave requests, clock-ins, salary tiers..."
        searchQuery={staffSearch}
        onSearchChange={setStaffSearch}
        notificationCount={pendingAuditsCount + pendingLeavesCount}
        onNotificationsClick={() => setActiveTab("leaves")}
        onMessagesClick={() => setActiveTab("calls")}
        onOpenOperatingGuide={() => setShowHRGuideModal(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={handleLogout}
        testId="hr-blueprint-dashboard"
        extraTopActions={
          <button
            type="button"
            data-testid="hr-onboard-staff-btn"
            className="gbs-bp-top-btn maroon"
            onClick={() => setShowAddStaffModal(true)}
          >
            ➕ Onboard Staff
          </button>
        }
        topNoticeBanner={
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <LiveCallLauncherAndReceiver
              variant="GLOBAL_RECEIVER"
              userRole="HR"
              currentUser={currentUser}
              onFeedback={handleChildFeedback("Live Conference")}
            />
            {loadError && (
              <div
                data-testid="hr-load-error-banner"
                style={{
                  background: "#FEF2F2",
                  border: "1.5px solid #DC2626",
                  borderRadius: "12px",
                  padding: "12px 16px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  color: "#991B1B"
                }}
              >
                <span style={{ fontSize: "0.86rem", fontWeight: 700 }}>⚠️ {loadError}</span>
                <button
                  type="button"
                  disabled={hydrating}
                  onClick={hydrateHrData}
                  style={{
                    background: "#DC2626",
                    color: "#FFFFFF",
                    border: "none",
                    borderRadius: "8px",
                    padding: "6px 12px",
                    fontSize: "0.78rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  {hydrating ? "Retrying..." : "↻ Retry"}
                </button>
              </div>
            )}
            {notification && (
              <div
                style={{
                  background: notification.type === "success" ? "#ECFDF5" : "#FEF2F2",
                  border: `1.5px solid ${notification.type === "success" ? "#059669" : "#DC2626"}`,
                  borderRadius: "12px",
                  padding: "12px 16px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  color: INK
                }}
              >
                <div>
                  <strong style={{ color: notification.type === "success" ? "#065F46" : "#991B1B", display: "block", fontSize: "0.88rem" }}>
                    {notification.type === "success" ? "✅" : "⚠️"} {notification.title}
                  </strong>
                  <span style={{ fontSize: "0.82rem", color: MUTED }}>{notification.message}</span>
                </div>
                <span style={{ fontSize: "0.72rem", color: MUTED, flexShrink: 0 }}>{notification.timestamp}</span>
              </div>
            )}
          </div>
        }
      >
        {/* Global HR Search Quick-Jump Panel */}
        {qNormalized && (() => {
          const matchedPositions = hrPositions.filter((p) =>
            `${p.title || ""} ${p.department || ""} ${p.schoolTier || ""}`.toLowerCase().includes(qNormalized)
          );
          const matchedAssignments = staffAssignments.filter((a) =>
            `${a.staffName || ""} ${a.positionTitle || ""} ${a.department || ""}`.toLowerCase().includes(qNormalized)
          );
          const matchedGrades = salaryGrades.filter((g) =>
            `${g.gradeCode || ""} ${g.name || ""}`.toLowerCase().includes(qNormalized)
          );
          const buckets = [
            { id: "staff_roster", label: "Staff Directory", count: filteredEmployees.length },
            { id: "staff_roster", label: "Positions & Roles", count: matchedPositions.length + matchedAssignments.length, key: "pos" },
            { id: "leaves", label: "Leave Requests", count: filteredLeaves.length },
            { id: "hr_audits", label: "HR Audits", count: filteredAuditRequests.length },
            { id: "hr_audits", label: "Clock-Ins", count: filteredAttendance.length, key: "att" },
            { id: "payroll_structure", label: "Salary Grades", count: matchedGrades.length }
          ];
          const totalHits = buckets.reduce((sum, b) => sum + b.count, 0);
          return (
            <div
              data-testid="hr-global-search-panel"
              style={{
                background: "#FFFFFF",
                border: `2px solid ${GOLD}`,
                borderLeft: `5px solid ${MAROON}`,
                borderRadius: "12px",
                padding: "12px 16px",
                marginBottom: "14px",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                boxShadow: "0 6px 18px rgba(74, 4, 4, 0.08)"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <span style={{ color: INK, fontSize: "0.84rem", fontWeight: 800 }}>
                  🔎 Global HR Search for &ldquo;{staffSearch}&rdquo; — <strong style={{ color: MAROON }}>{totalHits}</strong> match(es)
                </span>
                <button
                  type="button"
                  onClick={() => setStaffSearch("")}
                  style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", color: INK, borderRadius: "6px", padding: "3px 10px", fontSize: "0.75rem", cursor: "pointer", fontWeight: 700 }}
                >
                  ✕ Clear Search
                </button>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {buckets.map((b) => (
                  <button
                    key={b.key || b.id}
                    type="button"
                    onClick={() => setActiveTab(b.id)}
                    style={{
                      background: activeTab === b.id ? MAROON : b.count > 0 ? "#FEF3C7" : "#F8FAFC",
                      border: `1px solid ${activeTab === b.id ? GOLD : b.count > 0 ? GOLD : "#CBD5E1"}`,
                      color: activeTab === b.id ? "#FFFFFF" : b.count > 0 ? MAROON : MUTED,
                      borderRadius: "8px",
                      padding: "4px 10px",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    {b.label} ({b.count})
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Daily HR Officer Workplace Clock-In Widget */}
        <div className="gbs-overview-only">
          <StaffAttendanceClockWidget
            roleOverride="HR"
            currentUser={currentUser}
            onFeedback={handleChildFeedback("STAFF CLOCK-IN DESK")}
          />
        </div>

        {/* TAB 1: CLEANLY ORGANIZED STAFF & FACULTY DIRECTORY */}
        {activeTab === "staff_roster" && (
          <div className="role-workspace-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "14px" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 900, color: MAROON }}>
                  👥 INSTITUTIONAL STAFF &amp; FACULTY DIRECTORY ({filteredEmployees.length} of {employees.length})
                </h3>
                <p style={{ margin: "3px 0 0", color: MUTED, fontSize: "0.83rem" }}>
                  Cleanly organized registry of all teaching faculty, administrators, and operational personnel.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddStaffModal(true)}
                style={{
                  background: MAROON,
                  color: "#FFFFFF",
                  border: `1.5px solid ${GOLD}`,
                  borderRadius: "9px",
                  padding: "9px 15px",
                  fontSize: "0.82rem",
                  fontWeight: 800,
                  cursor: "pointer"
                }}
              >
                ➕ Onboard New Staff Member
              </button>
            </div>

            {/* Search & Department Filter Bar */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", marginBottom: "14px" }}>
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Search by name, role, email, or staff ID..."
                aria-label="Search staff directory"
                style={{ flex: "1 1 240px", maxWidth: "360px" }}
              />
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {uniqueDepartments.slice(0, 6).map((dept) => {
                  const act = departmentFilter === dept;
                  return (
                    <button
                      key={dept}
                      type="button"
                      onClick={() => setDepartmentFilter(dept)}
                      style={{
                        background: act ? MAROON : "#F8FAFC",
                        color: act ? "#FFFFFF" : INK,
                        border: act ? `1.5px solid ${GOLD}` : "1px solid #CBD5E1",
                        borderRadius: "8px",
                        padding: "6px 11px",
                        fontSize: "0.76rem",
                        fontWeight: 800,
                        cursor: "pointer"
                      }}
                    >
                      {dept}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="gbs-bp-table-wrap">
              <table className="role-table">
                <thead>
                  <tr>
                    <th>Staff ID</th>
                    <th>Full Name &amp; Role</th>
                    <th>Department</th>
                    <th>Contact</th>
                    <th>Monthly Salary ({activeCurrency.code})</th>
                    <th>Compliance</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ padding: "28px 16px", textAlign: "center", color: MUTED }}>
                        No staff members match this filter. Click <strong>➕ Onboard New Staff Member</strong> to add certified faculty and staff.
                      </td>
                    </tr>
                  ) : (
                    filteredEmployees.map((emp) => (
                      <tr key={emp.id}>
                        <td style={{ fontFamily: "monospace", fontWeight: 800, color: MAROON }}>{emp.id}</td>
                        <td>
                          <strong style={{ color: INK, display: "block" }}>{emp.name}</strong>
                          <span style={{ fontSize: "0.76rem", color: MUTED }}>{emp.role}</span>
                        </td>
                        <td>{emp.department}</td>
                        <td style={{ fontSize: "0.8rem" }}>
                          <div>{emp.email || "—"}</div>
                          <div style={{ color: MUTED }}>{emp.phone || "On File"}</div>
                        </td>
                        <td style={{ fontWeight: 800, color: "#047857" }}>
                          {currencySymbol}{Number(emp.salary || 0).toLocaleString()}
                        </td>
                        <td>
                          <span className="gbs-bp-badge approved">✓ {emp.compliance} Vetted</span>
                        </td>
                        <td>
                          <span className={`gbs-bp-badge ${emp.status === "ACTIVE" ? "approved" : "pending"}`}>
                            {emp.status}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              onClick={() => setEditingStaff({ ...emp })}
                              style={{
                                background: MAROON,
                                border: `1px solid ${GOLD}`,
                                color: "#FFFFFF",
                                borderRadius: "8px",
                                padding: "6px 10px",
                                fontSize: "0.74rem",
                                fontWeight: 800,
                                cursor: "pointer"
                              }}
                              aria-label="Edit staff compensation, role or active status"
                            >
                              ✏️ Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => navigateToDetail(navigate, "staff", emp.id, emp, { returnTab: activeTab })}
                              style={{
                                background: "#F8FAFC",
                                border: `1px solid ${MAROON}`,
                                color: MAROON,
                                borderRadius: "8px",
                                padding: "6px 10px",
                                fontSize: "0.74rem",
                                fontWeight: 800,
                                cursor: "pointer"
                              }}
                              aria-label="View full staff profile"
                            >
                              🔍 Profile
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Governance Positions & Staff Role Assignments */}
            <div style={{ marginTop: "22px", borderTop: "1.5px solid #E2E8F0", paddingTop: "18px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: "16px" }}>
              <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: "12px", padding: "14px" }}>
                <h4 style={{ margin: "0 0 8px", color: MAROON, fontWeight: 900, fontSize: "0.95rem" }}>
                  🏛️ Institutional Governance Positions ({hrPositions.length})
                </h4>
                <form onSubmit={handleCreatePosition} style={{ display: "grid", gap: "8px", marginBottom: "12px" }}>
                  <input
                    type="text"
                    placeholder="Position title (e.g. Head of Science)"
                    value={newPositionForm.title}
                    onChange={(e) => setNewPositionForm({ ...newPositionForm, title: e.target.value })}
                    style={{ padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" }}
                  />
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <input
                      type="text"
                      placeholder="Department"
                      value={newPositionForm.department}
                      onChange={(e) => setNewPositionForm({ ...newPositionForm, department: e.target.value })}
                      style={{ padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" }}
                    />
                    <select
                      value={newPositionForm.schoolTier}
                      onChange={(e) => setNewPositionForm({ ...newPositionForm, schoolTier: e.target.value })}
                      style={{ padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" }}
                    >
                      <option value="ALL">All School Tiers</option>
                      <option value="BASIC">Basic School</option>
                      <option value="JHS">Junior High</option>
                      <option value="SHS">Senior High</option>
                      <option value="UNIVERSITY">University</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{ background: MAROON, color: "#FFFFFF", border: `1px solid ${GOLD}`, borderRadius: "8px", padding: "7px 12px", fontWeight: 800, cursor: "pointer", fontSize: "0.8rem" }}
                  >
                    ➕ Add Governance Position
                  </button>
                </form>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "200px", overflowY: "auto" }}>
                  {hrPositions.length === 0 ? (
                    <span style={{ fontSize: "0.8rem", color: MUTED }}>No HR governance positions defined yet.</span>
                  ) : (
                    hrPositions.slice(0, 12).map((pos) => (
                      <div key={pos.id} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: "8px", padding: "8px 10px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                        <div>
                          <strong style={{ fontSize: "0.82rem", color: INK }}>{pos.title}</strong>
                          <span style={{ display: "block", fontSize: "0.72rem", color: MUTED }}>{pos.department} • {pos.tierLabel || pos.schoolTier}</span>
                        </div>
                        {pos.source !== "INSTITUTIONAL_POSITIONS" && (
                          confirmDeletePosId === pos.id ? (
                            <div style={{ display: "flex", gap: "4px" }}>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleDeleteHrPosition(pos.id)}
                                style={{ background: "#B91C1C", color: "#FFFFFF", border: "none", borderRadius: "6px", padding: "3px 8px", fontSize: "0.72rem", fontWeight: 800, cursor: "pointer" }}
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePosId(null)}
                                style={{ background: "#F8FAFC", color: INK, border: "1px solid #CBD5E1", borderRadius: "6px", padding: "3px 8px", fontSize: "0.72rem", fontWeight: 700, cursor: "pointer" }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePosId(pos.id)}
                              style={{ background: "#FEF2F2", color: "#B91C1C", border: "1px solid #FECACA", borderRadius: "6px", padding: "3px 8px", fontSize: "0.72rem", fontWeight: 800, cursor: "pointer" }}
                            >
                              Remove
                            </button>
                          )
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: "12px", padding: "14px" }}>
                <h4 style={{ margin: "0 0 8px", color: MAROON, fontWeight: 900, fontSize: "0.95rem" }}>
                  📌 Assigned Officeholders ({staffAssignments.length})
                </h4>
                <form onSubmit={handleAssignPosition} style={{ display: "grid", gap: "8px", marginBottom: "12px" }}>
                  <select
                    value={assignPosForm.staffId}
                    onChange={(e) => setAssignPosForm({ ...assignPosForm, staffId: e.target.value })}
                    style={{ padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" }}
                  >
                    <option value="">-- Select Staff Member --</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.role})</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Position title to assign"
                    value={assignPosForm.positionTitle}
                    onChange={(e) => setAssignPosForm({ ...assignPosForm, positionTitle: e.target.value })}
                    style={{ padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" }}
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{ background: "#0F172A", color: "#FFFFFF", border: `1px solid ${GOLD}`, borderRadius: "8px", padding: "7px 12px", fontWeight: 800, cursor: "pointer", fontSize: "0.8rem" }}
                  >
                    ✓ Assign Staff Position
                  </button>
                </form>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "200px", overflowY: "auto" }}>
                  {staffAssignments.length === 0 ? (
                    <span style={{ fontSize: "0.8rem", color: MUTED }}>No governance officeholders assigned yet.</span>
                  ) : (
                    staffAssignments.slice(0, 12).map((a, i) => (
                      <div key={a.id || `${a.staffId}-${i}`} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: "8px", padding: "8px 10px" }}>
                        <strong style={{ fontSize: "0.82rem", color: INK }}>{a.staffName}</strong>
                        <span style={{ display: "block", fontSize: "0.74rem", color: MAROON, fontWeight: 700 }}>{a.positionTitle}</span>
                        <span style={{ display: "block", fontSize: "0.7rem", color: MUTED }}>{a.department} • {a.assignedDate || "Active"}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: HEADMASTER AUDIT DIRECTIVES & CAMPUS CLOCK-IN AUDITS */}
        {activeTab === "hr_audits" && (
          <div className="role-workspace-card">
            <div style={{ marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 900, color: MAROON }}>
                ⚖️ HEADMASTER HR AUDIT DIRECTIVES &amp; WORKPLACE ATTENDANCE AUDITS
              </h3>
              <p style={{ margin: "3px 0 0", color: MUTED, fontSize: "0.83rem" }}>
                Receive official audit requests from the Headmaster, inspect live staff clock-ins, and submit SHA-256 sealed HR compliance reports.
              </p>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "14px", marginBottom: "24px" }}>
              {filteredAuditRequests.length === 0 ? (
                <div style={{ padding: "24px", textAlign: "center", color: MUTED, background: "#F8FAFC", borderRadius: "12px", border: "1px dashed #CBD5E1" }}>
                  📋 No matching HR audit directives from the Headmaster. Executive audit inquiries appear here in real time.
                </div>
              ) : (
                filteredAuditRequests.map((req) => (
                  <div
                    key={req.id}
                    style={{
                      background: "#FFFFFF",
                      border: ["PENDING_HR_SUBMISSION", "PENDING_HR_ACTION"].includes(req.status) ? `2px solid ${GOLD}` : "1px solid #E2E8F0",
                      borderLeft: `5px solid ${MAROON}`,
                      borderRadius: "12px",
                      padding: "16px"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
                      <div>
                        <span style={{ fontSize: "0.72rem", color: MAROON, fontWeight: 900 }}>DIRECTIVE: {req.id}</span>
                        <h4 style={{ margin: "3px 0 0", fontSize: "1.02rem", color: INK, fontWeight: 900 }}>{req.title}</h4>
                        <div style={{ fontSize: "0.8rem", color: MUTED, marginTop: "3px" }}>
                          Requested by <strong>{req.requestedBy}</strong> • Period: <strong>{req.period}</strong>
                        </div>
                      </div>
                      <span className={`gbs-bp-badge ${["PENDING_HR_SUBMISSION", "PENDING_HR_ACTION"].includes(req.status) ? "pending" : "approved"}`}>
                        {["PENDING_HR_SUBMISSION", "PENDING_HR_ACTION"].includes(req.status) ? "⏳ ACTION REQUIRED" : "✓ SUBMITTED"}
                      </span>
                    </div>

                    <p style={{ margin: "0 0 12px", fontSize: "0.84rem", color: INK, lineHeight: 1.5 }}>
                      <strong>Scope:</strong> {req.scope}
                    </p>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "10px", marginBottom: "14px" }}>
                      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", padding: "10px 12px", borderRadius: "8px" }}>
                        <span style={{ fontSize: "0.72rem", color: MUTED, display: "block" }}>Total Active Staff</span>
                        <strong style={{ fontSize: "1.05rem", color: MAROON }}>{employees.filter((e) => e.status === "ACTIVE").length} Personnel</strong>
                      </div>
                      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", padding: "10px 12px", borderRadius: "8px" }}>
                        <span style={{ fontSize: "0.72rem", color: MUTED, display: "block" }}>Monthly Payroll ({activeCurrency.code})</span>
                        <strong style={{ fontSize: "1.05rem", color: "#047857" }}>{currencySymbol}{totalMonthlyPayroll.toLocaleString()}</strong>
                      </div>
                      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", padding: "10px 12px", borderRadius: "8px" }}>
                        <span style={{ fontSize: "0.72rem", color: MUTED, display: "block" }}>Live Compliance Rate</span>
                        <strong style={{ fontSize: "1.05rem", color: INK }}>{dynamicCompliancePct}</strong>
                      </div>
                    </div>

                    {["PENDING_HR_SUBMISSION", "PENDING_HR_ACTION"].includes(req.status) ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleCompileAndSendAudit(req.id)}
                        style={{
                          background: MAROON,
                          border: `1.5px solid ${GOLD}`,
                          color: "#FFFFFF",
                          padding: "9px 16px",
                          borderRadius: "9px",
                          fontWeight: 800,
                          fontSize: "0.82rem",
                          cursor: "pointer"
                        }}
                      >
                        ⚖️ Compile &amp; Submit Official HR Audit to Headmaster
                      </button>
                    ) : (
                      <div style={{ color: "#047857", fontSize: "0.82rem", fontWeight: 800 }}>
                        ✓ Audit Report sealed and delivered to Headmaster for executive certification.
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Live Campus Staff Workplace Attendance Roll-Call */}
            <div style={{ borderTop: "1.5px solid #E2E8F0", paddingTop: "16px" }}>
              <h4 style={{ margin: "0 0 10px", fontSize: "1rem", fontWeight: 900, color: MAROON }}>
                🕒 LIVE CAMPUS WORKPLACE CLOCK-IN &amp; ATTENDANCE AUDIT ({filteredAttendance.length})
              </h4>
              <div className="gbs-bp-table-wrap">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Staff Member</th>
                      <th>Role / Designation</th>
                      <th>Shift Date</th>
                      <th>Clock-In / Out</th>
                      <th>Punctuality</th>
                      <th>Verification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAttendance.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ padding: "20px", textAlign: "center", color: MUTED }}>
                          No workplace attendance logs recorded yet for {schoolName}. Staff clock-ins appear here live.
                        </td>
                      </tr>
                    ) : (
                      filteredAttendance.slice(0, 30).map((att, idx) => (
                        <tr key={att.id || idx}>
                          <td><strong>{att.staffName || "Staff Member"}</strong></td>
                          <td>{att.designation || att.role || "STAFF"}</td>
                          <td>{att.shiftDate || "—"}</td>
                          <td style={{ fontFamily: "monospace", fontSize: "0.78rem" }}>
                            {att.clockInTimeLabel || "—"} {att.clockOutTimeLabel ? `→ ${att.clockOutTimeLabel}` : ""}
                          </td>
                          <td>
                            <span className={`gbs-bp-badge ${att.status === "LATE" ? "pending" : att.status === "ABSENT" ? "rejected" : "approved"}`}>
                              {att.status || "PRESENT"}
                            </span>
                          </td>
                          <td>{att.verificationStatus || "RECORDED"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: LEAVE & ABSENCE MANAGEMENT */}
        {activeTab === "leaves" && (
          <div className="role-workspace-card">
            <div style={{ marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 900, color: MAROON }}>
                🏖️ STAFF LEAVE &amp; ABSENCE APPLICATIONS ({filteredLeaves.length})
              </h3>
              <p style={{ margin: "3px 0 0", color: MUTED, fontSize: "0.83rem" }}>
                Submit and adjudicate Annual, Medical, Maternity, and Study leave requests across faculty and campus staff.
              </p>
            </div>

            <form onSubmit={handleCreateLeave} style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: "12px", padding: "14px", marginBottom: "16px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px", alignItems: "end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.74rem", fontWeight: 800, color: MAROON, marginBottom: "3px" }}>Staff Member</label>
                <select
                  value={newLeaveForm.staffId}
                  onChange={(e) => setNewLeaveForm({ ...newLeaveForm, staffId: e.target.value })}
                  style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" }}
                >
                  <option value="">-- Current HR / Self --</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.name} ({emp.role})</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.74rem", fontWeight: 800, color: MAROON, marginBottom: "3px" }}>Leave Type</label>
                <select
                  value={newLeaveForm.leaveType}
                  onChange={(e) => setNewLeaveForm({ ...newLeaveForm, leaveType: e.target.value })}
                  style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" }}
                >
                  <option value="ANNUAL">Annual Paid Leave</option>
                  <option value="SICK">Medical / Sick Leave</option>
                  <option value="MATERNITY">Maternity / Parental</option>
                  <option value="STUDY">Study / Conference</option>
                  <option value="CASUAL">Casual Leave</option>
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.74rem", fontWeight: 800, color: MAROON, marginBottom: "3px" }}>Start Date *</label>
                <input type="date" required value={newLeaveForm.startDate} onChange={(e) => setNewLeaveForm({ ...newLeaveForm, startDate: e.target.value })} style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.74rem", fontWeight: 800, color: MAROON, marginBottom: "3px" }}>End Date *</label>
                <input type="date" required value={newLeaveForm.endDate} onChange={(e) => setNewLeaveForm({ ...newLeaveForm, endDate: e.target.value })} style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.74rem", fontWeight: 800, color: MAROON, marginBottom: "3px" }}>Reason *</label>
                <input type="text" required placeholder="Reason for absence" value={newLeaveForm.reason} onChange={(e) => setNewLeaveForm({ ...newLeaveForm, reason: e.target.value })} style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
              </div>
              <button
                type="submit"
                disabled={submitting}
                style={{ background: MAROON, color: "#FFFFFF", border: `1.5px solid ${GOLD}`, borderRadius: "8px", padding: "9px 14px", fontWeight: 800, cursor: "pointer", fontSize: "0.8rem" }}
              >
                ➕ Record Leave Request
              </button>
            </form>

            <div className="gbs-bp-table-wrap">
              <table className="role-table">
                <thead>
                  <tr>
                    <th>Leave ID</th>
                    <th>Staff Member</th>
                    <th>Leave Type</th>
                    <th>Duration &amp; Dates</th>
                    <th>Status</th>
                    <th>HR Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLeaves.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: "28px 16px", textAlign: "center", color: MUTED }}>
                        No staff leave requests matching this view.
                      </td>
                    </tr>
                  ) : (
                    filteredLeaves.map((lv) => (
                      <tr key={lv.id}>
                        <td style={{ fontFamily: "monospace", fontWeight: 800, color: MAROON }}>{lv.id}</td>
                        <td>
                          <strong style={{ color: INK, display: "block" }}>{lv.employeeName}</strong>
                          {lv.reason && <span style={{ fontSize: "0.74rem", color: MUTED }}>{lv.reason}</span>}
                        </td>
                        <td>{lv.type}</td>
                        <td>{lv.days} Days ({lv.from} to {lv.to})</td>
                        <td>
                          <span className={`gbs-bp-badge ${lv.status === "APPROVED" ? "approved" : lv.status === "REJECTED" ? "rejected" : "pending"}`}>
                            {lv.status}
                          </span>
                        </td>
                        <td>
                          {lv.status === "PENDING" ? (
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleUpdateLeaveStatus(lv.id, "APPROVED")}
                                style={{ background: "#059669", border: "none", color: "#FFFFFF", padding: "5px 11px", borderRadius: "7px", cursor: "pointer", fontWeight: 800, fontSize: "0.75rem" }}
                              >
                                ✓ Approve
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleUpdateLeaveStatus(lv.id, "REJECTED")}
                                style={{ background: "#B91C1C", border: "none", color: "#FFFFFF", padding: "5px 11px", borderRadius: "7px", cursor: "pointer", fontWeight: 800, fontSize: "0.75rem" }}
                              >
                                ✕ Decline
                              </button>
                            </div>
                          ) : (
                            <span style={{ fontSize: "0.78rem", color: MUTED, fontWeight: 700 }}>Processed</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: PAYROLL STRUCTURE, PROGRESSION CALCULATOR & SALARY GRADES */}
        {activeTab === "payroll_structure" && (
          <div className="role-workspace-card">
            <div style={{ marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 900, color: MAROON }}>
                💰 INSTITUTIONAL SALARY TIERS &amp; PAYROLL GROUPING ({activeCurrency.code} {currencySymbol})
              </h3>
              <p style={{ margin: "3px 0 0", color: MUTED, fontSize: "0.83rem" }}>
                Automatically synced with {schoolName}&apos;s official currency and the Accountant Payroll disbursement desk.
              </p>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px", marginBottom: "22px" }}>
              {[
                {
                  tier: "Tier 1: Executive & Directorate",
                  base: `${currencySymbol}4,500+`,
                  count: `${employees.filter((e) => Number(e.salary) >= 4500).length} Staff`,
                  allowance: "15% Executive & Medical Band"
                },
                {
                  tier: "Tier 2: Senior Faculty Educators",
                  base: `${currencySymbol}3,500 – ${currencySymbol}4,499`,
                  count: `${employees.filter((e) => Number(e.salary) >= 3500 && Number(e.salary) < 4500).length} Staff`,
                  allowance: "10% Academic & STEM Research"
                },
                {
                  tier: "Tier 3: Educators & Officers",
                  base: `${currencySymbol}2,500 – ${currencySymbol}3,499`,
                  count: `${employees.filter((e) => Number(e.salary) >= 2500 && Number(e.salary) < 3500).length} Staff`,
                  allowance: "8% Responsibility Allowance"
                },
                {
                  tier: "Tier 4: Support & Pending Payroll",
                  base: `Under ${currencySymbol}2,500`,
                  count: `${employees.filter((e) => Number(e.salary) < 2500).length} Staff`,
                  allowance: "5% Transport & Duty Stipend"
                }
              ].map((tier, idx) => (
                <div
                  key={idx}
                  style={{
                    background: "#FFFFFF",
                    border: "1.5px solid #E2E8F0",
                    borderTop: `4px solid ${idx % 2 === 0 ? MAROON : GOLD}`,
                    borderRadius: "12px",
                    padding: "16px"
                  }}
                >
                  <h4 style={{ margin: "0 0 6px", color: MAROON, fontSize: "0.94rem", fontWeight: 900 }}>{tier.tier}</h4>
                  <div style={{ fontSize: "1.18rem", fontWeight: 900, color: "#047857", margin: "4px 0" }}>{tier.base}</div>
                  <div style={{ fontSize: "0.82rem", color: INK }}>
                    Staff in Tier: <strong>{tier.count}</strong>
                  </div>
                  <div style={{ fontSize: "0.76rem", color: MUTED, marginTop: "4px" }}>Benefits: {tier.allowance}</div>
                </div>
              ))}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: "16px" }}>
              {/* Live Salary Grouping Progression Calculator */}
              <form onSubmit={handleRunSalaryCalc} style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: "12px", padding: "14px", display: "grid", gap: "10px" }}>
                <h4 style={{ margin: 0, color: MAROON, fontWeight: 900, fontSize: "0.95rem" }}>
                  📐 Long-Service Salary Grouping Evaluator ({currencySymbol})
                </h4>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 800, color: MUTED }}>Base Step ({currencySymbol})</label>
                    <input type="number" min="0" required value={salaryCalcForm.baseStepAmount} onChange={(e) => setSalaryCalcForm({ ...salaryCalcForm, baseStepAmount: e.target.value })} style={{ width: "100%", padding: "7px", borderRadius: "7px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 800, color: MUTED }}>Qualification Ratio</label>
                    <select value={salaryCalcForm.qualificationRatio} onChange={(e) => setSalaryCalcForm({ ...salaryCalcForm, qualificationRatio: e.target.value })} style={{ width: "100%", padding: "7px", borderRadius: "7px", border: "1px solid #CBD5E1" }}>
                      <option value="0.90">Diploma (0.90x)</option>
                      <option value="1.00">Bachelor&apos;s (1.00x)</option>
                      <option value="1.15">Master&apos;s (1.15x)</option>
                      <option value="1.30">Doctorate (1.30x)</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 800, color: MUTED }}>Years of Service</label>
                    <input type="number" min="0" step="0.5" value={salaryCalcForm.yearsOfService} onChange={(e) => setSalaryCalcForm({ ...salaryCalcForm, yearsOfService: e.target.value })} style={{ width: "100%", padding: "7px", borderRadius: "7px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 800, color: MUTED }}>Allowances ({currencySymbol})</label>
                    <input type="number" min="0" value={salaryCalcForm.branchAllowance} onChange={(e) => setSalaryCalcForm({ ...salaryCalcForm, branchAllowance: e.target.value })} style={{ width: "100%", padding: "7px", borderRadius: "7px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
                  </div>
                </div>
                <button type="submit" disabled={submitting} style={{ background: MAROON, color: "#FFFFFF", border: `1px solid ${GOLD}`, borderRadius: "8px", padding: "8px 12px", fontWeight: 800, cursor: "pointer", fontSize: "0.82rem" }}>
                  ⚡ Calculate Progression Package
                </button>
                {salaryCalcResult && (
                  <div style={{ background: "#ECFDF5", border: "1px solid #059669", borderRadius: "8px", padding: "10px", fontSize: "0.82rem", color: "#065F46" }}>
                    <div><strong>{salaryCalcResult.serviceBand?.bandName}</strong> • Adjusted Base: {currencySymbol}{Number(salaryCalcResult.adjustedBase || 0).toLocaleString()}</div>
                    <div style={{ fontSize: "0.96rem", fontWeight: 900, marginTop: "3px" }}>
                      Computed Gross Salary: {currencySymbol}{Number(salaryCalcResult.grossSalary || 0).toLocaleString()}
                    </div>
                  </div>
                )}
              </form>

              {/* Official Salary Grades Registry Synced to Finance */}
              <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: "12px", padding: "14px" }}>
                <h4 style={{ margin: "0 0 8px", color: MAROON, fontWeight: 900, fontSize: "0.95rem" }}>
                  🏷️ Official Salary Grades ({salaryGrades.length})
                </h4>
                <form onSubmit={handleCreateSalaryGrade} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "10px" }}>
                  <input type="text" required placeholder="Grade Code (e.g. G-05)" value={newGradeForm.gradeCode} onChange={(e) => setNewGradeForm({ ...newGradeForm, gradeCode: e.target.value })} style={{ padding: "7px", borderRadius: "7px", border: "1px solid #CBD5E1" }} />
                  <input type="text" required placeholder="Grade Name" value={newGradeForm.name} onChange={(e) => setNewGradeForm({ ...newGradeForm, name: e.target.value })} style={{ padding: "7px", borderRadius: "7px", border: "1px solid #CBD5E1" }} />
                  <input type="number" min="0" required placeholder={`Min (${currencySymbol})`} value={newGradeForm.minSalary} onChange={(e) => setNewGradeForm({ ...newGradeForm, minSalary: e.target.value })} style={{ padding: "7px", borderRadius: "7px", border: "1px solid #CBD5E1" }} />
                  <input type="number" min="0" required placeholder={`Max (${currencySymbol})`} value={newGradeForm.maxSalary} onChange={(e) => setNewGradeForm({ ...newGradeForm, maxSalary: e.target.value })} style={{ padding: "7px", borderRadius: "7px", border: "1px solid #CBD5E1" }} />
                  <button type="submit" disabled={submitting} style={{ gridColumn: "1 / -1", background: "#0F172A", color: "#FFFFFF", border: `1px solid ${GOLD}`, borderRadius: "8px", padding: "8px", fontWeight: 800, cursor: "pointer", fontSize: "0.8rem" }}>
                    💾 Save Salary Grade &amp; Sync to Accountant
                  </button>
                </form>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "170px", overflowY: "auto" }}>
                  {salaryGrades.length === 0 ? (
                    <span style={{ fontSize: "0.8rem", color: MUTED }}>No institutional salary grades saved yet.</span>
                  ) : (
                    salaryGrades.map((g) => (
                      <div key={g.id || g.gradeCode} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: "8px", padding: "7px 10px", display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                        <span><strong>{g.gradeCode}</strong> — {g.name}</span>
                        <span style={{ color: "#047857", fontWeight: 800 }}>{currencySymbol}{Number(g.minSalary || 0).toLocaleString()} – {currencySymbol}{Number(g.maxSalary || 0).toLocaleString()}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === "calls" && (
          <div className="role-workspace-card">
            <LiveCallLauncherAndReceiver
              variant="FULL_STUDIO"
              userRole="HR"
              currentUser={currentUser}
              onFeedback={handleChildFeedback("LIVE VIDEO & VOICE CALLS")}
            />
          </div>
        )}

        {activeTab === "clinic" && (
          <SchoolClinicHubPanel
            mode="HR"
            currentUser={currentUser}
            searchQuery={staffSearch}
            onUnauthorized={handleAuthError}
            onFeedback={handleChildFeedback("SCHOOL CLINIC")}
          />
        )}
      </GBSDashboardBlueprintShell>

      {/* CLEAN MAROON / GOLD / WHITE MODAL: ONBOARD NEW STAFF */}
      {showAddStaffModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Onboard New Staff Member"
          onClick={() => setShowAddStaffModal(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(22, 25, 37, 0.72)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 99999,
            padding: "14px"
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#FFFFFF",
              border: `2px solid ${GOLD}`,
              borderRadius: "16px",
              overflow: "hidden",
              maxWidth: "520px",
              width: "100%",
              boxShadow: "0 24px 60px rgba(45, 3, 3, 0.35)",
              color: INK
            }}
          >
            <div style={{ background: `linear-gradient(135deg, ${MAROON}, ${MAROON_DARK})`, color: "#FFFFFF", padding: "14px 18px", borderBottom: `3px solid ${GOLD}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 900, color: "#FFFFFF" }}>
                ➕ ONBOARD &amp; REGISTER NEW STAFF MEMBER
              </h3>
              <button
                type="button"
                aria-label="Close staff onboarding modal"
                onClick={() => setShowAddStaffModal(false)}
                style={{ background: "rgba(255,255,255,0.15)", border: "none", color: "#FFFFFF", borderRadius: "8px", width: "30px", height: "30px", fontWeight: 900, cursor: "pointer" }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateStaff} style={{ padding: "18px", display: "grid", gap: "12px" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON, marginBottom: "4px" }}>Full Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Dr. Ernest K. Asante"
                  value={newStaff.name}
                  onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })}
                  style={{ width: "100%", padding: "10px", background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "8px", color: INK, boxSizing: "border-box" }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "10px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON, marginBottom: "4px" }}>System Role *</label>
                  <select
                    value={newStaff.role}
                    onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}
                    style={{ width: "100%", padding: "10px", background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "8px", color: INK, boxSizing: "border-box" }}
                  >
                    <option value="TEACHER">Teacher / Lecturer</option>
                    <option value="STAFF">General Staff</option>
                    <option value="SECRETARY">School Secretary</option>
                    <option value="ACCOUNTANT">Accountant / Bursar</option>
                    <option value="HR">HR Officer</option>
                    <option value="CLINIC_DOCTOR">School Clinic Doctor</option>
                    <option value="CLINIC_NURSE">School Clinic Nurse</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON, marginBottom: "4px" }}>Job Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Senior Physics Teacher"
                    value={newStaff.jobTitle}
                    onChange={(e) => setNewStaff({ ...newStaff, jobTitle: e.target.value })}
                    style={{ width: "100%", padding: "10px", background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "8px", color: INK, boxSizing: "border-box" }}
                  />
                </div>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON, marginBottom: "4px" }}>Department *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Science Faculty"
                  value={newStaff.department}
                  onChange={(e) => setNewStaff({ ...newStaff, department: e.target.value })}
                  style={{ width: "100%", padding: "10px", background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "8px", color: INK, boxSizing: "border-box" }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "10px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON, marginBottom: "4px" }}>Email *</label>
                  <input
                    type="email"
                    required
                    placeholder="e.asante@school.edu"
                    value={newStaff.email}
                    onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                    style={{ width: "100%", padding: "10px", background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "8px", color: INK, boxSizing: "border-box" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON, marginBottom: "4px" }}>Phone *</label>
                  <input
                    type="text"
                    required
                    placeholder="+233 24 000 0000"
                    value={newStaff.phone}
                    onChange={(e) => setNewStaff({ ...newStaff, phone: e.target.value })}
                    style={{ width: "100%", padding: "10px", background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "8px", color: INK, boxSizing: "border-box" }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON, marginBottom: "4px" }}>
                  Monthly Salary ({activeCurrency.code} {currencySymbol}) *
                </label>
                <input
                  type="number"
                  required
                  placeholder="3200"
                  value={newStaff.salary}
                  onChange={(e) => setNewStaff({ ...newStaff, salary: e.target.value })}
                  style={{ width: "100%", padding: "10px", background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "8px", color: INK, fontWeight: 800, boxSizing: "border-box" }}
                />
              </div>

              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "6px" }}>
                <button
                  type="button"
                  onClick={() => setShowAddStaffModal(false)}
                  style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", color: INK, padding: "9px 16px", borderRadius: "8px", cursor: "pointer", fontWeight: 800 }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{ background: MAROON, border: `1.5px solid ${GOLD}`, color: "#FFFFFF", padding: "9px 18px", borderRadius: "8px", cursor: submitting ? "wait" : "pointer", fontWeight: 900 }}
                >
                  {submitting ? "⏳ Registering..." : "✅ Confirm & Activate"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT STAFF COMPENSATION & STATUS MODAL */}
      {editingStaff && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Staff Profile"
          onClick={() => setEditingStaff(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(22, 25, 37, 0.72)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 99999, padding: "14px" }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#FFFFFF", border: `2px solid ${GOLD}`, borderRadius: "16px", overflow: "hidden", maxWidth: "500px", width: "100%", color: INK }}>
            <div style={{ background: `linear-gradient(135deg, ${MAROON}, ${MAROON_DARK})`, color: "#FFFFFF", padding: "14px 18px", borderBottom: `3px solid ${GOLD}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 900, color: "#FFFFFF" }}>
                ✏️ UPDATE STAFF: {editingStaff.name}
              </h3>
              <button type="button" aria-label="Close edit staff modal" onClick={() => setEditingStaff(null)} style={{ background: "rgba(255,255,255,0.15)", border: "none", color: "#FFFFFF", borderRadius: "8px", width: "30px", height: "30px", fontWeight: 900, cursor: "pointer" }}>
                ✕
              </button>
            </div>
            <form onSubmit={handleUpdateStaff} style={{ padding: "18px", display: "grid", gap: "10px" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON }}>Job Title</label>
                <input type="text" value={editingStaff.jobTitle || ""} onChange={(e) => setEditingStaff({ ...editingStaff, jobTitle: e.target.value })} style={{ width: "100%", padding: "9px", borderRadius: "8px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON }}>Department</label>
                <input type="text" value={editingStaff.department || ""} onChange={(e) => setEditingStaff({ ...editingStaff, department: e.target.value })} style={{ width: "100%", padding: "9px", borderRadius: "8px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON }}>Monthly Base Salary ({currencySymbol})</label>
                  <input type="number" min="0" step="0.01" required value={editingStaff.salary ?? 0} onChange={(e) => setEditingStaff({ ...editingStaff, salary: e.target.value })} style={{ width: "100%", padding: "9px", borderRadius: "8px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON }}>Employment Status</label>
                  <select value={editingStaff.status} onChange={(e) => setEditingStaff({ ...editingStaff, status: e.target.value })} style={{ width: "100%", padding: "9px", borderRadius: "8px", border: "1px solid #CBD5E1" }}>
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                </div>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON }}>Phone Number</label>
                <input type="text" value={editingStaff.phone || ""} onChange={(e) => setEditingStaff({ ...editingStaff, phone: e.target.value })} style={{ width: "100%", padding: "9px", borderRadius: "8px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
              </div>
              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "6px" }}>
                <button type="button" onClick={() => setEditingStaff(null)} style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", color: INK, padding: "8px 14px", borderRadius: "8px", fontWeight: 800, cursor: "pointer" }}>Cancel</button>
                <button type="submit" disabled={submitting} style={{ background: MAROON, border: `1.5px solid ${GOLD}`, color: "#FFFFFF", padding: "8px 16px", borderRadius: "8px", fontWeight: 900, cursor: "pointer" }}>
                  💾 Save Staff Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <UniversalRoleGuideModal
        role="HR"
        isOpen={showHRGuideModal}
        onClose={() => setShowHRGuideModal(false)}
      />

      <UniversalDigitalIDCardModal
        isOpen={showMyIdCardModal}
        onClose={() => setShowMyIdCardModal(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
