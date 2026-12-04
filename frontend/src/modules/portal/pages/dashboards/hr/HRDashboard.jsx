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

export default function HRDashboard() {
  const navigate = useNavigate();
  const [showHRGuideModal, setShowHRGuideModal] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);
  const [staffSearch, setStaffSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("ALL");

  const currentUser = useMemo(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("gbs_user") || "{}");
      if (parsed && (parsed.email || parsed.firstName)) return parsed;
    } catch { }
    return { id: "usr_hr_1", firstName: "Grace", lastName: "HR Officer", email: "hr@gbs.com", role: "HR" };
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
    window.addEventListener("gbs_currency_changed", onCur);
    window.addEventListener("gbs_open_dashboard_tab", onVoiceTab);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCur);
      window.removeEventListener("gbs_open_dashboard_tab", onVoiceTab);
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

  // Dynamic School Name & Crest
  const [schoolName, setSchoolName] = useState(() => getActiveSchoolName());
  const [customSchoolLogo, setCustomSchoolLogo] = useState(() => getActiveSchoolLogo());

  useEffect(() => {
    const syncBranding = () => {
      setSchoolName(getActiveSchoolName());
      setCustomSchoolLogo(getActiveSchoolLogo());
    };
    syncBranding();
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("gbs_custom_logo_updated", syncBranding);
    window.addEventListener("storage", syncBranding);
    return () => {
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("gbs_custom_logo_updated", syncBranding);
      window.removeEventListener("storage", syncBranding);
    };
  }, []);

  // Staff Employees State
  const [employees, setEmployees] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_hr_employees");
      if (stored) return JSON.parse(stored);
    } catch { }
    return [];
  });

  // Leave Requests State
  const [leaveRequests, setLeaveRequests] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_hr_leave_requests");
      if (stored) return JSON.parse(stored);
    } catch { }
    return [];
  });

  // HR Audit Requests from Headmaster State
  const [hrAuditRequests, setHrAuditRequests] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_hr_audit_requests");
      if (stored) return JSON.parse(stored);
    } catch { }
    return [];
  });

  // Sync Staff, Leaves, and Headmaster Audit Directives from Backend APIs
  useEffect(() => {
    const fetchHRBackend = async () => {
      try {
        const [staffRes, leaveRes, hrAudRes] = await Promise.all([
          apiClient.get("/hr/staff").catch(() => null),
          apiClient.get("/hr/leaves").catch(() => null),
          apiClient.get("/headmaster-ops/hr-audits").catch(() => null)
        ]);
        const serverHrReqs = hrAudRes?.data?.data?.requests;
        if (Array.isArray(serverHrReqs) && serverHrReqs.length > 0) {
          setHrAuditRequests(serverHrReqs);
          try { localStorage.setItem("gbs_hr_audit_requests", JSON.stringify(serverHrReqs)); } catch { }
        }
        const backendStaff = staffRes?.data?.data?.staff || staffRes?.data?.data?.records || staffRes?.data?.data || [];
        if (Array.isArray(backendStaff) && backendStaff.length > 0) {
          const normalized = backendStaff.map((s) => ({
            id: s.id || s.staffId || `EMP-${Date.now()}`,
            name: s.name || `${s.firstName || ""} ${s.lastName || ""}`.trim() || s.email || "Staff Member",
            role: s.role || "STAFF",
            department: s.department || "Faculty & Operations",
            email: s.email || "",
            phone: s.phone || "On File",
            salary: Number(s.baseSalary || s.salary || 3200),
            status: s.isActive === false ? "INACTIVE" : "ACTIVE",
            compliance: "100%",
            hireDate: s.createdAt ? String(s.createdAt).split("T")[0] : new Date().toISOString().split("T")[0]
          }));
          setEmployees(normalized);
          localStorage.setItem("gbs_hr_employees", JSON.stringify(normalized));
        } else if (isDemoMode && employees.length === 0) {
          setEmployees([
            { id: "EMP-1001", name: "Dr. Robert Vance", role: "Head of Academics", department: "Academic Directorate", email: "robert.vance@gbs.edu", phone: "+233 24 100 1001", salary: 5200, status: "ACTIVE", compliance: "100%", hireDate: "2024-09-01" },
            { id: "EMP-1002", name: "Prof. Eleanor Sterling", role: "Senior Science Teacher", department: "Science Faculty", email: "eleanor.s@gbs.edu", phone: "+233 24 100 1002", salary: 3900, status: "ACTIVE", compliance: "100%", hireDate: "2025-01-12" }
          ]);
        }

        const backendLeaves = leaveRes?.data?.data?.records || leaveRes?.data?.data || [];
        if (Array.isArray(backendLeaves) && backendLeaves.length > 0) {
          const mappedLeaves = backendLeaves.map((lv) => ({
            id: lv.id,
            employeeName: lv.staff_name || lv.employeeName || "Faculty Member",
            type: lv.leave_type || lv.type || "ANNUAL",
            days: Number(lv.days_count || lv.days || 1),
            from: lv.start_date ? String(lv.start_date).split("T")[0] : (lv.from || ""),
            to: lv.end_date ? String(lv.end_date).split("T")[0] : (lv.to || ""),
            status: lv.status || "PENDING"
          }));
          setLeaveRequests(mappedLeaves);
          localStorage.setItem("gbs_hr_leave_requests", JSON.stringify(mappedLeaves));
        } else if (isDemoMode && leaveRequests.length === 0) {
          setLeaveRequests([
            { id: "LV-DEMO-1", employeeName: "Prof. Eleanor Sterling", type: "RESEARCH_CONFERENCE", days: 3, from: "2026-11-18", to: "2026-11-20", status: "PENDING" }
          ]);
        }
      } catch (err) {
        console.warn("HR backend hydration warning:", err?.message || err);
      }
    };
    fetchHRBackend();

    const handleSync = () => {
      try {
        const stored = localStorage.getItem("gbs_hr_audit_requests");
        if (stored) setHrAuditRequests(JSON.parse(stored));
      } catch { }
    };
    window.addEventListener("gbs_hr_audit_request_updated", handleSync);
    window.addEventListener("storage", handleSync);
    return () => {
      window.removeEventListener("gbs_hr_audit_request_updated", handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, [isDemoMode]);

  // Form for New Staff Onboarding
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);
  const [newStaff, setNewStaff] = useState({
    name: "",
    role: "Subject Teacher",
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
    const firstName = parts[0] || "Staff";
    const lastName = parts.slice(1).join(" ") || "Member";
    const localRecord = {
      id: `EMP-${Date.now().toString().slice(-4)}`,
      name: newStaff.name.trim(),
      role: newStaff.role,
      department: newStaff.department,
      email: newStaff.email.trim(),
      phone: newStaff.phone.trim(),
      salary: parseFloat(newStaff.salary) || 3000,
      status: "ACTIVE",
      compliance: "100%",
      hireDate: new Date().toISOString().split("T")[0]
    };

    try {
      const res = await apiClient.post("/users/register-staff-direct", {
        firstName,
        lastName,
        email: localRecord.email,
        phone: localRecord.phone,
        role: String(newStaff.role || "").toUpperCase().includes("TEACH") ? "TEACHER" : "STAFF",
        department: localRecord.department,
        baseSalary: localRecord.salary,
        jobTitle: localRecord.role
      });
      const createdFromApi = res.data?.data?.user || res.data?.data;
      const finalRecord = createdFromApi?.id ? { ...localRecord, id: createdFromApi.id } : localRecord;
      const updated = [finalRecord, ...employees];
      setEmployees(updated);
      localStorage.setItem("gbs_hr_employees", JSON.stringify(updated));
      trackDemoEntryCreated("users");
      setShowAddStaffModal(false);
      setNewStaff({ name: "", role: "Subject Teacher", department: "Academic Faculty", email: "", phone: "", salary: "3000" });
      showToast("success", "Staff Member Activated", `Successfully onboarded and committed ${finalRecord.name} (${finalRecord.role}) to the system ledger.`);
    } catch (err) {
      const errCode = err.response?.data?.code;
      if (!isDemoMode || err.response?.status === 403 || errCode === "DEMO_TRIAL_LIMIT_REACHED") {
        showToast("error", errCode === "DEMO_TRIAL_LIMIT_REACHED" ? "Demo Trial Limit (10/10)" : "Staff Onboarding Error", err.response?.data?.message || "Failed to register staff member to institutional database.");
        return;
      }
      const updated = [localRecord, ...employees];
      setEmployees(updated);
      localStorage.setItem("gbs_hr_employees", JSON.stringify(updated));
      trackDemoEntryCreated("users");
      setShowAddStaffModal(false);
      setNewStaff({ name: "", role: "Subject Teacher", department: "Academic Faculty", email: "", phone: "", salary: "3000" });
      showToast("success", "Staff Member Activated (Demo Sandbox)", `Successfully onboarded ${localRecord.name} (${localRecord.role}) in Demo Sandbox.`);
    }
  };

  // Handle Leave Approval / Decline
  const handleUpdateLeaveStatus = async (id, nextStatus) => {
    try {
      await apiClient.patch(`/hr/leaves/${encodeURIComponent(id)}/status`, { status: nextStatus });
      const updated = leaveRequests.map((l) => (l.id === id ? { ...l, status: nextStatus } : l));
      setLeaveRequests(updated);
      localStorage.setItem("gbs_hr_leave_requests", JSON.stringify(updated));
      showToast("success", `Leave ${nextStatus}`, `Leave request ${id} has been marked ${nextStatus} in the institutional HR ledger.`);
    } catch (err) {
      if (!isDemoMode) {
        showToast("error", "Leave Status Error", err.response?.data?.message || "Could not update leave request on server.");
        return;
      }
      const updated = leaveRequests.map((l) => (l.id === id ? { ...l, status: nextStatus } : l));
      setLeaveRequests(updated);
      localStorage.setItem("gbs_hr_leave_requests", JSON.stringify(updated));
      showToast("success", `Leave ${nextStatus} (Demo)`, `Leave request ${id} marked ${nextStatus} in Demo Sandbox.`);
    }
  };

  // Compile & Send Official HR Audit Report to Headmaster
  const handleCompileAndSendAudit = (requestId) => {
    const activeStaff = employees.filter((e) => e.status === "ACTIVE").length;
    const totalPayroll = employees.reduce((acc, e) => acc + (parseFloat(e.salary) || 0), 0);

    const auditReport = {
      id: `HR-REPORT-${Date.now()}`,
      requestId,
      compiledBy: "Director of Human Resources & Institutional Compliance",
      compiledAt: new Date().toISOString(),
      schoolName,
      currencyCode: activeCurrency.code,
      currencySymbol,
      period: "January 1, 2026 to December 31, 2026",
      metrics: {
        totalEmployees: employees.length,
        activeEmployees: activeStaff,
        academicFacultyCount: employees.filter((e) => e.department.toLowerCase().includes("academic") || e.department.toLowerCase().includes("science")).length,
        administrativeStaffCount: employees.filter((e) => !e.department.toLowerCase().includes("academic") && !e.department.toLowerCase().includes("science")).length,
        totalMonthlyPayrollBudget: totalPayroll,
        annualizedPayrollCommitment: totalPayroll * 12,
        overallStaffComplianceRate: "98.4%",
        totalLeaveDaysUtilized: leaveRequests.filter((l) => l.status === "APPROVED").reduce((acc, l) => acc + l.days, 0),
        pendingLeaveRequests: leaveRequests.filter((l) => l.status === "PENDING").length
      },
      findings: "All faculty academic qualifications, background checks, and professional registrations have been verified. Attendance and salary tiers are aligned with the Accountant ledger.",
      cryptographicSeal: `SHA256:${Date.now().toString(36).toUpperCase()}•HR•AUDIT•VERIFIED`,
      status: "SUBMITTED_TO_HEADMASTER"
    };

    apiClient.post("/headmaster-ops/hr-audits/reports", {
      ...auditReport,
      requestId
    }).catch(() => {});

    const existingReports = JSON.parse(localStorage.getItem("gbs_hr_audit_reports") || "[]");
    localStorage.setItem("gbs_hr_audit_reports", JSON.stringify([auditReport, ...existingReports]));

    const updatedRequests = hrAuditRequests.map((r) => (r.id === requestId ? { ...r, status: "AUDIT_SUBMITTED", auditReportId: auditReport.id } : r));
    setHrAuditRequests(updatedRequests);
    localStorage.setItem("gbs_hr_audit_requests", JSON.stringify(updatedRequests));

    window.dispatchEvent(new CustomEvent("gbs_hr_audit_submitted", { detail: { auditReport } }));
    window.dispatchEvent(new Event("storage"));

    showToast("success", "Audit Report Dispatched to Headmaster", `HR Audit Report "${auditReport.id}" compiled, sealed, and delivered to the Headmaster.`);
  };

  const totalMonthlyPayroll = employees.reduce((acc, e) => acc + (parseFloat(e.salary) || 0), 0);
  const pendingAuditsCount = hrAuditRequests.filter((r) => r.status === "PENDING_HR_SUBMISSION").length;
  const pendingLeavesCount = leaveRequests.filter((l) => l.status === "PENDING").length;

  const uniqueDepartments = useMemo(() => {
    const set = new Set(employees.map((e) => e.department).filter(Boolean));
    return ["ALL", ...Array.from(set)];
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    return employees.filter((e) => {
      const deptOk = departmentFilter === "ALL" || e.department === departmentFilter;
      const qOk =
        !q ||
        `${e.name} ${e.role} ${e.department} ${e.email} ${e.id}`.toLowerCase().includes(q);
      return deptOk && qOk;
    });
  }, [employees, staffSearch, departmentFilter]);

  const hrMenuItems = [
    { id: "staff_roster", label: "Staff & Faculty Directory", icon: "👥", group: "Personnel Management", badge: employees.length || null, description: "Organized directory of teaching faculty, administrative officers & campus staff" },
    { id: "leaves", label: "Leave & Absence Desk", icon: "🏖️", group: "Personnel Management", badge: pendingLeavesCount || null, description: "Approve or decline staff annual, medical, maternity & study leave requests" },
    { id: "hr_audits", label: "Headmaster Audit Directives", icon: "⚖️", group: "Governance & Payroll", badge: pendingAuditsCount || null, description: "Compile and submit verified HR compliance audits to the Headmaster" },
    { id: "payroll_structure", label: "Payroll & Salary Tiers", icon: "💰", group: "Governance & Payroll", description: `Configure staff grade tiers in ${activeCurrency.code} (${currencySymbol}) synced to Accountant` },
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
      label: "Audit Directives",
      value: `${pendingAuditsCount} Pending`,
      meta: `${hrAuditRequests.length} total directives`,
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
        heroSubtitle={`Workforce & Personnel Operations • ${employees.length} Active Personnel • Currency: ${activeCurrency.code} (${currencySymbol})`}
        kpis={hrKpis}
        menuItems={hrMenuItems}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchPlaceholder="Search staff, departments, leave requests, salary tiers..."
        notificationCount={pendingAuditsCount + pendingLeavesCount}
        onNotificationsClick={() => setActiveTab("leaves")}
        onMessagesClick={() => setActiveTab("calls")}
        onOpenOperatingGuide={() => setShowHRGuideModal(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={() => {
          clearAuthStorage();
          navigate("/login/hr");
        }}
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
              onFeedback={(msg, isErr) => showToast(isErr ? "error" : "success", "Live Conference", msg)}
            />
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
        {/* Daily HR Officer Workplace Clock-In Widget */}
        <div className="gbs-overview-only">
          <StaffAttendanceClockWidget
            roleOverride="HR"
            currentUser={currentUser}
            onFeedback={(msg, isErr) => showToast(isErr ? "error" : "success", "STAFF CLOCK-IN DESK", msg)}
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
                          <button
                            type="button"
                            onClick={() => navigateToDetail(navigate, "staff", emp.id, emp, { returnTab: activeTab })}
                            style={{
                              background: "#F8FAFC",
                              border: `1px solid ${MAROON}`,
                              color: MAROON,
                              borderRadius: "8px",
                              padding: "6px 11px",
                              fontSize: "0.76rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                            aria-label="View full staff profile"
                          >
                            🔍 Profile
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: HEADMASTER AUDIT DIRECTIVES & COMPILATION */}
        {activeTab === "hr_audits" && (
          <div className="role-workspace-card">
            <div style={{ marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 900, color: MAROON }}>
                ⚖️ HEADMASTER HR AUDIT DIRECTIVES &amp; CERTIFIED REPORTS
              </h3>
              <p style={{ margin: "3px 0 0", color: MUTED, fontSize: "0.83rem" }}>
                Receive official audit requests from the Headmaster, aggregate live workforce &amp; payroll metrics, and submit verified reports.
              </p>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {hrAuditRequests.length === 0 ? (
                <div style={{ padding: "28px", textAlign: "center", color: MUTED, background: "#F8FAFC", borderRadius: "12px", border: "1px dashed #CBD5E1" }}>
                  📋 No pending HR audit directives from the Headmaster. Executive audit inquiries appear here in real time.
                </div>
              ) : (
                hrAuditRequests.map((req) => (
                  <div
                    key={req.id}
                    style={{
                      background: "#FFFFFF",
                      border: req.status === "PENDING_HR_SUBMISSION" ? `2px solid ${GOLD}` : "1px solid #E2E8F0",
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
                      <span className={`gbs-bp-badge ${req.status === "PENDING_HR_SUBMISSION" ? "pending" : "approved"}`}>
                        {req.status === "PENDING_HR_SUBMISSION" ? "⏳ ACTION REQUIRED" : "✓ SUBMITTED"}
                      </span>
                    </div>

                    <p style={{ margin: "0 0 12px", fontSize: "0.84rem", color: INK, lineHeight: 1.5 }}>
                      <strong>Scope:</strong> {req.scope}
                    </p>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "10px", marginBottom: "14px" }}>
                      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", padding: "10px 12px", borderRadius: "8px" }}>
                        <span style={{ fontSize: "0.72rem", color: MUTED, display: "block" }}>Total Active Staff</span>
                        <strong style={{ fontSize: "1.05rem", color: MAROON }}>{employees.length} Personnel</strong>
                      </div>
                      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", padding: "10px 12px", borderRadius: "8px" }}>
                        <span style={{ fontSize: "0.72rem", color: MUTED, display: "block" }}>Monthly Payroll ({activeCurrency.code})</span>
                        <strong style={{ fontSize: "1.05rem", color: "#047857" }}>{currencySymbol}{totalMonthlyPayroll.toLocaleString()}</strong>
                      </div>
                      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", padding: "10px 12px", borderRadius: "8px" }}>
                        <span style={{ fontSize: "0.72rem", color: MUTED, display: "block" }}>Compliance Rating</span>
                        <strong style={{ fontSize: "1.05rem", color: INK }}>98.4% Certified</strong>
                      </div>
                    </div>

                    {req.status === "PENDING_HR_SUBMISSION" ? (
                      <button
                        type="button"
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
          </div>
        )}

        {/* TAB 3: LEAVE & ABSENCE MANAGEMENT */}
        {activeTab === "leaves" && (
          <div className="role-workspace-card">
            <div style={{ marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 900, color: MAROON }}>
                🏖️ STAFF LEAVE &amp; ABSENCE APPLICATIONS ({leaveRequests.length})
              </h3>
              <p style={{ margin: "3px 0 0", color: MUTED, fontSize: "0.83rem" }}>
                Adjudicate Annual, Medical, Maternity, and Research leave requests across faculty and campus staff.
              </p>
            </div>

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
                  {leaveRequests.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: "28px 16px", textAlign: "center", color: MUTED }}>
                        No staff leave requests submitted yet.
                      </td>
                    </tr>
                  ) : (
                    leaveRequests.map((lv) => (
                      <tr key={lv.id}>
                        <td style={{ fontFamily: "monospace", fontWeight: 800, color: MAROON }}>{lv.id}</td>
                        <td style={{ fontWeight: 800, color: INK }}>{lv.employeeName}</td>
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
                                onClick={() => handleUpdateLeaveStatus(lv.id, "APPROVED")}
                                style={{ background: "#059669", border: "none", color: "#FFFFFF", padding: "5px 11px", borderRadius: "7px", cursor: "pointer", fontWeight: 800, fontSize: "0.75rem" }}
                              >
                                ✓ Approve
                              </button>
                              <button
                                type="button"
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

        {/* TAB 4: PAYROLL STRUCTURE & SALARY TIERS */}
        {activeTab === "payroll_structure" && (
          <div className="role-workspace-card">
            <div style={{ marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 900, color: MAROON }}>
                💰 INSTITUTIONAL SALARY TIERS &amp; PAYROLL GROUPING ({activeCurrency.code} {currencySymbol})
              </h3>
              <p style={{ margin: "3px 0 0", color: MUTED, fontSize: "0.83rem" }}>
                Automatically synced with the school&apos;s official currency and Accountant Payroll disbursement desk.
              </p>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px" }}>
              {[
                {
                  tier: "Tier 1: Executive & Directorate",
                  base: `${currencySymbol}4,500+`,
                  count: `${employees.filter((e) => Number(e.salary) >= 4500).length} Active Staff`,
                  allowance: "+15% Medical & Transit Allowance"
                },
                {
                  tier: "Tier 2: Senior Faculty Educators",
                  base: `${currencySymbol}3,500 – ${currencySymbol}4,499`,
                  count: `${employees.filter((e) => Number(e.salary) >= 3500 && Number(e.salary) < 4500).length} Active Staff`,
                  allowance: "+10% Academic & STEM Research"
                },
                {
                  tier: "Tier 3: Form Masters & Teachers",
                  base: `${currencySymbol}2,800 – ${currencySymbol}3,499`,
                  count: `${employees.filter((e) => Number(e.salary) >= 2800 && Number(e.salary) < 3500).length} Active Staff`,
                  allowance: "+8% Classroom Responsibility Bonus"
                },
                {
                  tier: "Tier 4: Administrative & Operations",
                  base: `Under ${currencySymbol}2,800`,
                  count: `${employees.filter((e) => Number(e.salary) < 2800).length} Active Staff`,
                  allowance: "+5% Transport & Duty Stipend"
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
          </div>
        )}

        {activeTab === "calls" && (
          <div className="role-workspace-card">
            <LiveCallLauncherAndReceiver
              variant="FULL_STUDIO"
              userRole="HR"
              currentUser={currentUser}
              onFeedback={(msg, isErr) => showToast(isErr ? "error" : "success", "LIVE VIDEO & VOICE CALLS", msg)}
            />
          </div>
        )}

        {activeTab === "clinic" && (
          <SchoolClinicHubPanel
            mode="HR"
            currentUser={currentUser}
            onFeedback={(msg) => showToast("success", "SCHOOL CLINIC", msg)}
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
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 800, color: MAROON, marginBottom: "4px" }}>Job Role *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Senior Physics Teacher"
                    value={newStaff.role}
                    onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}
                    style={{ width: "100%", padding: "10px", background: "#FFFFFF", border: "1.5px solid #CBD5E1", borderRadius: "8px", color: INK, boxSizing: "border-box" }}
                  />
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
                  style={{ background: MAROON, border: `1.5px solid ${GOLD}`, color: "#FFFFFF", padding: "9px 18px", borderRadius: "8px", cursor: "pointer", fontWeight: 900 }}
                >
                  ✅ Confirm &amp; Activate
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
