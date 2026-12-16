import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import GBSVoiceAssistant from "../components/common/GBSVoiceAssistant";
import TenantLocaleTranslatorController from "../components/common/TenantLocaleTranslatorController";
import DashboardTabPageController from "../components/common/DashboardTabPageController";
import { isDemoSandboxMode } from "../utils/tokenStorage";

import MainLoginPage from "../modules/auth/pages/MainLoginPage";
import TenantOnboardingFirstPage from "../modules/auth/pages/TenantOnboardingFirstPage";
import SignUpPage from "../modules/auth/pages/SignUpPage";
import AdminLogin from "../modules/auth/pages/AdminLogin";
import TeacherLogin from "../modules/auth/pages/TeacherLogin";
import StudentLogin from "../modules/auth/pages/StudentLogin";
import ParentLogin from "../modules/auth/pages/ParentLogin";
import AccountantLogin from "../modules/auth/pages/AccountantLogin";
import StaffLogin from "../modules/auth/pages/StaffLogin";
import ForgotPassword from "../modules/auth/pages/ForgotPassword";
import ResetPassword from "../modules/auth/pages/ResetPassword";

const RoleDashboardView = lazy(() => import("../modules/portal/pages/RoleDashboardView"));
const AdminDashboard = lazy(() => import("../modules/portal/pages/dashboards/admin/AdminDashboard"));
const TeacherDashboard = lazy(() => import("../modules/portal/pages/dashboards/teacher/TeacherDashboard"));
const StudentDashboard = lazy(() => import("../modules/portal/pages/dashboards/student/StudentDashboard"));
const ParentDashboard = lazy(() => import("../modules/portal/pages/dashboards/parent/ParentDashboard"));
const AccountantDashboard = lazy(() => import("../modules/portal/pages/dashboards/accountant/AccountantDashboard"));
const StaffDashboard = lazy(() => import("../modules/portal/pages/dashboards/staff/StaffDashboard"));
const AlumniDashboard = lazy(() => import("../modules/alumni/pages/AlumniDashboard"));
const HRDashboard = lazy(() => import("../modules/portal/pages/dashboards/hr/HRDashboard"));
const SecretaryDashboard = lazy(() => import("../modules/portal/pages/dashboards/secretary/SecretaryDashboard"));
const ClinicDashboard = lazy(() => import("../modules/portal/pages/dashboards/clinic/ClinicDashboard"));
const InstitutionalPositionDashboard = lazy(() => import("../modules/portal/pages/dashboards/position/InstitutionalPositionDashboard"));
const GlobalEducationalNewsPage = lazy(() => import("../modules/news/pages/GlobalEducationalNewsPage"));

const DeveloperLogin = lazy(() => import("../modules/developer-platform/pages/DeveloperLogin"));
const DeveloperDashboard = lazy(() => import("../modules/developer-platform/pages/DeveloperDashboard"));
const DeveloperAIDiagnostics = lazy(() => import("../modules/developer-platform/pages/DeveloperAIDiagnostics"));

const VoiceAuthModal = lazy(() => import("../modules/security/components/VoiceAuthModal"));
const LiveTrackingDashboard = lazy(() => import("../modules/live-tracking/pages/LiveTrackingDashboard"));
const ExamScannerDashboard = lazy(() => import("../modules/exam-scanner/pages/ExamScannerDashboard"));
const DataMigrationDashboard = lazy(() => import("../modules/migration/pages/DataMigrationDashboard"));

