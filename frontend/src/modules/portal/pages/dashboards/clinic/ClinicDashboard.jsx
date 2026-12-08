import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../../../api/client/apiClient";
import GBSDashboardBlueprintShell from "../../../../../components/common/GBSDashboardBlueprintShell";
import UniversalRoleGuideModal from "../../../../../components/common/UniversalRoleGuideModal";
import UniversalDigitalIDCardModal from "../../../../../components/common/UniversalDigitalIDCardModal";
import StaffAttendanceClockWidget from "../../../../../components/common/StaffAttendanceClockWidget";
import SchoolClinicHubPanel from "../../../../../components/common/SchoolClinicHubPanel";
import SchoolStationeryHubPanel from "../../../../../components/common/SchoolStationeryHubPanel";
import LiveCallLauncherAndReceiver from "../../../../../components/common/LiveCallLauncherAndReceiver";
import DirectSMSInboxPanel from "../../../../../components/common/DirectSMSInboxPanel";
import VoiceNoteRecorder from "../../../../../components/common/VoiceNoteRecorder";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../../../utils/schoolBranding";
import { clearAuthStorage } from "../../../../../utils/tokenStorage";
import "../teacher/TeacherDashboard.css";

const CLINIC_TAB_TO_SECTION = {
  directory: "DIRECTORY_PROFILES",
  treat: "TREAT_ADMIT",
  registrations: "REGISTRATIONS",
  visits: "VISITS",
  referrals: "HOSPITAL_REFERRALS",
  pharmacy: "INVENTORY"
};