const LoanApplicationForm = lazy(() => import("../modules/loans/pages/LoanApplicationForm"));
const LoanDashboard = lazy(() => import("../modules/loans/pages/LoanDashboard"));
const HRSalaryGroupingDashboard = lazy(() => import("../modules/hr/pages/HRSalaryGroupingDashboard"));
const TenantManagementPage = lazy(() => import("../modules/tenant/pages/TenantManagementPage"));
const AcademicManagementPage = lazy(() => import("../modules/academic/pages/AcademicManagementPage"));
const TimetableDashboard = lazy(() => import("../modules/timetable/pages/TimetableDashboard"));
const AttendanceDashboard = lazy(() => import("../modules/attendance/pages/AttendanceDashboard"));
const AssignmentDashboard = lazy(() => import("../modules/assignment/pages/AssignmentDashboard"));
const OnlineLearningDashboard = lazy(() => import("../modules/meeting/pages/OnlineLearningDashboard"));
const ParentPortalDashboard = lazy(() => import("../modules/parent/pages/ParentPortalDashboard"));
const EmergencyLocatorPage = lazy(() => import("../modules/emergency/pages/EmergencyLocatorPage"));
const AdmissionWorkflowDashboard = lazy(() => import("../modules/admission/pages/AdmissionWorkflowDashboard"));
const WorkflowDashboard = lazy(() => import("../modules/workflow/pages/WorkflowDashboard"));
const ReportingDashboardPage = lazy(() => import("../modules/reporting/pages/ReportingDashboardPage"));
const AIDiagnosticsDashboard = lazy(() => import("../modules/learning/pages/AIDiagnosticsDashboard"));
const FinanceDashboardPage = lazy(() => import("../modules/finance/pages/FinanceDashboardPage"));
const PaymentCallbackPage = lazy(() => import("../modules/finance/pages/PaymentCallbackPage"));
const CommunicationDashboardPage = lazy(() => import("../modules/communication/pages/CommunicationDashboardPage"));
const LibraryManagementPage = lazy(() => import("../modules/library/pages/LibraryManagementPage"));
const TransportManagementPage = lazy(() => import("../modules/transport/pages/TransportManagementPage"));
const InventoryManagementPage = lazy(() => import("../modules/inventory/pages/InventoryManagementPage"));
const InventoryDashboard = lazy(() => import("../modules/inventory/pages/InventoryDashboard"));
const HRStaffManagementPage = lazy(() => import("../modules/hr/pages/HRStaffManagementPage"));
const FacilityManagementPage = lazy(() => import("../modules/facility/pages/FacilityManagementPage"));
const DigitalTwinCampusPage = lazy(() => import("../modules/campus/pages/DigitalTwinCampusPage"));
const CCTVSecurityHubPage = lazy(() => import("../modules/cctv/pages/CCTVSecurityHubPage"));
const ShardingDrManagementPage = lazy(() => import("../modules/infrastructure/pages/ShardingDrManagementPage"));
const GBSCompanyWebsite = lazy(() => import("../modules/website/pages/GBSCompanyWebsite"));
const VideoPresentationEngine = lazy(() => import("../modules/presentation/pages/VideoPresentationEngine"));
const UniversalDetailPage = lazy(() => import("../components/common/UniversalDetailPage"));