export default function ClinicDashboard() {
  const navigate = useNavigate();
  const [showClinicGuideModal, setShowClinicGuideModal] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);

  const currentUser = useMemo(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_user") || "null");
      if (saved && typeof saved === "object") return saved;
    } catch { }
    return {
      id: null,
      firstName: "Clinic",
      lastName: "Officer",
      email: "",
      role: "CLINIC_DOCTOR"
    };
  }, []);

  const normalizedRole = String(currentUser?.role || "CLINIC_DOCTOR").toUpperCase();
  const isNurse = normalizedRole === "CLINIC_NURSE" || normalizedRole === "NURSE";
  const clinicianRole = isNurse ? "CLINIC_NURSE" : "CLINIC_DOCTOR";
  const clinicianTitle = isNurse ? "School Clinic Nurse" : "School Clinic Doctor";

  const { activeTab, setActiveTab } = useDashboardTabSync("directory", "gbs_clinic_active_tab");
  const [schoolName, setSchoolName] = useState(() => getActiveSchoolName({ isDeveloperContext: false }));
  const [schoolLogo, setSchoolLogo] = useState(() => getActiveSchoolLogo({ isDeveloperContext: false }));
  const [clinicSearch, setClinicSearch] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [clinicKpis, setClinicKpis] = useState({
    totalRegisteredProfiles: 0,
    studentMedicalProfiles: 0,
    teacherAndStaffMedicalProfiles: 0,
    totalClinicVisits: 0,
    activeSickbayCount: 0,
    lowStockItemsCount: 0,
    totalReferrals: 0,
    activeReferrals: 0
  });

  useEffect(() => {
    const syncBranding = () => {
      setSchoolName(getActiveSchoolName({ isDeveloperContext: false }));
      setSchoolLogo(getActiveSchoolLogo({ isDeveloperContext: false }));
    };
    const tabHandler = (e) => {
      if (e?.detail?.tab) setActiveTab(e.detail.tab);
    };
    window.addEventListener("gbs_school_branding_updated", syncBranding);
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("gbs_open_dashboard_tab", tabHandler);
    return () => {
      window.removeEventListener("gbs_school_branding_updated", syncBranding);
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("gbs_open_dashboard_tab", tabHandler);
    };
  }, [setActiveTab]);

  const handleUnauthorizedClinic = useCallback(() => {
    try {
      clearAuthStorage();
      sessionStorage.clear();
    } catch { }
    navigate("/login/clinic");
  }, [navigate]);

  const loadClinicOverview = useCallback(async () => {
    setLoadError(null);
    const settled = await Promise.allSettled([
      apiClient.get("/clinic/profiles"),
      apiClient.get("/clinic/visits"),
      apiClient.get("/clinic/referrals")
    ]);

    for (const item of settled) {
      if (item.status === "rejected" && item.reason?.response?.status === 401) {
        handleUnauthorizedClinic();
        return;
      }
    }

    const firstRejected = settled.find((item) => item.status === "rejected");
    if (settled.every((item) => item.status === "rejected")) {
      const msg = firstRejected?.reason?.response?.data?.message || firstRejected?.reason?.message || "Failed to load School Clinic records.";
      setLoadError(msg);
      return;
    }

    const profRes = settled[0].status === "fulfilled" ? settled[0].value : null;
    const visRes = settled[1].status === "fulfilled" ? settled[1].value : null;
    const refRes = settled[2].status === "fulfilled" ? settled[2].value : null;

    const sum = visRes?.data?.data?.summary;
    const profs = profRes?.data?.data?.profiles || [];
    const vis = visRes?.data?.data?.visits || [];
    const refs = refRes?.data?.data?.referrals || [];
    const refSum = refRes?.data?.data?.summary;
    setClinicKpis({
      totalRegisteredProfiles: sum?.totalRegisteredProfiles ?? profs.length,
      studentMedicalProfiles: sum?.studentMedicalProfiles ?? profs.filter((p) => String(p.personRole || "").toUpperCase() === "STUDENT").length,
      teacherAndStaffMedicalProfiles: sum?.teacherAndStaffMedicalProfiles ?? profs.filter((p) => String(p.personRole || "").toUpperCase() !== "STUDENT").length,
      totalClinicVisits: sum?.totalClinicVisits ?? vis.length,
      activeSickbayCount: sum?.activeSickbayCount ?? vis.filter((v) => v.disposition === "ADMITTED_TO_SICKBAY" && !v.dischargedAt).length,
      lowStockItemsCount: sum?.lowStockItemsCount ?? 0,
      totalReferrals: refSum?.totalReferrals ?? refs.length,
      activeReferrals: refSum?.activeTransfers ?? refs.filter((r) => r.status !== "DISCHARGED_RETURNED_TO_CAMPUS").length
    });
  }, [handleUnauthorizedClinic]);

  useEffect(() => {
    loadClinicOverview();
  }, [loadClinicOverview]);

  const handleLogout = () => {
    try {
      clearAuthStorage();
      sessionStorage.clear();
    } catch { }
    navigate("/login/clinic");
  };

  const activeClinicSection = CLINIC_TAB_TO_SECTION[activeTab] || "DIRECTORY_PROFILES";

  const clinicMenuItems = [
    { id: "treat", label: "Admit / Treat Patient", icon: "🩺", group: "Clinical Operations", description: "Record vitals, triage diagnosis, first aid & sickbay admissions" },
    { id: "referrals", label: "Hospital Transfers & Referrals", icon: "🚑", group: "Clinical Operations", badge: clinicKpis.activeReferrals || clinicKpis.totalReferrals || null, description: "Track students, teachers & lecturers transferred to external hospitals" },
    { id: "visits", label: "Sickbay & Visit Log", icon: "🏥", group: "Clinical Operations", badge: clinicKpis.totalClinicVisits || null, description: "Complete campus consultation history & sickbay discharge desk" },
    { id: "directory", label: "All Patient Profiles", icon: "👥", group: "Clinical Operations", badge: clinicKpis.totalRegisteredProfiles || null, description: "Campus medical profiles, blood groups, allergies & emergency contacts" },
    { id: "registrations", label: "Register Medical Profile", icon: "📋", group: "Clinical Operations", description: "Create or update baseline admission medical screenings" },

    { id: "pharmacy", label: "Clinic Pharmacy Stock", icon: "💊", group: "Pharmacy & Supplies", badge: clinicKpis.lowStockItemsCount || null, description: "Monitor medicine stock levels, dispensing & low-stock alerts" },

    { id: "calls", label: "Emergency Calls & SMS", icon: "📞", group: "Emergency Comms", description: "Direct voice/video calls, SMS & voice notes to guardians and Headmaster" },
    { id: "stationery", label: "Stationery Price List", icon: "🎒", group: "Emergency Comms", description: "Read-only campus stationery reference desk" }
  ];

  const kpiCards = [
    {
      label: "Medical Profiles",
      value: `${clinicKpis.totalRegisteredProfiles}`,
      meta: `Students: ${clinicKpis.studentMedicalProfiles} • Staff: ${clinicKpis.teacherAndStaffMedicalProfiles}`,
      icon: "👥",
      onClick: () => setActiveTab("directory")
    },
    {
      label: "Hospital Transfers",
      value: `${clinicKpis.totalReferrals}`,
      meta: `${clinicKpis.activeReferrals} active external hospital case(s)`,
      icon: "🚑",
      onClick: () => setActiveTab("referrals")
    },
    {
      label: "Active Sickbay",
      value: `${clinicKpis.activeSickbayCount}`,
      meta: `${clinicKpis.totalClinicVisits} total clinic visits`,
      icon: "🛏️",
      onClick: () => setActiveTab("visits")
    },
    {
      label: "Pharmacy Alerts",
      value: `${clinicKpis.lowStockItemsCount}`,
      meta: "Low-stock items monitored",
      icon: "💊",
      onClick: () => setActiveTab("pharmacy")
    }
  ];

  return (
    <div className="clinic-theme gbs-bp-light-surface" data-testid="clinic-dashboard-root">
      <GBSDashboardBlueprintShell
        role={clinicianRole}
        roleLabel={clinicianTitle}
        currentUser={currentUser}
        schoolNameOverride={schoolName}
        schoolLogoOverride={schoolLogo}
        heroPhotoOverride="/assets/real/school_clinic_medical.jpg"
        heroSubtitle="Dedicated Institutional Medical Command • Strict Confidentiality (Doctors & Nurses Only) • Clinical Care, Sickbay, Pharmacy & External Hospital Transfers"
        kpis={kpiCards}
        menuItems={clinicMenuItems}
        blueprintOverview={{
          analyticsTitle: "Campus Medical Care, Sickbay & Pharmacy Overview",
          primarySeriesLabel: "Live Clinical Telemetry",
          secondarySeriesLabel: "Care Baseline",
          analyticsSeries: [
            { label: "Profiles", current: clinicKpis.totalRegisteredProfiles, baseline: clinicKpis.studentMedicalProfiles },
            { label: "Visits", current: clinicKpis.totalClinicVisits, baseline: clinicKpis.activeSickbayCount },
            { label: "Sickbay", current: clinicKpis.activeSickbayCount, baseline: 0 },
            { label: "Transfers", current: clinicKpis.totalReferrals, baseline: clinicKpis.activeReferrals },
            { label: "Low Stock", current: clinicKpis.lowStockItemsCount, baseline: 0 }
          ],
          quickActions: [
            { id: "cq_tr", label: "Admit / Treat", icon: "🩺", targetTab: "treat" },
            { id: "cq_rf", label: "Hospital Transfers", icon: "🚑", targetTab: "referrals" },
            { id: "cq_vs", label: "Sickbay & Visits", icon: "🏥", targetTab: "visits" },
            { id: "cq_dr", label: "Patient Profiles", icon: "👥", targetTab: "directory" },
            { id: "cq_ph", label: "Pharmacy Stock", icon: "💊", targetTab: "pharmacy" },
            { id: "cq_cl", label: "Emergency Calls", icon: "📞", targetTab: "calls" }
          ],
          fourthStatusText: "PHI Confidential",
          activitiesViewAllTab: "visits",
          recentActivities: [
            { id: "ca1", icon: "👥", tone: "blue", text: `${clinicKpis.totalRegisteredProfiles} Medical Profile(s) Protected (${clinicKpis.studentMedicalProfiles} Students, ${clinicKpis.teacherAndStaffMedicalProfiles} Staff)`, time: "Protected", targetTab: "directory" },
            { id: "ca2", icon: "🛏️", tone: clinicKpis.activeSickbayCount > 0 ? "maroon" : "green", text: `${clinicKpis.activeSickbayCount} Active Sickbay Patient(s) • ${clinicKpis.totalClinicVisits} Total Visit(s)`, time: "Live", targetTab: "visits" },
            { id: "ca3", icon: "🚑", tone: clinicKpis.activeReferrals > 0 ? "maroon" : "green", text: `${clinicKpis.activeReferrals} Active Hospital Transfer(s) (${clinicKpis.totalReferrals} Total)`, time: "Tracked", targetTab: "referrals" },
            { id: "ca4", icon: "💊", tone: clinicKpis.lowStockItemsCount > 0 ? "gold" : "green", text: `${clinicKpis.lowStockItemsCount} Low-Stock Pharmacy Medicine Alert(s)`, time: "Dispensary", targetTab: "pharmacy" }
          ],
          calendarViewAllTab: "visits",
          calendarItems: [
            { id: "cc1", time: "Active Triage", title: `Sickbay Monitoring (${clinicKpis.activeSickbayCount} admitted)`, dotColor: "#DC2626", targetTab: "visits" },
            { id: "cc2", time: "Hospital Desk", title: `External Referrals (${clinicKpis.activeReferrals} active)`, dotColor: "#2563EB", targetTab: "referrals" },
            { id: "cc3", time: "Pharmacy Audit", title: `Medicine Stock Check (${clinicKpis.lowStockItemsCount} low)`, dotColor: "#D97706", targetTab: "pharmacy" }
          ],
          notificationsViewAllTab: "referrals",
          notificationBadgeCount: clinicKpis.activeReferrals + clinicKpis.activeSickbayCount + clinicKpis.lowStockItemsCount,
          notifications: [
            { id: "cn1", tone: clinicKpis.activeReferrals > 0 ? "red" : "green", icon: clinicKpis.activeReferrals > 0 ? "!" : "✓", title: `${clinicKpis.activeReferrals} Active Hospital Transfer(s)`, subtitle: "Emergency guardian SMS & transfer tracking active", targetTab: "referrals" },
            { id: "cn2", tone: clinicKpis.lowStockItemsCount > 0 ? "gold" : "green", icon: clinicKpis.lowStockItemsCount > 0 ? "!" : "✓", title: `${clinicKpis.lowStockItemsCount} Low-Stock Pharmacy Item(s)`, subtitle: "Review clinic dispensary stock levels", targetTab: "pharmacy" },
            { id: "cn3", tone: "blue", icon: "i", title: "Strict Medical Non-Disclosure Shield Active", subtitle: "Clinical records restricted exclusively to Doctors & Nurses", targetTab: "directory" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchPlaceholder="Search patients, hospital transfers, visits, medicines..."
        searchValue={clinicSearch}
        onSearchChange={setClinicSearch}
        notificationCount={clinicKpis.activeReferrals + clinicKpis.activeSickbayCount}
        onNotificationsClick={() => setActiveTab("referrals")}
        onMessagesClick={() => setActiveTab("calls")}
        onOpenOperatingGuide={() => setShowClinicGuideModal(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={handleLogout}
        testId="clinic-blueprint-dashboard"
        extraTopActions={
          <>
            <button
              type="button"
              data-testid="clinic-quick-referral-btn"
              className="gbs-bp-top-btn maroon"
              onClick={() => setActiveTab("referrals")}
            >
              🚑 Hospital Transfer
            </button>
            <button
              type="button"
              className="gbs-bp-top-btn gold"
              onClick={() => setActiveTab("treat")}
            >
              🩺 Admit / Treat
            </button>
          </>
        }
        topNoticeBanner={
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <LiveCallLauncherAndReceiver
              variant="GLOBAL_RECEIVER"
              userRole={clinicianRole}
              currentUser={currentUser}
              onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
            />
            {loadError && (
              <div
                style={{
                  padding: "12px 16px",
                  borderRadius: "10px",
                  fontSize: "0.88rem",
                  fontWeight: 800,
                  backgroundColor: "#FEF2F2",
                  border: "1.5px solid #DC2626",
                  color: "#991B1B",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px"
                }}
              >
                <span>⚠️ {loadError}</span>
                <button
                  type="button"
                  onClick={loadClinicOverview}
                  style={{ background: "#991B1B", color: "#fff", border: "none", borderRadius: "6px", padding: "6px 12px", fontWeight: 800, cursor: "pointer" }}
                >
                  Retry Sync
                </button>
              </div>
            )}
            {feedback && (
              <div
                style={{
                  padding: "12px 16px",
                  borderRadius: "10px",
                  fontSize: "0.88rem",
                  fontWeight: 800,
                  backgroundColor: feedback.type === "error" ? "#FEF2F2" : "#ECFDF5",
                  border: `1.5px solid ${feedback.type === "error" ? "#DC2626" : "#059669"}`,
                  color: feedback.type === "error" ? "#991B1B" : "#065F46"
                }}
              >
                {feedback.type === "error" ? "⚠️ " : "✅ "}
                {feedback.message}
              </div>
            )}
          </div>
        }
      >
        {/* Clinic Doctor & Nurse Duty Clock-In / Clock-Out */}
        <div className="gbs-overview-only">
          <StaffAttendanceClockWidget
            isClinicDesk={true}
            roleOverride={clinicianRole}
            currentUser={currentUser}
            onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
          />
        </div>

        {/* Clinical Operational Tabs including External Hospital Transfers & Referrals */}
        {["directory", "treat", "visits", "registrations", "referrals", "pharmacy"].includes(activeTab) && (
          <SchoolClinicHubPanel
            mode={clinicianRole}
            currentUser={currentUser}
            forcedSubTab={activeClinicSection}
            hideInternalClockWidget={true}
            searchQuery={clinicSearch}
            onUnauthorized={handleUnauthorizedClinic}
            onSubTabChange={(nextSub) => {
              const mapBack = {
                DIRECTORY_PROFILES: "directory",
                TREAT_ADMIT: "treat",
                REGISTRATIONS: "registrations",
                VISITS: "visits",
                HOSPITAL_REFERRALS: "referrals",
                INVENTORY: "pharmacy"
              };
              if (mapBack[nextSub]) setActiveTab(mapBack[nextSub]);
            }}
            onFeedback={(msg) => {
              setFeedback({ type: "success", message: msg });
              loadClinicOverview();
            }}
          />
        )}

        {/* Clinic Emergency Voice/Video Calls & SMS */}
        {activeTab === "calls" && (
          <div className="role-workspace-card" style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <LiveCallLauncherAndReceiver
              variant="FULL_STUDIO"
              userRole={clinicianRole}
              currentUser={currentUser}
              onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
            />
            <DirectSMSInboxPanel currentUser={currentUser} />
            <VoiceNoteRecorder currentUser={currentUser} />
          </div>
        )}

        {/* Read-Only Stationery Price List */}
        {activeTab === "stationery" && (
          <div className="role-workspace-card">
            <SchoolStationeryHubPanel
              currentUser={currentUser}
              mode={clinicianRole}
              isDark={false}
            />
          </div>
        )}
      </GBSDashboardBlueprintShell>

      <UniversalRoleGuideModal
        role="CLINIC"
        isOpen={showClinicGuideModal}
        onClose={() => setShowClinicGuideModal(false)}
      />

      <UniversalDigitalIDCardModal
        isOpen={showMyIdCardModal}
        onClose={() => setShowMyIdCardModal(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