function ProtectedPortalRoute({ children, loginPath = "/login", allowedRoles = null }) {
  try {
    const rawUser = localStorage.getItem("gbs_user");
    const devToken = localStorage.getItem("gbs_dev_token");
    if (devToken) {
      return children;
    }
    if (!rawUser) {
      return <Navigate to={loginPath} replace />;
    }
    const user = JSON.parse(rawUser);
    const userRole = String(user?.role || localStorage.getItem("gbs_auth_role") || "").toUpperCase();
    const userEmail = String(user?.email || "").toLowerCase().trim();
    const userCode = String(user?.tenantCode || user?.tenant?.code || "").toLowerCase().trim();
    const userTenantId = String(user?.tenantId || user?.tenant?.id || "").toLowerCase().trim();

    // Check permanent deletion lockouts
    const deletedLockouts = JSON.parse(localStorage.getItem("gbs_deleted_tenant_lockouts") || "[]");
    const deletedArchives = JSON.parse(localStorage.getItem("gbs_deleted_tenant_archives") || "[]");
    const deletedIds = new Set(JSON.parse(localStorage.getItem("gbs_permanently_deleted_ids") || "[]").map((x) => String(x).toLowerCase()));

    if ((userEmail && deletedIds.has(userEmail)) || (userTenantId && userTenantId !== "1" && deletedIds.has(userTenantId))) {
      localStorage.removeItem("gbs_user");
      localStorage.removeItem("gbs_access_token");
      return <Navigate to={loginPath} replace />;
    }

    const isLockedOut = [...deletedLockouts, ...deletedArchives].some((l) => {
      const emailHit =
        (Array.isArray(l.emails) && l.emails.some((e) => e && String(e).toLowerCase() === userEmail)) ||
        (l.headmasterEmail && String(l.headmasterEmail).toLowerCase() === userEmail) ||
        (l.email && String(l.email).toLowerCase() === userEmail);
      const codeHit =
        (l.tenantCode && userCode && String(l.tenantCode).toLowerCase() === userCode) ||
        (l.code && userCode && String(l.code).toLowerCase() === userCode);
      const idHit = userTenantId && userTenantId !== "1" && String(l.tenantId || l.id || "").toLowerCase() === userTenantId;
      return emailHit || codeHit || idHit;
    });

    if (isLockedOut) {
      localStorage.removeItem("gbs_user");
      localStorage.removeItem("gbs_access_token");
      return <Navigate to={loginPath} replace />;
    }

    // Check if user or onboarding institution is still pending approval, rejected, or locked/suspended
    const isHeadmasterRenewalMode =
      ["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR"].includes(userRole) &&
      (user?.subscriptionRenewalOnly === true || String(user?.subscriptionStatus || "").toUpperCase() === "LOCKED");
    const uStatus = String(user?.status || user?.verificationStatus || "").toUpperCase();
    if (
      user?.isApproved === false ||
      user?.isLocked === true ||
      user?.isActive === false ||
      uStatus.includes("PENDING") ||
      uStatus === "REJECTED" ||
      (!isHeadmasterRenewalMode && uStatus === "LOCKED") ||
      uStatus === "SUSPENDED" ||
      uStatus === "DELETED"
    ) {
      localStorage.removeItem("gbs_user");
      localStorage.removeItem("gbs_access_token");
      return <Navigate to={loginPath} replace />;
    }

    const incomingApps = JSON.parse(localStorage.getItem("gbs_incoming_onboarding_applications") || "[]");
    const archivedApps = JSON.parse(localStorage.getItem("gbs_archived_onboarded_tenants") || "[]");
    const lockedTenantsList = JSON.parse(localStorage.getItem("gbs_locked_tenants_list") || "[]");

    const isTenantExplicitlyLocked = lockedTenantsList.some((lt) => {
      const ltId = String(lt.id || lt.tenantId || "").toLowerCase();
      const ltCode = String(lt.tenantCode || lt.code || "").toLowerCase();
      const ltEmail = String(lt.email || lt.headmasterEmail || "").toLowerCase();
      return (
        (userTenantId && userTenantId !== "1" && ltId === userTenantId) ||
        (userCode && userCode !== "gbs-main" && ltCode === userCode) ||
        (userEmail && ltEmail === userEmail)
      );
    });
    if (isTenantExplicitlyLocked && !isHeadmasterRenewalMode) {
      localStorage.removeItem("gbs_user");
      localStorage.removeItem("gbs_access_token");
      return <Navigate to={loginPath} replace />;
    }

    const matchingApp = [...incomingApps, ...archivedApps].find((app) => {
      const appEmails = [app.headmasterEmail, app.adminEmail, app.officialEmail, app.email].filter(Boolean).map((e) => String(e).toLowerCase().trim());
      return (
        (userEmail && appEmails.includes(userEmail)) ||
        (userCode && userCode !== "gbs-main" && String(app.tenantCode || app.code || "").toLowerCase() === userCode) ||
        (userTenantId && userTenantId !== "1" && String(app.id || app.tenantId || "").toLowerCase() === userTenantId)
      );
    });
    if (matchingApp) {
      const mStatus = String(matchingApp.status || "").toUpperCase();
      if (
        (matchingApp.isApproved !== true && mStatus === "PENDING_DEVELOPER_APPROVAL") ||
        (!isHeadmasterRenewalMode && (matchingApp.isLocked === true || mStatus === "LOCKED")) ||
        mStatus === "SUSPENDED" ||
        mStatus === "REJECTED" ||
        mStatus === "DELETED"
      ) {
        localStorage.removeItem("gbs_user");
        localStorage.removeItem("gbs_access_token");
        return <Navigate to={loginPath} replace />;
      }
    }
    // Strict Live Production Role Confinement:
    // Approved staff can ONLY access their own assigned role dashboard in Live Production.
    // (Demo Sandbox walkthrough & Developer inspection remain free to walk through portals.)
    const isWalkthroughSession = isDemoSandboxMode() || userRole === "DEVELOPER";
    if (
      !isWalkthroughSession &&
      Array.isArray(allowedRoles) &&
      allowedRoles.length > 0 &&
      userRole &&
      !allowedRoles.includes(userRole)
    ) {
      const ownPortal =
        userRole === "ADMIN" || userRole === "SUPER_ADMIN"
          ? "/portal/admin/dashboard"
          : ["CLINIC_DOCTOR", "CLINIC_NURSE", "DOCTOR", "NURSE", "CLINIC"].includes(userRole)
            ? "/portal/clinic/dashboard"
            : `/portal/${userRole.toLowerCase()}/dashboard`;
      return <Navigate to={ownPortal} replace />;
    }
  } catch { }
  return children;
}

function DeveloperOnlyRoute({ children }) {
  try {
    const devToken = localStorage.getItem("gbs_dev_token");
    const devProfile = JSON.parse(localStorage.getItem("gbs_developer") || "null");
    if (devToken && devProfile && String(devProfile.role || "").toUpperCase() === "DEVELOPER") {
      return children;
    }
  } catch { }
  return <Navigate to="/developer-control-center/login" replace />;
}

export default function AppRouter() {
  return (
    <BrowserRouter>
      <DashboardTabPageController />
      <Suspense fallback={<div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#020617", color: "#f8fafc", fontWeight: 800, fontFamily: "'Times New Roman', Times, Georgia, serif" }}>Loading GBS System Portal...</div>}>
        <Routes>
          {/* Master First Page of the System: Tenant Onboarding Forms with Auto-Redirect */}
          <Route path="/" element={<TenantOnboardingFirstPage />} />
          <Route path="/onboarding" element={<TenantOnboardingFirstPage />} />
          <Route path="/onboard" element={<TenantOnboardingFirstPage />} />
          <Route path="/website" element={<GBSCompanyWebsite />} />
          <Route path="/company" element={<GBSCompanyWebsite />} />
          <Route path="/home" element={<GBSCompanyWebsite />} />
          <Route path="/presentation-engine" element={<VideoPresentationEngine />} />
          <Route path="/demo-hub" element={<VideoPresentationEngine />} />
          <Route path="/presentation" element={<VideoPresentationEngine />} />

          {/* Main Portal & Role Authentication */}
          <Route path="/login" element={<MainLoginPage />} />
          <Route path="/portal-selection" element={<Navigate to="/login" replace />} />
          <Route path="/portals" element={<Navigate to="/login" replace />} />
          {/* Master Blueprint Section 5: Enterprise Registration & Sign Up Forms */}
          <Route path="/signup" element={<SignUpPage />} />
          <Route path="/register" element={<Navigate to="/signup" replace />} />
          <Route path="/signup/institution" element={<SignUpPage defaultRole="INSTITUTION" />} />
          <Route path="/signup/tenant" element={<SignUpPage defaultRole="INSTITUTION" />} />
          <Route path="/signup/teacher" element={<SignUpPage defaultRole="TEACHER" />} />
          <Route path="/signup/student" element={<SignUpPage defaultRole="STUDENT" />} />
          <Route path="/signup/parent" element={<SignUpPage defaultRole="PARENT" />} />
          <Route path="/signup/accountant" element={<SignUpPage defaultRole="ACCOUNTANT" />} />
          <Route path="/signup/hr" element={<SignUpPage defaultRole="HR" />} />
          <Route path="/signup/alumni" element={<SignUpPage defaultRole="ALUMNI" />} />
          <Route path="/signup/staff" element={<SignUpPage defaultRole="STAFF" />} />
          <Route path="/signup/secretary" element={<SignUpPage defaultRole="SECRETARY" />} />
          <Route path="/signup/clinic" element={<SignUpPage defaultRole="CLINIC_DOCTOR" />} />
          <Route path="/signup/clinic_doctor" element={<SignUpPage defaultRole="CLINIC_DOCTOR" />} />
          <Route path="/signup/clinic_nurse" element={<SignUpPage defaultRole="CLINIC_NURSE" />} />

          {/* Blueprint Section 2: Dedicated Role-Based Login Pages */}
          <Route path="/login/admin" element={<AdminLogin />} />
          <Route path="/login/teacher" element={<TeacherLogin />} />
          <Route path="/login/student" element={<StudentLogin />} />
          <Route path="/login/parent" element={<ParentLogin />} />
          <Route path="/login/accountant" element={<AccountantLogin />} />
          <Route path="/login/staff" element={<StaffLogin />} />
          <Route path="/login/hr" element={<StaffLogin defaultRole="HR" />} />
          <Route path="/login/alumni" element={<StaffLogin defaultRole="ALUMNI" />} />
          <Route path="/login/secretary" element={<StaffLogin defaultRole="SECRETARY" />} />
          <Route path="/login/clinic" element={<StaffLogin defaultRole="CLINIC_DOCTOR" />} />
          <Route path="/login/clinic_doctor" element={<StaffLogin defaultRole="CLINIC_DOCTOR" />} />
          <Route path="/login/clinic_nurse" element={<StaffLogin defaultRole="CLINIC_NURSE" />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />

          {/* Master Blueprint Section 3: Dedicated Role-Based Interactive Workspaces (with Dedicated Module Page Routes) */}
          <Route path="/portal/admin/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR"]}><AdminDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/super_admin/dashboard/:moduleId?" element={<Navigate to="/portal/admin/dashboard" replace />} />
          <Route path="/portal/teacher/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["TEACHER"]}><TeacherDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/student/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/student" allowedRoles={["STUDENT"]}><StudentDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/parent/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/parent" allowedRoles={["PARENT"]}><ParentDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/accountant/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/accountant" allowedRoles={["ACCOUNTANT"]}><AccountantDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/staff/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF"]}><StaffDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/hr/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/hr" allowedRoles={["HR"]}><HRDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/alumni/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/alumni" allowedRoles={["ALUMNI"]}><AlumniDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/secretary/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/secretary" allowedRoles={["SECRETARY"]}><SecretaryDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/clinic/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login/clinic" allowedRoles={["CLINIC_DOCTOR", "CLINIC_NURSE", "DOCTOR", "NURSE", "CLINIC"]}><ClinicDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/clinic_doctor/dashboard/:moduleId?" element={<Navigate to="/portal/clinic/dashboard" replace />} />
          <Route path="/portal/clinic_nurse/dashboard/:moduleId?" element={<Navigate to="/portal/clinic/dashboard" replace />} />
          <Route path="/portal/position/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login"><InstitutionalPositionDashboard /></ProtectedPortalRoute>} />
          <Route path="/portal/developer/dashboard" element={<Navigate to="/developer-control-center/dashboard" replace />} />
          <Route path="/portal/:role/dashboard/:moduleId?" element={<ProtectedPortalRoute loginPath="/login"><RoleDashboardView /></ProtectedPortalRoute>} />

          {/* Hidden Enterprise Developer Control Center (with Dedicated Module Page Routes) */}
          <Route path="/developer-control-center" element={<Navigate to="/developer-control-center/login" replace />} />
          <Route path="/developer" element={<Navigate to="/developer-control-center/login" replace />} />
          <Route path="/developer/login" element={<DeveloperLogin />} />
          <Route path="/developer/dashboard/:moduleId?" element={<DeveloperDashboard />} />
          <Route path="/developer/control-center/:moduleId?" element={<DeveloperDashboard />} />
          <Route path="/developer-control-center/login" element={<DeveloperLogin />} />
          <Route path="/developer-control-center/dashboard/:moduleId?" element={<DeveloperDashboard />} />
          <Route path="/developer-control-center/ai-diagnostics" element={<DeveloperOnlyRoute><DeveloperAIDiagnostics /></DeveloperOnlyRoute>} />
          <Route path="/developer-control-center/sharding" element={<DeveloperOnlyRoute><ShardingDrManagementPage /></DeveloperOnlyRoute>} />
          <Route path="/developer-control-center/dr-failover" element={<DeveloperOnlyRoute><ShardingDrManagementPage /></DeveloperOnlyRoute>} />

          {/* Specialized Enterprise Subsystem Pages */}
          <Route path="/security/voice-verify" element={<VoiceAuthModal />} />
          <Route path="/location/live-tracking" element={<ProtectedPortalRoute loginPath="/login" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "TEACHER", "PARENT", "DEVELOPER"]}><LiveTrackingDashboard /></ProtectedPortalRoute>} />
          <Route path="/ai/exam-scanner" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["TEACHER", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ExamScannerDashboard /></ProtectedPortalRoute>} />
          <Route path="/migration/data-import" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><DataMigrationDashboard /></ProtectedPortalRoute>} />

          {/* Loan Management Subsystem Routes */}
          <Route path="/loans/apply" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["HR", "ACCOUNTANT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "STAFF", "SECRETARY", "CLINIC_DOCTOR", "CLINIC_NURSE", "DEVELOPER"]}><LoanApplicationForm /></ProtectedPortalRoute>} />
          <Route path="/loans/dashboard" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["HR", "ACCOUNTANT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "STAFF", "SECRETARY", "CLINIC_DOCTOR", "CLINIC_NURSE", "DEVELOPER"]}><LoanDashboard /></ProtectedPortalRoute>} />

          {/* HR Employee Salary Grouping Subsystem Routes */}
          <Route path="/hr/salary-grouping" element={<ProtectedPortalRoute loginPath="/login/hr" allowedRoles={["HR", "ACCOUNTANT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><HRSalaryGroupingDashboard /></ProtectedPortalRoute>} />

          {/* Enterprise Multi-Tenant Architecture & Provisioning (Developer Landlord Only) */}
          <Route path="/admin/tenants" element={<DeveloperOnlyRoute><TenantManagementPage /></DeveloperOnlyRoute>} />
          <Route path="/tenants" element={<DeveloperOnlyRoute><TenantManagementPage /></DeveloperOnlyRoute>} />

          {/* Phase 2: Academic Domain Core (Classes & Subjects) */}
          <Route path="/academic" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "SECRETARY", "DEVELOPER"]}><AcademicManagementPage /></ProtectedPortalRoute>} />
          <Route path="/academic/classes" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "SECRETARY", "DEVELOPER"]}><AcademicManagementPage /></ProtectedPortalRoute>} />
          <Route path="/academic/subjects" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "SECRETARY", "DEVELOPER"]}><AcademicManagementPage /></ProtectedPortalRoute>} />

          {/* Phase 2: Timetable Scheduling & Conflict Detection Engine */}
          <Route path="/timetable" element={<ProtectedPortalRoute loginPath="/login"><TimetableDashboard /></ProtectedPortalRoute>} />
          <Route path="/timetable/schedule" element={<ProtectedPortalRoute loginPath="/login"><TimetableDashboard /></ProtectedPortalRoute>} />

          {/* Phase 2: Attendance Tracking & Student Assignments Engine */}
          <Route path="/attendance" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "SECRETARY", "STUDENT", "PARENT", "DEVELOPER"]}><AttendanceDashboard /></ProtectedPortalRoute>} />
          <Route path="/attendance/tracking" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "SECRETARY", "STUDENT", "PARENT", "DEVELOPER"]}><AttendanceDashboard /></ProtectedPortalRoute>} />
          <Route path="/attendance/mark" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "DEVELOPER"]}><AttendanceDashboard /></ProtectedPortalRoute>} />
          <Route path="/assignments" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "STUDENT", "PARENT", "DEVELOPER"]}><AssignmentDashboard /></ProtectedPortalRoute>} />
          <Route path="/assignments/manage" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "DEVELOPER"]}><AssignmentDashboard /></ProtectedPortalRoute>} />
          <Route path="/assignments/submissions" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "STUDENT", "DEVELOPER"]}><AssignmentDashboard /></ProtectedPortalRoute>} />

          {/* Phase 2: Online Learning, Virtual Meetings & Parent Portal Subsystem */}
          <Route path="/online-learning" element={<ProtectedPortalRoute loginPath="/login"><OnlineLearningDashboard /></ProtectedPortalRoute>} />
          <Route path="/meetings" element={<ProtectedPortalRoute loginPath="/login"><OnlineLearningDashboard /></ProtectedPortalRoute>} />
          <Route path="/parent-portal" element={<ProtectedPortalRoute loginPath="/login/parent" allowedRoles={["PARENT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ParentPortalDashboard /></ProtectedPortalRoute>} />
          <Route path="/parents" element={<ProtectedPortalRoute loginPath="/login/parent" allowedRoles={["PARENT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ParentPortalDashboard /></ProtectedPortalRoute>} />
          <Route path="/emergency-locator" element={<ProtectedPortalRoute loginPath="/login" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "TEACHER", "PARENT", "CLINIC_DOCTOR", "CLINIC_NURSE", "DEVELOPER"]}><EmergencyLocatorPage /></ProtectedPortalRoute>} />
          <Route path="/admin/emergency-locator" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "DEVELOPER"]}><EmergencyLocatorPage /></ProtectedPortalRoute>} />
          <Route path="/educational-news" element={<GlobalEducationalNewsPage />} />
          <Route path="/news" element={<GlobalEducationalNewsPage />} />
          <Route path="/global-news" element={<GlobalEducationalNewsPage />} />

          {/* Phase 3: Admission Workflow Engine (Master Blueprint Box 6) */}
          <Route path="/admissions" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "SECRETARY", "STAFF", "ACCOUNTANT", "DEVELOPER"]}><AdmissionWorkflowDashboard /></ProtectedPortalRoute>} />
          <Route path="/admin/admissions" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "SECRETARY", "STAFF", "DEVELOPER"]}><AdmissionWorkflowDashboard /></ProtectedPortalRoute>} />
          <Route path="/admissions/pipeline" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "SECRETARY", "STAFF", "DEVELOPER"]}><AdmissionWorkflowDashboard /></ProtectedPortalRoute>} />

          {/* Phase 3: Workflow & Automation Engine / Notification Services (Master Blueprint Box 7 & 12) */}
          <Route path="/workflows" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "SECRETARY", "HR", "DEVELOPER"]}><WorkflowDashboard /></ProtectedPortalRoute>} />
          <Route path="/workflow" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "SECRETARY", "HR", "DEVELOPER"]}><WorkflowDashboard /></ProtectedPortalRoute>} />
          <Route path="/admin/workflows" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "SECRETARY", "HR", "DEVELOPER"]}><WorkflowDashboard /></ProtectedPortalRoute>} />
          <Route path="/notifications" element={<ProtectedPortalRoute loginPath="/login"><WorkflowDashboard /></ProtectedPortalRoute>} />

          {/* Phase 3: Report & Document Generation Engine (Master Blueprint Box 11) */}
          <Route path="/reports" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "ACCOUNTANT", "HR", "TEACHER", "SECRETARY", "DEVELOPER"]}><ReportingDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/reporting" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "ACCOUNTANT", "HR", "TEACHER", "SECRETARY", "DEVELOPER"]}><ReportingDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/admin/reports" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "ACCOUNTANT", "HR", "DEVELOPER"]}><ReportingDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/documents" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "ACCOUNTANT", "HR", "TEACHER", "SECRETARY", "DEVELOPER"]}><ReportingDashboardPage /></ProtectedPortalRoute>} />

          {/* Phase 3: AI Recommendations & Learning Diagnostics Engine (Master Blueprint Box 9 & 10) */}
          <Route path="/ai" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "STUDENT", "DEVELOPER"]}><AIDiagnosticsDashboard /></ProtectedPortalRoute>} />
          <Route path="/ai-diagnostics" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "STUDENT", "DEVELOPER"]}><AIDiagnosticsDashboard /></ProtectedPortalRoute>} />
          <Route path="/ai-recommendations" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "STUDENT", "DEVELOPER"]}><AIDiagnosticsDashboard /></ProtectedPortalRoute>} />
          <Route path="/developer-assistant" element={<DeveloperOnlyRoute><AIDiagnosticsDashboard /></DeveloperOnlyRoute>} />
          <Route path="/admin/ai" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "DEVELOPER"]}><AIDiagnosticsDashboard /></ProtectedPortalRoute>} />

          {/* Phase 4: Enterprise Finance & Fee Management Engine (Master Blueprint Box 14 & 15) */}
          <Route path="/finance" element={<ProtectedPortalRoute loginPath="/login/accountant" allowedRoles={["ACCOUNTANT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><FinanceDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/finance/dashboard" element={<ProtectedPortalRoute loginPath="/login/accountant" allowedRoles={["ACCOUNTANT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><FinanceDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/fees" element={<ProtectedPortalRoute loginPath="/login/accountant" allowedRoles={["ACCOUNTANT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><FinanceDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/accounting" element={<ProtectedPortalRoute loginPath="/login/accountant" allowedRoles={["ACCOUNTANT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><FinanceDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/admin/finance" element={<ProtectedPortalRoute loginPath="/login/accountant" allowedRoles={["ACCOUNTANT", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><FinanceDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/payment-callback" element={<PaymentCallbackPage />} />

          {/* Phase 4: Communication, Messaging & Live Real-Time Chat Engine (Master Blueprint Box 13) */}
          <Route path="/communication" element={<ProtectedPortalRoute loginPath="/login"><CommunicationDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/chat" element={<ProtectedPortalRoute loginPath="/login"><CommunicationDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/messages" element={<ProtectedPortalRoute loginPath="/login"><CommunicationDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/announcements" element={<ProtectedPortalRoute loginPath="/login"><CommunicationDashboardPage /></ProtectedPortalRoute>} />
          <Route path="/admin/communication" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "SECRETARY", "HR", "DEVELOPER"]}><CommunicationDashboardPage /></ProtectedPortalRoute>} />

          {/* Enterprise Recommended Modules: Library, Transport, Inventory & HR */}
          <Route path="/library" element={<ProtectedPortalRoute loginPath="/login/student" allowedRoles={["STUDENT", "TEACHER", "STAFF", "SECRETARY", "HR", "ACCOUNTANT", "PARENT", "ALUMNI", "DOCTOR", "NURSE", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><LibraryManagementPage /></ProtectedPortalRoute>} />
          <Route path="/library/catalog" element={<ProtectedPortalRoute loginPath="/login/student" allowedRoles={["STUDENT", "TEACHER", "STAFF", "SECRETARY", "HR", "ACCOUNTANT", "PARENT", "ALUMNI", "DOCTOR", "NURSE", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><LibraryManagementPage /></ProtectedPortalRoute>} />
          <Route path="/admin/library" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["STAFF", "SECRETARY", "TEACHER", "HR", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><LibraryManagementPage /></ProtectedPortalRoute>} />

          <Route path="/transport" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF", "HR", "SECRETARY", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><TransportManagementPage /></ProtectedPortalRoute>} />
          <Route path="/transport/fleet" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF", "HR", "SECRETARY", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><TransportManagementPage /></ProtectedPortalRoute>} />
          <Route path="/admin/transport" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["STAFF", "HR", "SECRETARY", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><TransportManagementPage /></ProtectedPortalRoute>} />

          <Route path="/inventory" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF", "ACCOUNTANT", "HR", "SECRETARY", "TEACHER", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><InventoryManagementPage /></ProtectedPortalRoute>} />
          <Route path="/inventory/dashboard" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF", "ACCOUNTANT", "HR", "SECRETARY", "TEACHER", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><InventoryDashboard /></ProtectedPortalRoute>} />
          <Route path="/inventory/stock" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF", "ACCOUNTANT", "HR", "SECRETARY", "TEACHER", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><InventoryManagementPage /></ProtectedPortalRoute>} />
          <Route path="/procurement" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF", "ACCOUNTANT", "HR", "SECRETARY", "TEACHER", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><InventoryManagementPage /></ProtectedPortalRoute>} />
          <Route path="/admin/inventory" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["STAFF", "ACCOUNTANT", "HR", "SECRETARY", "TEACHER", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><InventoryManagementPage /></ProtectedPortalRoute>} />

          <Route path="/hr" element={<ProtectedPortalRoute loginPath="/login/hr" allowedRoles={["HR", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><HRStaffManagementPage /></ProtectedPortalRoute>} />
          <Route path="/hr/staff" element={<ProtectedPortalRoute loginPath="/login/hr" allowedRoles={["HR", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><HRStaffManagementPage /></ProtectedPortalRoute>} />
          <Route path="/hr/management" element={<ProtectedPortalRoute loginPath="/login/hr" allowedRoles={["HR", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><HRStaffManagementPage /></ProtectedPortalRoute>} />
          <Route path="/admin/hr" element={<ProtectedPortalRoute loginPath="/login/hr" allowedRoles={["HR", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><HRStaffManagementPage /></ProtectedPortalRoute>} />

          <Route path="/exam-scanner" element={<ProtectedPortalRoute loginPath="/login/teacher" allowedRoles={["TEACHER", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ExamScannerDashboard /></ProtectedPortalRoute>} />
          <Route path="/admin/exam-scanner" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["TEACHER", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ExamScannerDashboard /></ProtectedPortalRoute>} />

          {/* Procedure 3: Facility, Digital Twin, CCTV & Migration Hubs */}
          <Route path="/facility" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF", "HR", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><FacilityManagementPage /></ProtectedPortalRoute>} />
          <Route path="/admin/facility" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["STAFF", "HR", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><FacilityManagementPage /></ProtectedPortalRoute>} />
          <Route path="/maintenance" element={<ProtectedPortalRoute loginPath="/login/staff" allowedRoles={["STAFF", "HR", "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><FacilityManagementPage /></ProtectedPortalRoute>} />

          <Route path="/digital-twin" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "TEACHER", "DEVELOPER"]}><DigitalTwinCampusPage /></ProtectedPortalRoute>} />
          <Route path="/campus/digital-twin" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "TEACHER", "DEVELOPER"]}><DigitalTwinCampusPage /></ProtectedPortalRoute>} />
          <Route path="/admin/digital-twin" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "DEVELOPER"]}><DigitalTwinCampusPage /></ProtectedPortalRoute>} />

          <Route path="/cctv" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "HR", "SECRETARY", "DEVELOPER"]}><CCTVSecurityHubPage /></ProtectedPortalRoute>} />
          <Route path="/admin/cctv" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "HR", "SECRETARY", "DEVELOPER"]}><CCTVSecurityHubPage /></ProtectedPortalRoute>} />
          <Route path="/security/cctv" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "STAFF", "HR", "SECRETARY", "DEVELOPER"]}><CCTVSecurityHubPage /></ProtectedPortalRoute>} />

          <Route path="/migration" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><DataMigrationDashboard /></ProtectedPortalRoute>} />
          <Route path="/admin/migration" element={<ProtectedPortalRoute loginPath="/login/admin" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><DataMigrationDashboard /></ProtectedPortalRoute>} />

          {/* Procedure 5: Multi-DB Architecture, Sharding Registry & Disaster Recovery */}
          <Route path="/infrastructure" element={<ProtectedPortalRoute loginPath="/developer-control-center/login" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ShardingDrManagementPage /></ProtectedPortalRoute>} />
          <Route path="/infrastructure/sharding" element={<ProtectedPortalRoute loginPath="/developer-control-center/login" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ShardingDrManagementPage /></ProtectedPortalRoute>} />
          <Route path="/infrastructure/dr-failover" element={<ProtectedPortalRoute loginPath="/developer-control-center/login" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ShardingDrManagementPage /></ProtectedPortalRoute>} />
          <Route path="/admin/infrastructure" element={<ProtectedPortalRoute loginPath="/developer-control-center/login" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ShardingDrManagementPage /></ProtectedPortalRoute>} />
          <Route path="/admin/sharding" element={<ProtectedPortalRoute loginPath="/developer-control-center/login" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ShardingDrManagementPage /></ProtectedPortalRoute>} />
          <Route path="/admin/dr-failover" element={<ProtectedPortalRoute loginPath="/developer-control-center/login" allowedRoles={["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"]}><ShardingDrManagementPage /></ProtectedPortalRoute>} />

          {/* Universal Detail Routed View (Universal Page Navigation for all dashboards) */}
          <Route path="/details/:category/:id" element={<ProtectedPortalRoute loginPath="/login"><UniversalDetailPage /></ProtectedPortalRoute>} />
          <Route path="/details/:category" element={<ProtectedPortalRoute loginPath="/login"><UniversalDetailPage /></ProtectedPortalRoute>} />

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
      <TenantLocaleTranslatorController />
      <GBSVoiceAssistant />
    </BrowserRouter>
  );
}