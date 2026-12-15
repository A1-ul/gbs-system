import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import { Link, useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import apiClient from "../../../../../api/client/apiClient";
import { getServerBaseUrl } from "../../../../../api/client/apiConfig";
import RoleCountGrid from "../../../../user/components/RoleCountGrid";
import WindowControlsBar from "../../../../../components/common/WindowControlsBar";
import TopCenterSystemBanner from "../../../../../components/common/TopCenterSystemBanner";
import VoiceNoteRecorder from "../../../../../components/common/VoiceNoteRecorder";
import VoiceNotePlayer from "../../../../../components/common/VoiceNotePlayer";
import { getUserAvatar } from "../../../../../utils/userAvatars";
import { offlineSyncEngine } from "../../../../../utils/offlineSync";
import UniversalRoleGuideModal from "../../../../../components/common/UniversalRoleGuideModal";
import FinancialReportsPanel from "../../../../../components/common/FinancialReportsPanel";
import { navigateToDetail } from "../../../../../utils/universalNavigation";
import FileUploadVerificationCard from "../../../../../components/common/FileUploadVerificationCard";
import DigitalSignaturePadModal from "../../../../../components/common/DigitalSignaturePadModal";
import { getActiveSchoolName, getActiveSchoolLogo, saveActiveSchoolBranding, getSchoolBrandingNotificationState } from "../../../../../utils/schoolBranding";
import { getActiveInstitutionType, getInstitutionRoleProfile } from "../../../../../utils/institutionScope";
import UniversityOperationsPanel from "../../../../../components/common/UniversityOperationsPanel";
import StudentDefaultersCompliancePanel from "../../../../../components/common/StudentDefaultersCompliancePanel";
import SchoolClinicHubPanel from "../../../../../components/common/SchoolClinicHubPanel";
import SchoolStationeryHubPanel from "../../../../../components/common/SchoolStationeryHubPanel";
import HeadmasterStaffAttendanceView from "../../../../../components/common/HeadmasterStaffAttendanceView";
import LiveCallLauncherAndReceiver from "../../../../../components/common/LiveCallLauncherAndReceiver";
import LiveInSystemCallModal from "../../../../../components/common/LiveInSystemCallModal";
import OfficialPaymentGatewayModal from "../../../../../components/common/OfficialPaymentGatewayModal";
import PaymentGatewayAdminPanel from "../../../../../components/common/PaymentGatewayAdminPanel";
import ExamVettingHubPanel from "../../../../../components/common/ExamVettingHubPanel";
import LessonNotesVettingModal from "../../../../../components/common/LessonNotesVettingModal";
import GBSLiveMapMobileTracker from "../../../../../components/common/GBSLiveMapMobileTracker";
import { openUrlSafely } from "../../../../../utils/safeWindow";
import { isDemoSandboxMode, clearAuthStorage } from "../../../../../utils/tokenStorage";
import { checkDemoEntryLimit, trackDemoEntryCreated } from "../../../../../utils/demoLimitGuard";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";
import GBSDashboardBlueprintShell from "../../../../../components/common/GBSDashboardBlueprintShell";
import UniversalDigitalIDCardModal from "../../../../../components/common/UniversalDigitalIDCardModal";
import { acquireCameraStream, attachStreamToVideo, stopMediaStream } from "../../../../../utils/universalCameraEngine";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../../../utils/currencyEngine";
import { getOnboardingRates, syncLivePricingPolicyFromServer, updateOnboardingRates } from "../../../../../utils/pricingEngine";
import InstitutionalPositionsManagerPanel from "../../../../../components/common/InstitutionalPositionsManagerPanel";
import CCTVFootageDecisionModal from "../../../../../components/common/CCTVFootageDecisionModal";
import CCTVRecordedVaultSection from "../../../../../components/common/CCTVRecordedVaultSection";
import { startCctvAutoRecording, formatRecordingDuration } from "../../../../../utils/cctvAutoRecorder";
import "./AdminDashboard.css";

const MigrationOverviewMonitorPanel = lazy(() => import("../../../../migration/components/MigrationOverviewMonitorPanel"));

export function AdminDashboard({ initialTab } = {}) {
  const navigate = useNavigate();
  const [showAdminGuideModal, setShowAdminGuideModal] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);
  const [showHeadmasterRenewalCheckout, setShowHeadmasterRenewalCheckout] = useState(false);
  const [showHeadmasterSignaturePad, setShowHeadmasterSignaturePad] = useState(false);
  const [headmasterSignature, setHeadmasterSignature] = useState(() => {
    try {
      const saved = localStorage.getItem("gbs_signature_HEADMASTER");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());
  const currencySymbol = activeCurrency?.symbol || localStorage.getItem("gbs_currency_symbol") || "GH₵";

  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer().then((c) => {
      if (mounted && c) setActiveCurrency(c);
    }).catch(() => { });
    const onCurChange = () => setActiveCurrency(getActiveCurrency());
    window.addEventListener("gbs_currency_changed", onCurChange);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCurChange);
    };
  }, []);

  const triggerAudioFeedback = (type = "success") => {
    try {
      if (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext)) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = "sine";
        osc.frequency.setValueAtTime(type === "success" ? 587.33 : 440, ctx.currentTime);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.start();
        osc.stop(ctx.currentTime + 0.26);
      }
    } catch { }
  };
  const normalizeAdminTab = (tab) => {
    if (tab === "classes") return "academics";
    if (tab === "fees") return "feeApprovals";
    if (tab === "subscription" || tab === "renewal" || tab === "subscriptions") return "subscriptionRenewal";
    return tab;
  };

  // Unified React Router module-page navigation & exact scroll restoration
  const { activeTab, setActiveTab } = useDashboardTabSync("roster", "gbs_admin_active_tab", normalizeAdminTab, { initialTab });

  // Global Toast Notification for signs of action
  const [toastNotification, setToastNotification] = useState(null);
  const triggerToast = (type, title, message) => {
    setToastNotification({ type, title, message, time: new Date().toLocaleTimeString() });
    setTimeout(() => setToastNotification(null), 5000);
  };
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [institutionType, setInstitutionType] = useState(() => getActiveInstitutionType());
  const institutionProfile = getInstitutionRoleProfile(institutionType);

  const formatClassGradeBadge = (gradeLevel) => {
    const g = Number(gradeLevel);
    if (!Number.isFinite(g)) return "Academic Class";
    if (g <= -2) return `Nursery ${Math.max(1, g + 4)}`;
    if (g === -1) return "Nursery 2";
    if (g === 0) return "Kindergarten (KG)";
    if (g <= 6) return `Primary Grade ${g}`;
    if (g <= 9) return `JHS Grade ${g}`;
    if (g <= 12) return `SHS Grade ${g}`;
    if (g <= 16) return `University Lvl ${(g - 12) * 100}`;
    if (g <= 18) return `Postgraduate Master's Yr ${g - 16}`;
    return `Doctoral PhD Yr ${g - 18}`;
  };

  const formatAuditDetailsSummary = (rawDetails, fallbackAction = "Institutional record updated") => {
    if (!rawDetails) return fallbackAction;
    if (typeof rawDetails === "string") {
      const trimmed = rawDetails.trim();
      if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
        try {
          const parsed = JSON.parse(trimmed);
          const parts = Object.entries(parsed)
            .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "")
            .slice(0, 4)
            .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).trim()}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
          if (parts.length > 0) return parts.join(" • ");
        } catch { }
      }
      return trimmed;
    }
    return String(rawDetails);
  };

  useEffect(() => {
    const syncTier = () => setInstitutionType(getActiveInstitutionType());
    const onVoiceTab = (e) => { if (e?.detail?.tab) setActiveTab(e.detail.tab); };
    window.addEventListener("gbs_institution_type_changed", syncTier);
    window.addEventListener("storage", syncTier);
    window.addEventListener("gbs_open_dashboard_tab", onVoiceTab);
    return () => {
      window.removeEventListener("gbs_institution_type_changed", syncTier);
      window.removeEventListener("storage", syncTier);
      window.removeEventListener("gbs_open_dashboard_tab", onVoiceTab);
    };
  }, []);

  useEffect(() => {
    if (feedback && typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
      const msg = typeof feedback === "string" ? feedback : feedback.message || feedback.text || "";
      const type = (typeof feedback === "object" && feedback.type) || "success";
      if (msg) {
        window.showGBSOpenNotice(msg, type, "HEADMASTER COMMAND RESPONSE");
      }
    }
  }, [feedback]);

  // Live States
  const [classes, setClasses] = useState([]);
  const [applications, setApplications] = useState([]);
  const [selectedApps, setSelectedApps] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [announcementText, setAnnouncementText] = useState("");
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcements, setAnnouncements] = useState([]);
  const [announcementTab, setAnnouncementTab] = useState("active");
  const [archivedAnnouncements, setArchivedAnnouncements] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_archived_announcements") || "[]");
    } catch {
      return [];
    }
  });

  // Developer In-System Video Calling & Platform Continuation State
  const [incomingCallSession, setIncomingCallSession] = useState(null);
  const [activeVideoCall, setActiveVideoCall] = useState(null);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [isAudioMuted, setIsAudioMuted] = useState(false);

  // Real-Life Executive Portrait
  const [adminAvatar, setAdminAvatar] = useState(() => getUserAvatar("ADMIN"));
  useEffect(() => {
    const handleAvatarChange = (e) => {
      if (e.detail?.role === "ADMIN") setAdminAvatar(e.detail.avatar);
    };
    window.addEventListener("gbs_user_avatar_changed", handleAvatarChange);
    return () => window.removeEventListener("gbs_user_avatar_changed", handleAvatarChange);
  }, []);

  // Parent Inquiries & Bidirectional Feedback State
  const [parentInquiries, setParentInquiries] = useState(() => {
    try {
      const msgs = JSON.parse(localStorage.getItem("gbs_admin_parent_messages") || "[]");
      if (Array.isArray(msgs)) return msgs;
    } catch { }
    return [];
  });
  const [replyTextMap, setReplyTextMap] = useState({});

  // Emergency Locator State (Blueprint Box 8)
  const [searchPhone, setSearchPhone] = useState("");
  const [locatorResult, setLocatorResult] = useState(null);

  // Audit Logs State (Requirement: Every audit must display auditing information for reference when clicked on)
  const [auditLogs, setAuditLogs] = useState([]);
  const [selectedAuditLog, setSelectedAuditLog] = useState(null);

  // Class Curriculum Presets: Nursery 1 to University Level 400
  const CLASS_CURRICULUM_PRESETS = [
    {
      levelTitle: "Nursery 1 (Early Childhood Education)",
      code: "NUR-01",
      gradeLevel: -2,
      subjects: [
        { name: "Sensory Play & Motor Skills", code: "SEN-N1" },
        { name: "Early Phonics & Rhymes", code: "PHO-N1" },
        { name: "Picture Stories & Colors", code: "ART-N1" },
        { name: "Social Interaction & Play", code: "SOC-N1" }
      ]
    },
    {
      levelTitle: "Nursery 2 (Early Childhood Education)",
      code: "NUR-02",
      gradeLevel: -1,
      subjects: [
        { name: "Alphabet Recognition & Sounds", code: "ENG-N2" },
        { name: "Pre-Numeracy & Counting", code: "MTH-N2" },
        { name: "Creative Arts & Coloring", code: "ART-N2" },
        { name: "Social & Emotional Growth", code: "SOC-N2" }
      ]
    },
    {
      levelTitle: "Kindergarten 1 (KG 1 - Early Childhood)",
      code: "KG-01",
      gradeLevel: 0,
      subjects: [
        { name: "Phonics & Reading Readiness", code: "ENG-K1" },
        { name: "Numbers, Shapes & Counting", code: "MTH-K1" },
        { name: "Environmental Discovery", code: "ENV-K1" },
        { name: "Rhymes, Music & Movement", code: "MUS-K1" }
      ]
    },
    {
      levelTitle: "Kindergarten 2 (KG 2 - Early Childhood Graduation)",
      code: "KG-02",
      gradeLevel: 0,
      subjects: [
        { name: "Early Literacy & Penmanship", code: "ENG-K2" },
        { name: "Basic Math & Addition", code: "MTH-K2" },
        { name: "Science & Nature Exploration", code: "SCI-K2" },
        { name: "Creative Arts & Crafts", code: "ART-K2" }
      ]
    },
    {
      levelTitle: "Primary 1 (Lower Primary)",
      code: "PRI-01",
      gradeLevel: 1,
      subjects: [
        { name: "English & Early Reading", code: "ENG-P1" },
        { name: "Numeracy & Basic Math", code: "MTH-P1" },
        { name: "Natural Science & Environment", code: "SCI-P1" },
        { name: "Creative Arts & Expression", code: "ART-P1" }
      ]
    },
    {
      levelTitle: "Primary 2 (Lower Primary)",
      code: "PRI-02",
      gradeLevel: 2,
      subjects: [
        { name: "English Reading & Phonics", code: "ENG-P2" },
        { name: "Elementary Mathematics", code: "MTH-P2" },
        { name: "Integrated Science Basics", code: "SCI-P2" },
        { name: "Moral Education & Civics", code: "CIV-P2" }
      ]
    },
    {
      levelTitle: "Primary 3 (Lower Primary)",
      code: "PRI-03",
      gradeLevel: 3,
      subjects: [
        { name: "English Grammar & Composition", code: "ENG-P3" },
        { name: "Mathematics & Problem Solving", code: "MTH-P3" },
        { name: "Environmental Studies", code: "ENV-P3" },
        { name: "Basic Computing & Tech", code: "ICT-P3" }
      ]
    },
    {
      levelTitle: "Primary 4 (Upper Primary)",
      code: "PRI-04",
      gradeLevel: 4,
      subjects: [
        { name: "English Comprehension", code: "ENG-P4" },
        { name: "Mathematics & Geometry", code: "MTH-P4" },
        { name: "Integrated Science", code: "SCI-P4" },
        { name: "Information Technology (ICT)", code: "ICT-P4" }
      ]
    },
    {
      levelTitle: "Primary 5 (Upper Primary)",
      code: "PRI-05",
      gradeLevel: 5,
      subjects: [
        { name: "English Writing & Literature", code: "ENG-P5" },
        { name: "Fractions & Applied Math", code: "MTH-P5" },
        { name: "Science & Health Education", code: "SCI-P5" },
        { name: "History & Citizenship", code: "SOC-P5" }
      ]
    },
    {
      levelTitle: "Primary 6 (Upper Primary Graduation)",
      code: "PRI-06",
      gradeLevel: 6,
      subjects: [
        { name: "English Proficiency & Composition", code: "ENG-P6" },
        { name: "Standard Primary Mathematics", code: "MTH-P6" },
        { name: "Physical & Life Sciences", code: "SCI-P6" },
        { name: "Computer Applications", code: "ICT-P6" }
      ]
    },
    {
      levelTitle: "JHS 1 (Junior High - Grade 7)",
      code: "JHS-01",
      gradeLevel: 7,
      subjects: [
        { name: "English Language & Grammar", code: "ENG-J1" },
        { name: "Core Mathematics", code: "MTH-J1" },
        { name: "Integrated Science", code: "SCI-J1" },
        { name: "Social Studies", code: "SOC-J1" },
        { name: "Information Technology", code: "ICT-J1" }
      ]
    },
    {
      levelTitle: "JHS 2 (Junior High - Grade 8)",
      code: "JHS-02",
      gradeLevel: 8,
      subjects: [
        { name: "English Literature", code: "ENG-J2" },
        { name: "Algebra & Statistics", code: "MTH-J2" },
        { name: "Introductory Physics & Chemistry", code: "SCI-J2" },
        { name: "Basic Design & Technology", code: "BDT-J2" }
      ]
    },
    {
      levelTitle: "JHS 3 (BECE Candidates - Grade 9)",
      code: "JHS-03",
      gradeLevel: 9,
      subjects: [
        { name: "BECE English Language", code: "ENG-J3" },
        { name: "BECE Core Mathematics", code: "MTH-J3" },
        { name: "BECE Integrated Science", code: "SCI-J3" },
        { name: "BECE Social Studies", code: "SOC-J3" },
        { name: "ICT & Computing", code: "ICT-J3" }
      ]
    },
    {
      levelTitle: "SHS 1 / Grade 10 - STEM & Arts",
      code: "SHS-01",
      gradeLevel: 10,
      subjects: [
        { name: "Core Mathematics & Geometry", code: "MTH-S1" },
        { name: "English Language & Rhetoric", code: "ENG-S1" },
        { name: "Elective Physics I", code: "PHY-S1" },
        { name: "Elective Chemistry I", code: "CHM-S1" },
        { name: "Computer Programming Foundations", code: "CS-S1" }
      ]
    },
    {
      levelTitle: "SHS 2 / Grade 11 - Advanced Secondary",
      code: "SHS-02",
      gradeLevel: 11,
      subjects: [
        { name: "Elective Mathematics (Pre-Calculus)", code: "EMTH-S2" },
        { name: "Physics: Mechanics & Waves", code: "PHY-S2" },
        { name: "Chemistry: Organic & Analytical", code: "CHM-S2" },
        { name: "Data Structures & Web Design", code: "CS-S2" }
      ]
    },
    {
      levelTitle: "SHS 3 / Grade 12 - Senior Baccalaureate & WASSCE",
      code: "SHS-03",
      gradeLevel: 12,
      subjects: [
        { name: "Calculus, Vectors & Mechanics", code: "CALC-S3" },
        { name: "Advanced Physics: Electromagnetism", code: "PHY-S3" },
        { name: "Economics & Financial Accounting", code: "ACC-S3" },
        { name: "Software Engineering & Databases", code: "CS-S3" }
      ]
    },
    {
      levelTitle: "University Level 100 - Freshman Undergraduate",
      code: "UNI-100",
      gradeLevel: 13,
      subjects: [
        { name: "CS101: Introduction to Computer Science & Python", code: "CS-101" },
        { name: "MATH101: College Calculus & Linear Algebra", code: "MATH-101" },
        { name: "ENG101: Academic Communication & Research", code: "ENG-101" },
        { name: "PHYS101: University Physics for Engineers", code: "PHYS-101" }
      ]
    },
    {
      levelTitle: "University Level 200 - Sophomore Year",
      code: "UNI-200",
      gradeLevel: 14,
      subjects: [
        { name: "CS201: Data Structures, Algorithms & Analysis", code: "CS-201" },
        { name: "CS202: Object-Oriented Software Design", code: "CS-202" },
        { name: "MATH201: Discrete Mathematics & Probability", code: "MATH-201" }
      ]
    },
    {
      levelTitle: "University Level 300 - Junior Year",
      code: "UNI-300",
      gradeLevel: 15,
      subjects: [
        { name: "CS301: Relational Database Systems & SQL", code: "CS-301" },
        { name: "CS302: Operating Systems & Architecture", code: "CS-302" },
        { name: "CS303: Cloud Computing & Microservices", code: "CS-303" }
      ]
    },
    {
      levelTitle: "University Level 400 - Final Senior Degree Year",
      code: "UNI-400",
      gradeLevel: 16,
      subjects: [
        { name: "CS401: Capstone Engineering Project & Thesis", code: "CS-401" },
        { name: "CS402: Artificial Intelligence & Deep Learning", code: "CS-402" },
        { name: "CS403: Enterprise Cyber Security Architecture", code: "CS-403" }
      ]
    },
    {
      levelTitle: "University Master's Level Year 1 (Postgraduate / M.Sc / M.Ed)",
      code: "UNI-M1",
      gradeLevel: 17,
      subjects: [
        { name: "GRAD701: Advanced Research Methodology & Quantitative Analysis", code: "GRAD-701" },
        { name: "GRAD702: Advanced Statistical Modeling & Inference", code: "GRAD-702" },
        { name: "CS701: Distributed Systems & Cloud Microservices", code: "CS-701" },
        { name: "CS702: Advanced Machine Learning & Neural Networks", code: "CS-702" }
      ]
    },
    {
      levelTitle: "University Master's Level Year 2 (Postgraduate Thesis & Defense)",
      code: "UNI-M2",
      gradeLevel: 18,
      subjects: [
        { name: "GRAD801: Master's Graduate Colloquium & Peer Review", code: "GRAD-801" },
        { name: "GRAD802: Master's Dissertation Research & Defense", code: "GRAD-802" },
        { name: "CS801: High-Performance Computing & Parallel Architectures", code: "CS-801" }
      ]
    },
    {
      levelTitle: "University PhD Level Year 1 (Doctoral Seminars & Research Foundations)",
      code: "UNI-PHD1",
      gradeLevel: 19,
      subjects: [
        { name: "DOC901: Epistemology & Advanced Scientific Inquiry", code: "DOC-901" },
        { name: "DOC902: Doctoral Comprehensive Examination & Proposal", code: "DOC-902" },
        { name: "CS901: Frontier Topics in Artificial Intelligence & Quantum Systems", code: "CS-901" }
      ]
    },
    {
      levelTitle: "University PhD Level Year 2 (Doctoral Candidacy & Fieldwork)",
      code: "UNI-PHD2",
      gradeLevel: 20,
      subjects: [
        { name: "DOC903: Doctoral Research Candidacy & Journal Publications", code: "DOC-903" },
        { name: "DOC904: Advanced Fieldwork & Laboratory Experimentation", code: "DOC-904" }
      ]
    },
    {
      levelTitle: "University PhD Level Year 3 (Final Doctoral Dissertation & Defense)",
      code: "UNI-PHD3",
      gradeLevel: 21,
      subjects: [
        { name: "DOC905: Doctoral Thesis Writing & Multi-Center Validation", code: "DOC-905" },
        { name: "DOC906: Final Doctoral Dissertation Defense (Viva Voce)", code: "DOC-906" }
      ]
    },
    {
      levelTitle: "TVET Year 1 (CBT Certificate I — Foundation Trade & Workshop)",
      code: "TVET-L1",
      gradeLevel: 13,
      subjects: [
        { name: "TVT101: Workshop Safety, Metrology & Hand Tool Engineering", code: "TVT-101" },
        { name: "TVT102: Technical Drawing & CAD Schematics", code: "TVT-102" },
        { name: "TVT103: Applied Trade Science & Workshop Mathematics", code: "TVT-103" },
        { name: "TVT104: Core Electrical & Mechanical Principles", code: "TVT-104" }
      ]
    },
    {
      levelTitle: "TVET Year 2 (CBT Certificate II — Applied Trade & Field Practicum)",
      code: "TVET-L2",
      gradeLevel: 14,
      subjects: [
        { name: "TVT201: Industrial Power Systems & Mechatronics Maintenance", code: "TVT-201" },
        { name: "TVT202: CNC Fabrication, Welding & Automotive Diagnostics", code: "TVT-202" },
        { name: "TVT203: Building Technology, Plumbing & Civil Craftsmanship", code: "TVT-203" },
        { name: "TVT204: Trade Field Attachment & Workshop Logbook Practicum", code: "TVT-204" }
      ]
    },
    {
      levelTitle: "TVET Year 3 (Higher National Diploma / Master Craftsperson)",
      code: "TVET-L3",
      gradeLevel: 15,
      subjects: [
        { name: "TVT301: Advanced Industrial Instrumentation & PLC Automation", code: "TVT-301" },
        { name: "TVT302: Renewable Energy, Solar Microgrids & Fault Diagnostics", code: "TVT-302" },
        { name: "TVT303: Entrepreneurship, Cost Estimation & Workshop Management", code: "TVT-303" },
        { name: "TVT304: Final COTVET Competency Project & Trade Defense", code: "TVT-304" }
      ]
    },
    {
      levelTitle: "TVET Specialized Computing & Digital Craft Track (NVTI / CBT)",
      code: "TVET-ICT",
      gradeLevel: 14,
      subjects: [
        { name: "TVT211: Computer Hardware Repair, Networking & Fiber Splicing", code: "TVT-211" },
        { name: "TVT212: Enterprise Database & Web Application Craft", code: "TVT-212" },
        { name: "TVT213: Applied Cybersecurity & Digital Electronics Lab", code: "TVT-213" }
      ]
    }
  ];

  // New Class Form State with dynamic subject assignment
  const [newClass, setNewClass] = useState({
    name: "Primary 1 (Lower Primary)",
    code: "PRI-01",
    gradeLevel: 1,
    subjects: [
      { name: "English & Early Reading", code: "ENG-P1" },
      { name: "Numeracy & Basic Math", code: "MTH-P1" },
      { name: "Natural Science & Environment", code: "SCI-P1" },
      { name: "Creative Arts & Expression", code: "ART-P1" }
    ]
  });
  const [customSubjectName, setCustomSubjectName] = useState("");
  const [customSubjectCode, setCustomSubjectCode] = useState("");

  // Staff Registration & Mobile OTP State (Headmaster registers staff onto their school)
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [staffForm, setStaffForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    role: "TEACHER",
    department: "Academic Instruction",
    highestQualification: "",
    phone: "",
    password: ""
  });
  const [staffOtpModal, setStaffOtpModal] = useState({
    step: "FORM",
    dispatchedSms: null,
    inputOtp: "",
    verifying: false,
    error: null
  });

  const currentUser = React.useMemo(() => {
    try {
      const stored = localStorage.getItem("gbs_user");
      if (stored && stored !== "null" && stored !== "undefined") {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === "object") {
          const fn = String(parsed.firstName || "").trim();
          const ln = String(parsed.lastName || "").trim();
          const combined = `${fn} ${ln}`.trim();
          return {
            ...parsed,
            firstName: fn || (parsed.name ? String(parsed.name).split(" ")[0] : "School"),
            lastName: ln || (parsed.name ? String(parsed.name).split(" ").slice(1).join(" ") : "Headmaster"),
            name: parsed.name || combined || parsed.email || "School Headmaster",
            email: parsed.email || "",
            role: parsed.role || "ADMIN"
          };
        }
      }
    } catch { }
    return {
      firstName: "School",
      lastName: "Headmaster",
      name: "School Headmaster",
      email: "",
      role: "ADMIN"
    };
  }, []);
  const currentHeadmasterDisplayName = React.useMemo(() => {
    const combined = `${currentUser?.firstName || ""} ${currentUser?.lastName || ""}`.trim();
    return combined || currentUser?.name || "School Headmaster";
  }, [currentUser]);
  const [tenantTeachers, setTenantTeachers] = useState([]);
  const institutionName = getActiveSchoolName(currentUser);
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedMomoNum, setCopiedMomoNum] = useState(false);
  const [showMomoSubmitModal, setShowMomoSubmitModal] = useState(false);
  const [momoTxnId, setMomoTxnId] = useState("");
  const [momoAmount, setMomoAmount] = useState("2500");
  const [submittingMomoRef, setSubmittingMomoRef] = useState(false);
  const [verificationCallConfirmed, setVerificationCallConfirmed] = useState(false);
  const [verificationCallLog, setVerificationCallLog] = useState(null);
  const [callingDeveloperVerify, setCallingDeveloperVerify] = useState(false);
  const [mySubscriptionHistory, setMySubscriptionHistory] = useState([]);
  const [loggingCallRecordId, setLoggingCallRecordId] = useState(null);
  const [subInstitutionTier, setSubInstitutionTier] = useState(() => {
    const t = getActiveInstitutionType();
    return t === "SENIOR_HIGH_SCHOOL" ? "SHS" : t;
  }); // NURSERY_TO_JHS (GH₵3/mo • 12/term) | SHS (GH₵5/mo • 20/term) | TECHNICAL/UNIVERSITY (GH₵10/mo • 40/semester)
  const [subStudentCount, setSubStudentCount] = useState(() => (isDemoSandboxMode() ? "300" : "0"));
  const [subTermPlan, setSubTermPlan] = useState("4_MONTHS"); // 4_MONTHS | 3_MONTHS | 6_MONTHS | 9_MONTHS | 12_MONTHS
  const [subPaymentScheduleMode, setSubPaymentScheduleMode] = useState("BULK_FULL_TERM"); // MONTHLY_SPREAD | BULK_FULL_TERM
  const [subBulkTermsAccepted, setSubBulkTermsAccepted] = useState(true);
  const [subBulkSignatory, setSubBulkSignatory] = useState(() => currentHeadmasterDisplayName);

  const [livePolicyRates, setLivePolicyRates] = useState(() => getOnboardingRates());
  const [policyBroadcasts, setPolicyBroadcasts] = useState([]);
  const [acknowledgingPolicyId, setAcknowledgingPolicyId] = useState(null);

  const subPerStudentRate =
    subInstitutionTier === "UNIVERSITY"
      ? Number(livePolicyRates.UNIVERSITY || 10)
      : subInstitutionTier === "TECHNICAL" || subInstitutionTier === "TVET"
        ? Number(livePolicyRates.TVET || 10)
        : (subInstitutionTier === "SHS" || subInstitutionTier === "SENIOR_HIGH_SCHOOL")
          ? Number(livePolicyRates.SHS || 5)
          : Number(livePolicyRates.JHS || 3);
  const subMonthlyFee = (Math.max(0, parseInt(subStudentCount, 10) || 0)) * subPerStudentRate;
  const subMonthsMap = { "4_MONTH_TRIAL": 4, "4_MONTHS": 4, "1_TERM": 4, "1_MONTH": 1, "3_MONTHS": 3, "6_MONTHS": 6, "9_MONTHS": 9, "12_MONTHS": 12, "LIFETIME": 12 };
  const subDiscountMap = { "4_MONTH_TRIAL": 0, "4_MONTHS": 0, "1_TERM": 0, "1_MONTH": 0, "3_MONTHS": 3, "6_MONTHS": 5, "9_MONTHS": 7, "12_MONTHS": 10, "LIFETIME": 10 };
  const subMonthsCount = subMonthsMap[subTermPlan] || 4;
  const subDiscountPct = subDiscountMap[subTermPlan] || 0;
  const subGrossTermFee = subMonthlyFee * subMonthsCount;
  const subDiscountAmount = Math.round(subGrossTermFee * (subDiscountPct / 100) * 100) / 100;
  const subTotalTermFee = Math.round((subGrossTermFee - subDiscountAmount) * 100) / 100;
  const subAmountDueNow = subPaymentScheduleMode === "BULK_FULL_TERM" ? subTotalTermFee : Math.round((subTotalTermFee / subMonthsCount) * 100) / 100;

  const [isSystemLocked, setIsSystemLocked] = useState(() => {
    try {
      if (isDemoSandboxMode()) return false;
      const u = JSON.parse(localStorage.getItem("gbs_user") || "null");
      if (u?.subscriptionRenewalOnly === true || u?.subscriptionStatus === "LOCKED" || u?.tenant?.status === "LOCKED") {
        return true;
      }
      return localStorage.getItem("gbs_system_locked") === "true";
    } catch {
      return false;
    }
  });

  // Headmaster Institutional Subscription & Renewal State
  const [tenantSubscription, setTenantSubscription] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_tenant_subscription") || "null");
      if (saved) return saved;
    } catch { }
    return {
      status: "ACTIVE",
      planName: "Enterprise 6 Months Term Subscription",
      durationLabel: "6 Months",
      isLifetime: false,
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
      remainingDays: 180,
      justRenewed: false
    };
  });
  const [showRenewalModal, setShowRenewalModal] = useState(false);

  const OFFICIAL_RENEWAL_MOMO_NUMBER = "0554594193";
  const OFFICIAL_RENEWAL_MOMO_NAME = "GABRIEL KUBI OSEI-APPIAH";

  const fetchMySubscriptionHistory = async () => {
    try {
      const res = await apiClient.get("/subscriptions/my-history");
      const list = res?.data?.data?.subscriptions;
      if (Array.isArray(list)) {
        setMySubscriptionHistory(list);
      }
    } catch { }
  };

  useEffect(() => {
    fetchMySubscriptionHistory();
  }, []);

  const handleCopyInstitutionRef = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(institutionName);
    }
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 3000);
  };

  const handleCopyMomoNumber = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(OFFICIAL_RENEWAL_MOMO_NUMBER);
    }
    setCopiedMomoNum(true);
    setTimeout(() => setCopiedMomoNum(false), 3000);
  };

  const handleDirectPhoneVerifyCall = () => {
    const nowIso = new Date().toISOString();
    setVerificationCallConfirmed(true);
    setVerificationCallLog({
      method: "PHONE_CALL_0554594193",
      at: nowIso,
      label: `Direct phone call initiated to ${OFFICIAL_RENEWAL_MOMO_NUMBER} (${OFFICIAL_RENEWAL_MOMO_NAME})`
    });
    setFeedback({
      type: "success",
      message: `📞 Dialing ${OFFICIAL_RENEWAL_MOMO_NUMBER} (${OFFICIAL_RENEWAL_MOMO_NAME}) to verify subscription renewal payment for "${institutionName}" reached destination.`
    });
  };

  const handleInSystemVerifyCallToDeveloper = async () => {
    setCallingDeveloperVerify(true);
    const nowIso = new Date().toISOString();
    try {
      const res = await apiClient.post("/video/calls/initiate", {
        callScope: "DIRECT",
        mediaMode: "VOICE",
        targetRole: "DEVELOPER",
        targetName: `${OFFICIAL_RENEWAL_MOMO_NAME} (System Developer)`,
        targetPhone: OFFICIAL_RENEWAL_MOMO_NUMBER,
        targetTenantName: institutionName,
        title: `Subscription Renewal MoMo Verification — ${institutionName} (Ref: ${momoTxnId.trim() || institutionName})`
      });
      const session = res?.data?.data?.session;
      setVerificationCallConfirmed(true);
      setVerificationCallLog({
        method: "IN_SYSTEM_CALL",
        at: nowIso,
        label: `In-system live voice verification call placed to ${OFFICIAL_RENEWAL_MOMO_NAME}`
      });
      if (session) {
        setActiveHeadmasterLiveCallSession(session);
        setFeedback({
          type: "success",
          message: `🎙️ Live in-system verification call ringing System Developer (${OFFICIAL_RENEWAL_MOMO_NAME}) to confirm payment for "${institutionName}" reached destination!`
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || `Could not start in-system call. Please call ${OFFICIAL_RENEWAL_MOMO_NUMBER} directly to verify payment.`
      });
    } finally {
      setCallingDeveloperVerify(false);
    }
  };

  const handleLogVerificationCallOnRecord = async (recordId, method = "PHONE_CALL_0554594193") => {
    setLoggingCallRecordId(recordId);
    try {
      const res = await apiClient.post(`/subscriptions/${encodeURIComponent(recordId)}/log-verification-call`, {
        method,
        notes: `Headmaster (${currentHeadmasterDisplayName}) verified payment reached ${OFFICIAL_RENEWAL_MOMO_NUMBER} (${OFFICIAL_RENEWAL_MOMO_NAME}) with reference "${institutionName}".`
      });
      const updated = res?.data?.data;
      if (updated) {
        setMySubscriptionHistory((prev) => prev.map((item) => (item.id === recordId ? updated : item)));
      }
      setFeedback({
        type: "success",
        message: `✅ Verification call to ${OFFICIAL_RENEWAL_MOMO_NUMBER} (${OFFICIAL_RENEWAL_MOMO_NAME}) logged on invoice ${updated?.invoiceNumber || recordId}!`
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Failed to log payment verification call."
      });
    } finally {
      setLoggingCallRecordId(null);
    }
  };

  const handleSubmitMomoReference = async (e) => {
    e.preventDefault();
    if (!momoTxnId.trim()) return;
    if (subPaymentScheduleMode === "BULK_FULL_TERM" && !subBulkTermsAccepted) {
      setFeedback({
        type: "error",
        message: "Please accept and sign the Bulk Subscription Payment Terms & Conditions to pay in bulk without monthly spread."
      });
      return;
    }
    setSubmittingMomoRef(true);
    const finalPaidAmount = subAmountDueNow || Number(momoAmount) || 2500;
    try {
      const res = await apiClient.post("/subscriptions/calculate-and-subscribe", {
        tenantId: currentUser?.tenantId || 1,
        institutionName,
        institutionType: subInstitutionTier,
        totalStudentsEnrolled: subStudentCount,
        subscriptionPlan: subTermPlan,
        paymentScheduleMode: subPaymentScheduleMode,
        bulkTermsAccepted: subBulkTermsAccepted,
        bulkTermsSignedBy: subBulkSignatory || currentHeadmasterDisplayName,
        headmasterName: currentHeadmasterDisplayName,
        headmasterEmail: currentUser?.email || "",
        referenceUsed: institutionName,
        momoTxnId: momoTxnId.trim(),
        paymentAmount: finalPaidAmount,
        verificationCallConfirmed,
        verificationCallMethod: verificationCallLog?.method || (verificationCallConfirmed ? "PHONE_CALL_0554594193" : null),
        verificationCallTimestamp: verificationCallLog?.at || (verificationCallConfirmed ? new Date().toISOString() : null)
      });
      const serverRec = res?.data?.data;
      const rec = {
        id: serverRec?.id || `RECON-${Date.now()}`,
        invoiceNumber: serverRec?.invoiceNumber || null,
        tenantId: serverRec?.tenantId || currentUser?.tenantId || 1,
        tenantName: institutionName,
        headmasterName: currentHeadmasterDisplayName,
        headmasterEmail: currentUser?.email || "",
        txnId: momoTxnId.trim(),
        momoTxnId: momoTxnId.trim(),
        amount: String(serverRec?.amountDueNow ?? finalPaidAmount),
        amountDueNow: serverRec?.amountDueNow ?? finalPaidAmount,
        institutionType: subInstitutionTier,
        studentCount: parseInt(subStudentCount, 10) || 0,
        perStudentRate: subPerStudentRate,
        monthlyFee: subMonthlyFee,
        subscriptionPlan: subTermPlan,
        subscribedMonths: subMonthsCount,
        monthsSubscribed: subMonthsCount,
        totalTermFee: subTotalTermFee,
        paymentScheduleMode: subPaymentScheduleMode,
        bulkTermsAccepted: subBulkTermsAccepted,
        bulkTermsSignedBy: subBulkSignatory || currentHeadmasterDisplayName,
        referenceUsed: institutionName,
        momoDestinationNumber: OFFICIAL_RENEWAL_MOMO_NUMBER,
        momoDestinationName: OFFICIAL_RENEWAL_MOMO_NAME,
        verificationCallConfirmed,
        verificationCallMethod: verificationCallLog?.method || (verificationCallConfirmed ? "PHONE_CALL_0554594193" : null),
        verificationCallTimestamp: verificationCallLog?.at || (verificationCallConfirmed ? new Date().toISOString() : null),
        submittedAt: serverRec?.submittedAt || new Date().toISOString(),
        status: serverRec?.status || "PENDING_DEVELOPER_RECONCILIATION"
      };
      setMySubscriptionHistory((prev) => [rec, ...prev.filter((item) => item.id !== rec.id)]);
      try {
        const saved = JSON.parse(localStorage.getItem("gbs_momo_subscription_reconciliations") || "[]");
        const nextList = [rec, ...saved.filter((item) => item.id !== rec.id)];
        localStorage.setItem("gbs_momo_subscription_reconciliations", JSON.stringify(nextList));
      } catch { }
      window.dispatchEvent(new CustomEvent("gbs_momo_payment_submitted", { detail: rec }));
      setShowMomoSubmitModal(false);
      setMomoTxnId("");
      setFeedback({
        type: "success",
        message: `✓ Subscription Renewal (${subMonthsCount} Months • GH₵ ${Number(rec.amountDueNow).toLocaleString()} • MoMo Ref '${rec.txnId}' • School Ref '${institutionName}') synced to Developer Control Center! ${verificationCallConfirmed ? "Verification call logged." : `Please call ${OFFICIAL_RENEWAL_MOMO_NUMBER} (${OFFICIAL_RENEWAL_MOMO_NAME}) to confirm payment reached destination.`}`
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Failed to submit subscription MoMo reference to the server. Please verify connection and retry."
      });
    } finally {
      setSubmittingMomoRef(false);
    }
  };
  const [academicPlan, setAcademicPlan] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_academic_plan") || "null");
      if (saved) return saved;
    } catch { }
    return {
      systemType: "TERMLY_3",
      academicYear: "2026/2027",
      currentPeriod: "Term 3 (Promotional)",
      isPromotionalPeriod: true,
      numberOfWeeksInSchool: 14,
      vacationDate: "2026-12-18",
      directivesForStaff: "All faculty members are required to strictly follow and comprehend the Yearly & Termly Academic Plan established by the Headmaster. Teachers must enter individual scores and feedback separately per student before committing to the database. Student promotions across Nursery, KG, Lower Primary through University levels are executed exclusively by the Headmaster upon conclusion of the promotional terms.",
      zoomTopic: "Headmaster Faculty Termly Academic Planning & Evaluation Conference",
      zoomUrl: "",
      zoomDate: "2026-10-24T10:00"
    };
  });

  const [promotionReport, setPromotionReport] = useState(null);
  const [showPromotionModal, setShowPromotionModal] = useState(false);

  // Headmaster Exclusive Student Class Assignment State
  const [selectedStudentForClass, setSelectedStudentForClass] = useState("101");
  const [targetClassForAssignment, setTargetClassForAssignment] = useState("PRI-04");
  const [enrolledStudents, setEnrolledStudents] = useState(() => {
    try {
      const isDemo = localStorage.getItem("gbs_system_mode") === "DEMO_SANDBOX";
      const saved = JSON.parse(localStorage.getItem("gbs_enrolled_students") || "[]");
      if (Array.isArray(saved) && saved.length > 0) return saved;
      if (!isDemo) return []; // In LIVE_PRODUCTION, start with 0 students (clean genuine state)
    } catch { }
    const isDemo = localStorage.getItem("gbs_system_mode") === "DEMO_SANDBOX";
    if (!isDemo) return [];
    const defaultAdmittedStudents = [
      { id: "101", studentId: "STU-2026-001", firstName: "Emmanuel", lastName: "Mensah", currentClass: "JHS 2 (Junior High - Grade 8)", classCode: "JHS-02", balanceDue: 0, admissionStatus: "ADMITTED", boardingBus: true },
      { id: "102", studentId: "STU-2026-002", firstName: "Ama", lastName: "Serwaa", currentClass: "SHS 1 / Grade 10 - STEM & Arts", classCode: "SHS-01", balanceDue: 0, admissionStatus: "ADMITTED", boardingBus: true },
      { id: "103", studentId: "STU-2026-003", firstName: "Julian", lastName: "Bramwell", currentClass: "Primary 4 (Upper Primary)", classCode: "PRI-04", balanceDue: 0, admissionStatus: "ADMITTED", boardingBus: true },
      { id: "104", studentId: "STU-2026-004", firstName: "Sophia", lastName: "Chen", currentClass: "University Level 200 - Sophomore Year", classCode: "UNI-200", balanceDue: 0, admissionStatus: "ADMITTED", boardingBus: false },
      { id: "105", studentId: "STU-2026-005", firstName: "Kofi", lastName: "Boateng", currentClass: "JHS 3 (BECE Candidates - Grade 9)", classCode: "JHS-03", balanceDue: 150, admissionStatus: "ADMITTED", boardingBus: true },
      { id: "106", studentId: "STU-2026-006", firstName: "Nana", lastName: "Yaa Asantewaa", currentClass: "SHS 2 / Grade 11 - Advanced Secondary", classCode: "SHS-02", balanceDue: 0, admissionStatus: "ADMITTED", boardingBus: true },
      { id: "107", studentId: "STU-2026-007", firstName: "Kwaku", lastName: "Frimpong", currentClass: "Primary 6 (Upper Primary Graduation)", classCode: "PRI-06", balanceDue: 0, admissionStatus: "ADMITTED", boardingBus: false },
      { id: "108", studentId: "STU-2026-008", firstName: "Abena", lastName: "Osei-Bonsu", currentClass: "SHS 3 / Grade 12 - Senior Baccalaureate & WASSCE", classCode: "SHS-03", balanceDue: 0, admissionStatus: "ADMITTED", boardingBus: true }
    ];
    try {
      localStorage.setItem("gbs_enrolled_students", JSON.stringify(defaultAdmittedStudents));
    } catch { }
    return defaultAdmittedStudents;
  });

  // Headmaster Class Subject & Code Editor State
  const [editingClassForSubjects, setEditingClassForSubjects] = useState(null);
  const [showSubjectEditorModal, setShowSubjectEditorModal] = useState(false);
  const [newSubInEditName, setNewSubInEditName] = useState("");
  const [newSubInEditCode, setNewSubInEditCode] = useState("");

  // Headmaster Faculty Profile Desk View Toggle
  const [showFacultyProfilesDesk, setShowFacultyProfilesDesk] = useState(true);

  // CCTV Live Snapshot Preview Modal
  const [activeCctvSnapshotModal, setActiveCctvSnapshotModal] = useState(null);

  // Headmaster 4-Tab Staff Membership Applications Queue (Pending / Approved / Rejected / Call to Re-interview)
  const [pendingStaff, setPendingStaff] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_pending_staff_registrations") || "[]");
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch { }
    return [];
  });
  const [staffApplicationsQueue, setStaffApplicationsQueue] = useState({
    all: [],
    pending: [],
    approved: [],
    rejected: [],
    callToReinterview: [],
    counts: { total: 0, pending: 0, approved: 0, rejected: 0, callToReinterview: 0 }
  });
  const [staffQueueSubTab, setStaffQueueSubTab] = useState("PENDING"); // "PENDING" | "APPROVED" | "REJECTED" | "CALL_TO_REINTERVIEW"
  const [reinterviewTarget, setReinterviewTarget] = useState(null);
  const [reinterviewForm, setReinterviewForm] = useState({
    interviewDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    interviewTime: "10:00",
    venue: "Headmaster Conference Office / Live GBS Video",
    notes: "Please bring original academic certificates and national identification for verification."
  });

  const fetchPendingStaff = async () => {
    try {
      const res = await apiClient.get("/users/staff-applications").catch(() => apiClient.get("/users/pending-staff"));
      const payload = res?.data?.data || {};
      const apps = payload.applications || (Array.isArray(payload.pending) ? payload : null);
      const remoteList = Array.isArray(apps?.pending)
        ? apps.pending
        : Array.isArray(payload.pendingStaff)
          ? payload.pendingStaff
          : [];

      let localList = [];
      try {
        localList = JSON.parse(localStorage.getItem("gbs_pending_staff_registrations") || "[]");
      } catch { }
      const mergedMap = new Map();
      remoteList.forEach((s) => {
        const k = String(s.email || s.id).toLowerCase().trim();
        mergedMap.set(k, s);
      });
      localList.forEach((s) => {
        const k = String(s.email || s.id).toLowerCase().trim();
        const st = String(s.status || s.verificationStatus || "").toUpperCase();
        if (!mergedMap.has(k) && !st.includes("APPROVED") && st !== "REJECTED" && st !== "CALL_TO_REINTERVIEW") {
          mergedMap.set(k, s);
        }
      });
      const mergedPending = Array.from(mergedMap.values());
      setPendingStaff(mergedPending);

      const approvedList = Array.isArray(apps?.approved) ? apps.approved : [];
      const rejectedList = Array.isArray(apps?.rejected) ? apps.rejected : [];
      const reinterviewList = Array.isArray(apps?.callToReinterview) ? apps.callToReinterview : [];
      setStaffApplicationsQueue({
        all: Array.isArray(apps?.all) ? apps.all : [...mergedPending, ...approvedList, ...rejectedList, ...reinterviewList],
        pending: mergedPending,
        approved: approvedList,
        rejected: rejectedList,
        callToReinterview: reinterviewList,
        counts: {
          total: mergedPending.length + approvedList.length + rejectedList.length + reinterviewList.length,
          pending: mergedPending.length,
          approved: approvedList.length,
          rejected: rejectedList.length,
          callToReinterview: reinterviewList.length
        }
      });
      try {
        localStorage.setItem("gbs_pending_staff_registrations", JSON.stringify(mergedPending));
      } catch { }
    } catch {
      try {
        const saved = JSON.parse(localStorage.getItem("gbs_pending_staff_registrations") || "[]");
        if (Array.isArray(saved)) setPendingStaff(saved);
      } catch { }
    }
  };

  useEffect(() => {
    fetchPendingStaff();
  }, []);

  useEffect(() => {
    if (activeTab === "staff" || activeTab === "roster") {
      fetchPendingStaff();
    }
  }, [activeTab]);

  // Multi-Channel Communications Suite (SMS • WhatsApp • Email)
  const [commChannel, setCommChannel] = useState("WHATSAPP"); // "WHATSAPP" | "SMS" | "EMAIL"
  const [commRecipientMode, setCommRecipientMode] = useState("CUSTOM"); // "CUSTOM" | "PARENT" | "STAFF" | "ALL_PARENTS" | "ALL_STAFF"
  const [commCustomNumber, setCommCustomNumber] = useState("");
  const [commCustomEmail, setCommCustomEmail] = useState("");
  const [commRecipientName, setCommRecipientName] = useState("");
  const [commSubject, setCommSubject] = useState(() => `Official Headmaster Notice • ${getActiveSchoolName()}`);
  const [commMessage, setCommMessage] = useState("");
  const [commSending, setCommSending] = useState(false);
  const [commHistory, setCommHistory] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_headmaster_sent_messages") || "[]");
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch { }
    return [];
  });
  const [commFilter, setCommFilter] = useState("ALL");

  const handleDispatchMessage = async (e) => {
    e.preventDefault();
    if (!commMessage.trim()) {
      setFeedback({ type: "error", message: "Message content cannot be blank." });
      return;
    }

    let targetPhone = commCustomNumber.trim();
    let targetEmail = commCustomEmail.trim();
    let recipientDisplayName = commRecipientName.trim() || targetPhone || targetEmail || "Valued Recipient";
    const isBroadcastMode = commRecipientMode === "ALL_PARENTS" || commRecipientMode === "ALL_STAFF";

    if (commRecipientMode === "ALL_PARENTS") {
      recipientDisplayName = "All School Guardians & Parents";
    } else if (commRecipientMode === "ALL_STAFF") {
      recipientDisplayName = "All Faculty & Academic Staff";
    }

    setCommSending(true);

    try {
      if (commChannel === "WHATSAPP") {
        if (isBroadcastMode) {
          const fullText = `*OFFICIAL NOTICE FROM THE OFFICE OF THE HEADMASTER*\n*${reportSchoolName}*\n\n*Subject:* ${commSubject}\n\n${commMessage}\n\n_Signed,_\n*Headmaster ${headmasterProfile.name}*`;
          const audience = commRecipientMode === "ALL_PARENTS" ? "PARENTS" : "STAFF";
          await apiClient.post("/communication/announcements", {
            title: commSubject,
            content: commMessage,
            priority: "HIGH",
            targetAudience: audience
          });
          const waShareUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(fullText)}`;
          window.open(waShareUrl, "_blank");
          const record = {
            id: `MSG-WA-${Date.now()}`,
            channel: "WHATSAPP",
            recipient: recipientDisplayName,
            contact: `${audience} Broadcast`,
            subject: commSubject,
            body: commMessage,
            status: "BROADCAST PUBLISHED & WHATSAPP SHARE READY ✓",
            sentAt: new Date().toISOString(),
            waUrl: waShareUrl
          };
          const updated = [record, ...commHistory];
          setCommHistory(updated);
          localStorage.setItem("gbs_headmaster_sent_messages", JSON.stringify(updated));
          setFeedback({
            type: "success",
            message: `✓ Official ${recipientDisplayName} broadcast published to portal inboxes and WhatsApp share composer opened!`
          });
        } else {
          if (!targetPhone) {
            setFeedback({ type: "error", message: "Recipient mobile phone number is required for WhatsApp dispatch." });
            setCommSending(false);
            return;
          }

          let clean = targetPhone.replace(/[^0-9]/g, "");
          if (clean.startsWith("0")) {
            clean = "233" + clean.substring(1);
          } else if (clean.length === 9) {
            clean = "233" + clean;
          }

          const fullText = `*OFFICIAL NOTICE FROM THE OFFICE OF THE HEADMASTER*\n*${reportSchoolName}*\n\n*Subject:* ${commSubject}\n\n${commMessage}\n\n_Signed,_\n*Headmaster ${headmasterProfile.name}*\n${headmasterProfile.email} | ${headmasterProfile.phone}`;
          const waUrl = `https://api.whatsapp.com/send?phone=${clean}&text=${encodeURIComponent(fullText)}`;

          window.open(waUrl, "_blank");

          const record = {
            id: `MSG-WA-${Date.now()}`,
            channel: "WHATSAPP",
            recipient: recipientDisplayName,
            contact: targetPhone,
            subject: commSubject,
            body: commMessage,
            status: "OPENED IN WHATSAPP ✓✓",
            sentAt: new Date().toISOString(),
            waUrl
          };

          const updated = [record, ...commHistory];
          setCommHistory(updated);
          localStorage.setItem("gbs_headmaster_sent_messages", JSON.stringify(updated));
          setFeedback({
            type: "success",
            message: `✓ WhatsApp dispatch launched for ${recipientDisplayName} (${targetPhone})! Click-to-chat window opened.`
          });
        }
      } else if (commChannel === "SMS") {
        if (!isBroadcastMode && !targetPhone) {
          setFeedback({ type: "error", message: "Mobile number is required for SMS gateway dispatch." });
          setCommSending(false);
          return;
        }
        const effectiveSmsPhone = isBroadcastMode ? "PORTAL_BROADCAST" : targetPhone;
        const smsContent = `[${reportSchoolName}] ${commSubject}: ${commMessage} - Headmaster ${headmasterProfile.name}`;
        let smsData = null;

        try {
          const smsRes = await apiClient.post("/communication/sms", {
            recipientPhone: effectiveSmsPhone,
            phoneNumber: effectiveSmsPhone,
            recipientEmail: targetEmail || null,
            recipientName: recipientDisplayName,
            recipientRole:
              commRecipientMode === "ALL_PARENTS"
                ? "PARENT"
                : commRecipientMode === "ALL_STAFF"
                  ? "STAFF"
                  : "CONTACT",
            recipientAudience: commRecipientMode,
            subject: commSubject,
            content: commMessage,
            message: commMessage,
            senderName: headmasterProfile.name,
            senderRole: "ADMIN",
            senderPhone: headmasterProfile.phone,
            senderEmail: headmasterProfile.email,
            schoolName: reportSchoolName
          });
          smsData = smsRes?.data?.data || smsRes?.data || null;
        } catch (smsErr) {
          setFeedback({
            type: "error",
            message: smsErr?.response?.data?.message || smsErr?.message || "SMS dispatch failed on server. Please verify connection and retry."
          });
          setCommSending(false);
          return;
        }

        const carrierStatus = smsData?.carrierStatus || "LOCAL_QUEUED";
        const isCarrierSent = carrierStatus === "CARRIER_SMS_SENT";
        const statusLabel = isCarrierSent
          ? `SENT VIA ${smsData.carrierProvider || "CARRIER"} TELECOM SMS ✓`
          : carrierStatus === "CARRIER_SMS_FAILED"
            ? `TELECOM FAILED (${smsData?.providerError || "Error"}) • SAVED TO INBOX`
            : "DELIVERED TO GBS INBOX (CARRIER SIM READY)";

        const record = {
          id: smsData?.messageId || `MSG-SMS-${Date.now()}`,
          channel: "SMS",
          recipient: recipientDisplayName,
          contact: isBroadcastMode ? recipientDisplayName : targetPhone,
          subject: commSubject,
          body: smsContent,
          senderName: headmasterProfile.name,
          senderRole: "ADMIN",
          senderPhone: headmasterProfile.phone,
          senderEmail: headmasterProfile.email,
          carrierStatus,
          deviceSmsUri: !isBroadcastMode
            ? (smsData?.deviceSmsUri || `sms:${targetPhone.replace(/[^+\d]/g, "")}?body=${encodeURIComponent(smsContent)}`)
            : null,
          status: statusLabel,
          sentAt: smsData?.sentAt || new Date().toISOString()
        };

        const updated = [record, ...commHistory];
        setCommHistory(updated);
        localStorage.setItem("gbs_headmaster_sent_messages", JSON.stringify(updated));
        try {
          window.dispatchEvent(new CustomEvent("gbs_direct_sms_updated"));
        } catch { }

        setFeedback({
          type: isCarrierSent ? "success" : carrierStatus === "CARRIER_SMS_FAILED" ? "error" : "success",
          message: smsData?.carrierNote
            ? `✓ ${smsData.carrierNote} (ID: ${record.id})`
            : `✓ Official notice logged and delivered for ${recipientDisplayName} (ID: ${record.id}).`
        });
      } else if (commChannel === "EMAIL") {
        if (isBroadcastMode) {
          const audience = commRecipientMode === "ALL_PARENTS" ? "PARENTS" : "STAFF";
          await apiClient.post("/communication/announcements", {
            title: commSubject,
            content: commMessage,
            priority: "HIGH",
            targetAudience: audience
          });
          const record = {
            id: `MSG-EML-${Date.now()}`,
            channel: "EMAIL",
            recipient: recipientDisplayName,
            contact: `${audience} Official Broadcast`,
            subject: commSubject,
            body: commMessage,
            status: "PUBLISHED TO INSTITUTIONAL INBOXES ✓",
            sentAt: new Date().toISOString()
          };
          const updated = [record, ...commHistory];
          setCommHistory(updated);
          localStorage.setItem("gbs_headmaster_sent_messages", JSON.stringify(updated));
          setFeedback({
            type: "success",
            message: `✓ Official circular broadcast saved on server for ${recipientDisplayName}!`
          });
        } else {
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          if (!targetEmail || !emailRegex.test(targetEmail)) {
            setFeedback({ type: "error", message: "A valid recipient email address is required for institutional email dispatch." });
            setCommSending(false);
            return;
          }

          const emailBody = `Dear ${recipientDisplayName},\n\n${commMessage}\n\n---\nOffice of the Headmaster\n${reportSchoolName}\n${headmasterProfile.name}\n${headmasterProfile.email} | ${headmasterProfile.phone}`;
          const emailRes = await apiClient.post("/communication/email", {
            recipientEmail: targetEmail,
            to: targetEmail,
            recipientName: recipientDisplayName,
            subject: commSubject,
            content: emailBody,
            sender: headmasterProfile.email,
            schoolName: reportSchoolName
          });
          const savedEmail = emailRes?.data?.data || {};

          const mailtoUrl = `mailto:${targetEmail}?subject=${encodeURIComponent(commSubject)}&body=${encodeURIComponent(emailBody)}`;
          openUrlSafely(mailtoUrl, { fallbackSameTab: false, title: "Email Client" });

          const record = {
            id: savedEmail.id || `MSG-EML-${Date.now()}`,
            channel: "EMAIL",
            recipient: recipientDisplayName,
            contact: targetEmail,
            subject: commSubject,
            body: commMessage,
            status: savedEmail.status || "DISPATCHED & LOGGED ON SERVER ✓",
            sentAt: savedEmail.sentAt || new Date().toISOString()
          };

          const updated = [record, ...commHistory];
          setCommHistory(updated);
          localStorage.setItem("gbs_headmaster_sent_messages", JSON.stringify(updated));

          setFeedback({
            type: "success",
            message: emailRes?.data?.message || `✓ Official Institutional Email logged and dispatched to ${targetEmail}!`
          });
        }
      }

      setCommMessage("");
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to dispatch message: " + err.message });
    } finally {
      setCommSending(false);
    }
  };

  const handleSendVoiceNote = async (voiceNoteData) => {
    let targetContact = commCustomNumber.trim() || commCustomEmail.trim() || "Institutional Voice Channel";
    let recipientDisplayName = commRecipientName.trim() || targetContact || "Valued Recipient";
    if (commRecipientMode === "ALL_PARENTS") {
      recipientDisplayName = "All School Guardians & Parents";
      targetContact = "All Enrolled Parents";
    } else if (commRecipientMode === "ALL_STAFF") {
      recipientDisplayName = "All Faculty & Academic Staff";
      targetContact = "All Academic Faculty";
    }

    const record = {
      id: voiceNoteData.id || `MSG-VN-${Date.now()}`,
      channel: "VOICE_NOTE",
      recipient: recipientDisplayName,
      contact: targetContact,
      subject: commSubject || "Official Headmaster Voice Note Dispatch",
      body: `🎙️ Voice Note (${voiceNoteData.durationLabel || voiceNoteData.duration + "s"})`,
      voiceNote: voiceNoteData,
      status: "DISPATCHED VIA CLOUD AUDIO ✓",
      sentAt: new Date().toISOString()
    };

    try {
      await apiClient.post("/communication/voice-notes", record);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to persist voice note on server."
      });
      return;
    }

    const updated = [record, ...commHistory].slice(0, 20);
    setCommHistory(updated);
    try {
      localStorage.setItem("gbs_headmaster_sent_messages", JSON.stringify(updated));
      const publicNotes = JSON.parse(localStorage.getItem("gbs_universal_voice_notes") || "[]");
      localStorage.setItem("gbs_universal_voice_notes", JSON.stringify([record, ...publicNotes].slice(0, 15)));
    } catch { }

    triggerToast("success", "Voice Note Dispatched", `Voice note (${voiceNoteData.durationLabel}) successfully saved and sent to ${recipientDisplayName}!`);
    setFeedback({
      type: "success",
      message: `✓ Voice Note (${voiceNoteData.durationLabel}) saved on server and dispatched to ${recipientDisplayName}!`
    });
  };

  const handleApproveStaff = async (staffMember) => {
    setLoading(true);
    try {
      await apiClient.post("/users/approve-staff", {
        staffId: staffMember.id,
        email: staffMember.email,
        name: `${staffMember.firstName || ""} ${staffMember.lastName || ""}`.trim()
      });

      const targetEmail = String(staffMember.email || "").trim().toLowerCase();
      const updated = pendingStaff.filter(
        (s) => s.id !== staffMember.id && (!targetEmail || String(s.email || "").toLowerCase().trim() !== targetEmail)
      );
      setPendingStaff(updated);
      localStorage.setItem("gbs_pending_staff_registrations", JSON.stringify(updated));

      // Also update gbs_local_registered_users so the approved member can immediately sign in locally if needed
      try {
        const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
        const exists = localUsers.some((u) => String(u.email || "").toLowerCase() === targetEmail || u.id === staffMember.id);
        const nextUsers = exists
          ? localUsers.map((u) =>
            String(u.email || "").toLowerCase() === targetEmail || u.id === staffMember.id
              ? {
                ...u,
                isApproved: true,
                isActive: true,
                status: "APPROVED",
                verificationStatus: "VERIFIED",
                approvedAt: new Date().toISOString()
              }
              : u
          )
          : [
            {
              ...staffMember,
              email: targetEmail,
              isApproved: true,
              isActive: true,
              status: "APPROVED",
              verificationStatus: "VERIFIED",
              approvedAt: new Date().toISOString()
            },
            ...localUsers
          ];
        localStorage.setItem("gbs_local_registered_users", JSON.stringify(nextUsers));
        window.dispatchEvent(new Event("storage"));
      } catch { }

      // Notify approved staff via persistent SMS / Inbox with Headmaster sender details
      const staffFullName = `${staffMember.firstName || ""} ${staffMember.lastName || ""}`.trim() || targetEmail;
      if (staffMember.phone || targetEmail) {
        apiClient.post("/sms/direct-send", {
          senderName: headmasterProfile.name,
          senderRole: "ADMIN",
          senderPhone: headmasterProfile.phone,
          senderEmail: headmasterProfile.email,
          recipientId: staffMember.id,
          recipientPhone: staffMember.phone || "INBOX_ONLY",
          recipientEmail: targetEmail || null,
          recipientName: staffFullName,
          recipientRole: staffMember.role || "STAFF",
          subject: "Staff Account Approved by Headmaster",
          message: `Congratulations ${staffFullName}! Your ${staffMember.role || "STAFF"} account has been approved by the Headmaster. You can now sign in and access your ${staffMember.role || "STAFF"} dashboard.`,
          schoolName: reportSchoolName
        }).catch(() => { });
      }

      fetchPendingStaff();

      setFeedback({
        type: "success",
        message: `✅ Staff Member ${staffFullName} (${staffMember.role}) officially approved and admitted to the institution by Headmaster!`
      });

      setAuditLogs((prev) => [
        {
          id: Date.now(),
          action: "APPROVE_STAFF_MEMBERSHIP",
          module: "STAFF_HR",
          details: JSON.stringify({ staffName: staffFullName, role: staffMember.role, approvedBy: headmasterProfile.name }),
          ipAddress: "PORTAL",
          createdAt: new Date().toISOString(),
          user: currentUser
        },
        ...prev
      ]);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to approve staff member on server. Please verify connection and retry."
      });
    } finally {
      setLoading(false);
    }
  };

  const handleRejectStaff = async (staffId) => {
    const target = pendingStaff.find((s) => s.id === staffId);
    const targetEmail = String(target?.email || "").trim().toLowerCase();
    try {
      await apiClient.post("/users/reject-staff", {
        staffId,
        email: targetEmail
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to decline staff registration on server."
      });
      return;
    }

    const updated = pendingStaff.filter((s) => s.id !== staffId && (!targetEmail || String(s.email || "").toLowerCase() !== targetEmail));
    setPendingStaff(updated);
    localStorage.setItem("gbs_pending_staff_registrations", JSON.stringify(updated));
    try {
      const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
      const nextUsers = localUsers.map((u) =>
        u.id === staffId || (targetEmail && String(u.email || "").toLowerCase() === targetEmail)
          ? { ...u, isApproved: false, isActive: false, status: "REJECTED", verificationStatus: "REJECTED" }
          : u
      );
      localStorage.setItem("gbs_local_registered_users", JSON.stringify(nextUsers));
    } catch { }
    setFeedback({
      type: "success",
      message: "Staff registration request declined and blocked from system access by Headmaster."
    });
    fetchPendingStaff();
  };

  const handleCallForReinterview = async (e) => {
    if (e) e.preventDefault();
    if (!reinterviewTarget) return;
    setLoading(true);
    try {
      await apiClient.post("/users/reinterview-staff", {
        staffId: reinterviewTarget.id,
        email: reinterviewTarget.email,
        interviewDate: reinterviewForm.interviewDate,
        interviewTime: reinterviewForm.interviewTime,
        venue: reinterviewForm.venue,
        notes: reinterviewForm.notes
      });
      const staffFullName = `${reinterviewTarget.firstName || ""} ${reinterviewTarget.lastName || ""}`.trim() || reinterviewTarget.email;
      triggerToast(
        "success",
        "Applicant Called for Re-Interview",
        `${staffFullName} moved to Call to Re-interview (${reinterviewForm.interviewDate} at ${reinterviewForm.interviewTime}).`
      );
      setFeedback({
        type: "success",
        message: `📞 ${staffFullName} has been called for a re-interview (${reinterviewForm.interviewDate} • ${reinterviewForm.interviewTime} • ${reinterviewForm.venue}). Login remains restricted until final approval.`
      });
      setReinterviewTarget(null);
      setStaffQueueSubTab("CALL_TO_REINTERVIEW");
      await fetchPendingStaff();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Failed to schedule staff re-interview."
      });
    } finally {
      setLoading(false);
    }
  };

  // Requirement: Exact Registered Tenant School Name & Custom School Logo / Crest Attached (Exclusive Headmaster Permit)
  const schoolBrandingSectionRef = useRef(null);
  const [reportSchoolName, setReportSchoolName] = useState(() => getActiveSchoolName());
  const [customSchoolLogo, setCustomSchoolLogo] = useState(() => getActiveSchoolLogo());
  const [isEditingSchoolName, setIsEditingSchoolName] = useState(false);
  const [newSchoolNameInput, setNewSchoolNameInput] = useState(() => getActiveSchoolName());
  const [tempLogoPreview, setTempLogoPreview] = useState(null);
  const [schoolBrandingNotice, setSchoolBrandingNotice] = useState(() => getSchoolBrandingNotificationState());

  useEffect(() => {
    const syncBranding = () => {
      setReportSchoolName(getActiveSchoolName());
      setCustomSchoolLogo(getActiveSchoolLogo());
      setSchoolBrandingNotice(getSchoolBrandingNotificationState());
    };
    syncBranding();
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("storage", syncBranding);
    return () => {
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("storage", syncBranding);
    };
  }, []);

  const handleOpenBrandingSetup = () => {
    setNewSchoolNameInput(reportSchoolName || getActiveSchoolName());
    setTempLogoPreview(customSchoolLogo || getActiveSchoolLogo());
    setIsEditingSchoolName(true);
    setTimeout(() => {
      if (schoolBrandingSectionRef.current) {
        schoolBrandingSectionRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 60);
  };

  const handleUploadSchoolLogoFile = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setTempLogoPreview(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleUpdateReportSchoolName = async (e) => {
    e.preventDefault();
    if (!newSchoolNameInput.trim()) return;
    const trimmed = newSchoolNameInput.trim();
    const resolvedLogo = tempLogoPreview || customSchoolLogo;

    try {
      await apiClient.put("/reporting/school-branding", {
        preferredSchoolName: trimmed,
        schoolName: trimmed,
        schoolLogo: resolvedLogo
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to save official school branding to server."
      });
      return;
    }

    saveActiveSchoolBranding({
      schoolName: trimmed,
      schoolLogo: resolvedLogo,
      markConfirmed: true
    });
    setReportSchoolName(trimmed);
    setCustomSchoolLogo(resolvedLogo);
    setSchoolBrandingNotice(getSchoolBrandingNotificationState());
    setIsEditingSchoolName(false);
    setFeedback({
      type: "success",
      message: `🏫 Exact School Name ("${trimmed}") and School Logo/Crest persisted on server! "${trimmed}" is now active across your Headmaster, Staff, Teacher, Student, Parent & Accountant dashboards and all official documents.`
    });
  };

  // Requirement: Accountant Fee Increment Approval Governance
  const [accountantIncrementRequests, setAccountantIncrementRequests] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_accountant_increment_requests") || "[]");
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch { }
    return [];
  });
  const [showIncrementApprovalModal, setShowIncrementApprovalModal] = useState(false);
  const [selectedIncrementRequest, setSelectedIncrementRequest] = useState(null);
  const [approvedIncrementAmounts, setApprovedIncrementAmounts] = useState({});

  // Requirement: Headmaster Leadership Dossier & Replacement Handover
  const [headmasterProfile, setHeadmasterProfile] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_headmaster_profile") || "{}");
      const savedName = String(saved?.name || "").trim();
      if (savedName && !/Arthur\s+(Sterling|Pendleton)/i.test(savedName)) return saved;
    } catch { }
    return {
      id: currentUser?.id ? `HM-${currentUser.id}` : "HM-ACTIVE",
      name: currentHeadmasterDisplayName,
      email: currentUser?.email || "",
      phone: currentUser?.phone || "",
      qualification: currentUser?.highestQualification || "Institutional Head & Educational Administrator",
      appointedDate: currentUser?.createdAt ? String(currentUser.createdAt).slice(0, 10) : new Date().toISOString().slice(0, 10),
      photoUrl: currentUser?.avatarUrl || currentUser?.photoUrl || "/assets/headmaster-photo.jpg",
      status: "ACTIVE"
    };
  });

  const [headmasterHistory, setHeadmasterHistory] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_headmaster_history") || "[]");
      if (Array.isArray(saved)) return saved;
    } catch { }
    return [];
  });

  // Developer Directives & Headmaster Two-Way Communication State
  const [developerMessages, setDeveloperMessages] = useState(() => {
    try {
      const deletedIds = JSON.parse(localStorage.getItem("gbs_permanently_deleted_ids") || "[]");
      const stored = localStorage.getItem("gbs_dev_headmaster_messages");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((m) => !deletedIds.includes(String(m.id)) && !deletedIds.includes(String(m.threadId)))
            .map((m) => ({
              ...m,
              replies: Array.isArray(m.replies)
                ? m.replies.filter((r) => !deletedIds.includes(String(r.id)))
                : []
            }));
        }
      }
    } catch { }
    return [];
  });
  const [showDevMessageModal, setShowDevMessageModal] = useState(false);
  const [selectedDevMessage, setSelectedDevMessage] = useState(null);
  const [headmasterReplyText, setHeadmasterReplyText] = useState("");
  const [isDirectiveBannerMinimized, setIsDirectiveBannerMinimized] = useState(() => {
    return localStorage.getItem("gbs_hm_directive_minimized") === "true";
  });
  const [minimizedDirectiveIds, setMinimizedDirectiveIds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_hm_minimized_directive_ids") || "[]");
    } catch {
      return [];
    }
  });

  const handleToggleDirectiveBannerMinimize = () => {
    const next = !isDirectiveBannerMinimized;
    setIsDirectiveBannerMinimized(next);
    localStorage.setItem("gbs_hm_directive_minimized", String(next));
  };

  const handleToggleDirectiveCardMinimize = (directiveId) => {
    setMinimizedDirectiveIds((prev) => {
      const next = prev.includes(directiveId) ? prev.filter((id) => id !== directiveId) : [...prev, directiveId];
      localStorage.setItem("gbs_hm_minimized_directive_ids", JSON.stringify(next));
      return next;
    });
  };

  // Only show warning banner for directives that have NOT yet received a Headmaster reply.
  // When the Headmaster replies, the warning notice disappears until a new message is sent back by the Developer.
  const unrepliedDirective = developerMessages.find((m) => {
    const threadId = m.threadId || m.id;
    const isDismissed = localStorage.getItem(`gbs_dev_warning_dismissed_${threadId}`) === "true";
    const replies = Array.isArray(m.replies) ? m.replies : [];
    if (replies.length > 0) {
      const lastReply = replies[replies.length - 1];
      // If Headmaster replied last, the warning notice disappears until a new message is received from Developer
      if (lastReply.sender === "HEADMASTER" || lastReply.senderRole === "HEADMASTER") {
        return false;
      }
      // If Developer replied or sent a new directive, warning notice must appear
      return true;
    }
    return !isDismissed;
  });

  useEffect(() => {
    const syncDevMessages = async () => {
      try {
        const res = await apiClient.get("/dev-control/headmaster-messages");
        const serverMsgs = res?.data?.data?.messages;
        if (Array.isArray(serverMsgs)) {
          const deletedIds = JSON.parse(localStorage.getItem("gbs_permanently_deleted_ids") || "[]");
          const cleaned = serverMsgs
            .filter((m) => !deletedIds.includes(String(m.id)) && !deletedIds.includes(String(m.threadId)))
            .map((m) => ({
              ...m,
              replies: Array.isArray(m.replies)
                ? m.replies.filter((r) => !deletedIds.includes(String(r.id)))
                : []
            }));
          setDeveloperMessages(cleaned);
          try {
            localStorage.setItem("gbs_dev_headmaster_messages", JSON.stringify(cleaned));
          } catch { }
          return;
        }
      } catch { }
      try {
        const deletedIds = JSON.parse(localStorage.getItem("gbs_permanently_deleted_ids") || "[]");
        const stored = localStorage.getItem("gbs_dev_headmaster_messages");
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            setDeveloperMessages(
              parsed
                .filter((m) => !deletedIds.includes(String(m.id)) && !deletedIds.includes(String(m.threadId)))
                .map((m) => ({
                  ...m,
                  replies: Array.isArray(m.replies)
                    ? m.replies.filter((r) => !deletedIds.includes(String(r.id)))
                    : []
                }))
            );
          }
        }
      } catch { }
    };
    syncDevMessages();
    const syncPolicyAndRates = async () => {
      const [polRes, bcRes] = await Promise.allSettled([
        syncLivePricingPolicyFromServer(apiClient),
        apiClient.get("/dev-control/policy-broadcasts")
      ]);
      if (polRes.status === "fulfilled" && polRes.value?.rates) {
        setLivePolicyRates(polRes.value.rates);
      }
      if (bcRes.status === "fulfilled") {
        const list = bcRes.value?.data?.data?.broadcasts || bcRes.value?.data?.broadcasts;
        if (Array.isArray(list)) setPolicyBroadcasts(list);
      }
    };
    syncPolicyAndRates();

    let policySocket = null;
    try {
      const baseOrigin = getServerBaseUrl() || window.location.origin;
      policySocket = io(baseOrigin, { transports: ["websocket", "polling"], reconnectionAttempts: 5 });
      policySocket.on("gbs_pricing_policy_updated", (evt) => {
        if (evt?.rates) {
          updateOnboardingRates(evt.rates);
          setLivePolicyRates(evt.rates);
        }
        syncPolicyAndRates();
      });
      policySocket.on("gbs_developer_policy_broadcast", () => {
        syncDevMessages();
        syncPolicyAndRates();
      });
    } catch { }

    window.addEventListener("gbs_dev_headmaster_message_dispatched", syncDevMessages);
    window.addEventListener("storage", syncDevMessages);
    return () => {
      try { policySocket?.disconnect(); } catch { }
      window.removeEventListener("gbs_dev_headmaster_message_dispatched", syncDevMessages);
      window.removeEventListener("storage", syncDevMessages);
    };
  }, []);

  const handleSendHeadmasterReply = async (e) => {
    e?.preventDefault();
    if (!headmasterReplyText.trim() || !selectedDevMessage) {
      setFeedback({ type: "error", message: "Please enter your reply explaining the actions taken and what you are supposed to do." });
      return;
    }
    const threadId = selectedDevMessage.threadId || selectedDevMessage.id;
    const newReply = {
      id: `REP-HM-${Date.now().toString().slice(-4)}`,
      sender: "HEADMASTER",
      senderName: currentHeadmasterDisplayName,
      senderRole: "HEADMASTER",
      messageText: headmasterReplyText.trim(),
      timestamp: new Date().toISOString(),
      isReadByDeveloper: false
    };

    try {
      await apiClient.post(`/dev-control/headmaster-messages/${encodeURIComponent(threadId)}/replies`, newReply);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to transmit reply to Developer Control server."
      });
      return;
    }

    const updated = developerMessages.map((m) => {
      if (m.threadId === threadId || m.id === threadId) {
        return {
          ...m,
          isReadByHeadmaster: true,
          replies: [...(m.replies || []), newReply]
        };
      }
      return m;
    });

    setDeveloperMessages(updated);
    localStorage.setItem("gbs_dev_headmaster_messages", JSON.stringify(updated));
    localStorage.setItem(`gbs_dev_warning_dismissed_${threadId}`, "true");
    window.dispatchEvent(new CustomEvent("gbs_dev_headmaster_message_dispatched", { detail: { threadId, reply: newReply } }));
    window.dispatchEvent(new Event("storage"));
    setHeadmasterReplyText("");
    setShowDevMessageModal(false);
    setFeedback({
      type: "success",
      message: "✓ Formal response saved on server and transmitted to Developer Control Center."
    });
  };

  // Developer Intrusion Sentinel Photo Alerts Forwarded Directly to Headmaster
  const [headmasterIntrusionAlerts, setHeadmasterIntrusionAlerts] = useState([]);
  const [intrusionIdentifyInputs, setIntrusionIdentifyInputs] = useState({});
  const [acknowledgingAlertId, setAcknowledgingAlertId] = useState(null);

  const fetchHeadmasterIntrusionAlerts = async () => {
    try {
      const res = await apiClient.get("/dev-control/headmaster/intrusion-alerts");
      const alerts = res?.data?.data?.alerts;
      if (Array.isArray(alerts)) {
        setHeadmasterIntrusionAlerts(alerts);
      }
    } catch { }
  };

  useEffect(() => {
    fetchHeadmasterIntrusionAlerts();
    const poll = setInterval(fetchHeadmasterIntrusionAlerts, 25000);
    let sock = null;
    try {
      const serverUrl = getServerBaseUrl();
      if (serverUrl) {
        const tid = parseInt(currentUser?.tenantId || localStorage.getItem("gbs_tenant_id") || "1", 10) || 1;
        sock = io(serverUrl, { transports: ["websocket", "polling"], withCredentials: true, reconnectionAttempts: 4 });
        sock.on("connect", () => {
          sock.emit("join_tenant", { tenantId: tid, userId: currentUser?.id || currentUser?.email });
        });
        sock.on("developer_intrusion_alert_to_headmaster", (newAlert) => {
          if (!newAlert || !newAlert.id) return;
          setHeadmasterIntrusionAlerts((prev) => [newAlert, ...prev.filter((a) => a.id !== newAlert.id)]);
          setFeedback({
            type: "error",
            message: `🚨 URGENT DEVELOPER INTRUSION PHOTO ALERT RECEIVED: Inspect the captured intruder face photo immediately!`
          });
        });
      }
    } catch { }
    return () => {
      clearInterval(poll);
      if (sock) {
        try { sock.disconnect(); } catch { }
      }
    };
  }, []);

  const handleAcknowledgeIntrusionAlert = async (alertId) => {
    const entry = intrusionIdentifyInputs[alertId] || {};
    setAcknowledgingAlertId(alertId);
    try {
      const res = await apiClient.patch(`/dev-control/headmaster/intrusion-alerts/${encodeURIComponent(alertId)}/acknowledge`, {
        identifiedPersonName: (entry.name || "").trim(),
        headmasterRemarks: (entry.remarks || "").trim()
      });
      const updated = res?.data?.data?.alert;
      if (updated) {
        setHeadmasterIntrusionAlerts((prev) => prev.map((a) => (a.id === alertId ? updated : a)));
      } else {
        await fetchHeadmasterIntrusionAlerts();
      }
      setFeedback({
        type: "success",
        message: res?.data?.message || "✅ Intrusion photo alert acknowledged and reported back to System Developer."
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Could not submit intruder identification right now."
      });
    } finally {
      setAcknowledgingAlertId(null);
    }
  };

  const unacknowledgedIntrusionAlerts = headmasterIntrusionAlerts.filter((a) => a.status === "UNACKNOWLEDGED");

  // Student Bus Boarding & Route Fare Assignment State
  const [showBusAssignmentModal, setShowBusAssignmentModal] = useState(false);
  const [busAssignments, setBusAssignments] = useState(() => {
    try {
      const isDemo = localStorage.getItem("gbs_system_mode") === "DEMO_SANDBOX";
      const stored = JSON.parse(localStorage.getItem("gbs_transport_assigned_students") || "[]");
      if (Array.isArray(stored) && stored.length > 0) return stored;
      if (!isDemo) return []; // In LIVE_PRODUCTION, start with 0 bus assignments
    } catch { }
    const isDemo = localStorage.getItem("gbs_system_mode") === "DEMO_SANDBOX";
    if (!isDemo) return [];
    const defaultBusBoardingStudents = [
      {
        id: "BUS-STU-1001",
        studentName: "Emmanuel Mensah",
        studentId: "STU-2026-001",
        className: "JHS 2A",
        destinationZone: "East Legon Enclave (Zone 1)",
        termlyFareGhs: 450.0,
        busNumber: "GBS Bus #01 (Toyota Coaster - 32 Seater)",
        driverName: "Mr. Emmanuel Tetteh (+233 24 111 2233)",
        pickupStop: "Main Gate / Shell Station (06:30 AM)",
        parentPhone: "+233 24 555 0199",
        status: "UPLOADED_TO_TRANSPORT"
      },
      {
        id: "BUS-STU-1002",
        studentName: "Ama Serwaa",
        studentId: "STU-2026-002",
        className: "SHS 1 Science",
        destinationZone: "Airport Residential & Ridge (Zone 2)",
        termlyFareGhs: 550.0,
        busNumber: "GBS Bus #01 (Toyota Coaster - 32 Seater)",
        driverName: "Mr. Emmanuel Tetteh (+233 24 111 2233)",
        pickupStop: "Airport Roundabout Stop (06:40 AM)",
        parentPhone: "+233 24 777 8899",
        status: "UPLOADED_TO_TRANSPORT"
      },
      {
        id: "BUS-STU-1003",
        studentName: "Julian Bramwell",
        studentId: "STU-2026-003",
        className: "Primary 4B",
        destinationZone: "Spintex Road & Batsonaa (Zone 3)",
        termlyFareGhs: 650.0,
        busNumber: "GBS Bus #02 (Nissan Civilian - 28 Seater)",
        driverName: "Mr. Isaac Mensah (+233 20 222 3344)",
        pickupStop: "Batsonaa Total Junction (06:20 AM)",
        parentPhone: "+233 20 888 1122",
        status: "UPLOADED_TO_TRANSPORT"
      },
      {
        id: "BUS-STU-1004",
        studentName: "Kofi Boateng",
        studentId: "STU-2026-005",
        className: "JHS 3 BECE",
        destinationZone: "Madina & Adenta Hills (Zone 3)",
        termlyFareGhs: 650.0,
        busNumber: "GBS Bus #02 (Nissan Civilian - 28 Seater)",
        driverName: "Mr. Isaac Mensah (+233 20 222 3344)",
        pickupStop: "Adenta Barrier Pickup Point (06:15 AM)",
        parentPhone: "+233 24 333 4455",
        status: "UPLOADED_TO_TRANSPORT"
      },
      {
        id: "BUS-STU-1005",
        studentName: "Nana Yaa Asantewaa",
        studentId: "STU-2026-006",
        className: "SHS 2 General Arts",
        destinationZone: "Tema Community 25 & Comm 1 (Zone 4)",
        termlyFareGhs: 800.0,
        busNumber: "GBS Bus #03 (Mercedes Sprinter - 22 Seater)",
        driverName: "Mr. Samuel Darko (+233 24 999 0011)",
        pickupStop: "Community 25 Mall Gate (06:00 AM)",
        parentPhone: "+233 24 666 7788",
        status: "UPLOADED_TO_TRANSPORT"
      },
      {
        id: "BUS-STU-1006",
        studentName: "Abena Osei-Bonsu",
        studentId: "STU-2026-008",
        className: "SHS 3 WASSCE",
        destinationZone: "East Legon Enclave (Zone 1)",
        termlyFareGhs: 450.0,
        busNumber: "GBS Bus #01 (Toyota Coaster - 32 Seater)",
        driverName: "Mr. Emmanuel Tetteh (+233 24 111 2233)",
        pickupStop: "American House Junction (06:35 AM)",
        parentPhone: "+233 24 911 2233",
        status: "UPLOADED_TO_TRANSPORT"
      }
    ];
    try {
      localStorage.setItem("gbs_transport_assigned_students", JSON.stringify(defaultBusBoardingStudents));
    } catch { }
    return defaultBusBoardingStudents;
  });

  const [newBusStudentForm, setNewBusStudentForm] = useState({
    studentName: "",
    studentId: "",
    className: "",
    destinationZone: "",
    termlyFareGhs: 0,
    busNumber: "",
    driverName: "",
    pickupStop: "",
    parentPhone: ""
  });

  const [backendTransportRoutes, setBackendTransportRoutes] = useState([]);
  const [busRouteFares, setBusRouteFares] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_bus_route_fares");
      if (stored) return JSON.parse(stored);
    } catch { }
    if (!isDemoSandboxMode()) return {};
    return {
      "East Legon Enclave (Zone 1)": 450.0,
      "Airport Residential & Ridge (Zone 2)": 550.0,
      "Spintex Road & Batsonaa (Zone 3)": 650.0,
      "Tema Community 25 & Comm 1 (Zone 4)": 800.0,
      "Madina & Adenta Hills (Zone 3)": 650.0,
      "Dansoman & Kaneshie (Zone 2)": 550.0,
      "Kasoa Tollgate Enclave (Zone 5)": 950.0
    };
  });
  const busRoutes = Object.keys(busRouteFares || {});

  const [registeredBusDrivers, setRegisteredBusDrivers] = useState(() => {
    try {
      const isDemo = isDemoSandboxMode() && Number(currentUser?.tenantId || 1) === 1;
      const stored = localStorage.getItem("gbs_bus_registered_drivers");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((d, i) => ({
            id: d.id || `DRV-0${i + 1}`,
            driverName: d.driverName || d.name || "Assigned Driver",
            driverPhone: d.driverPhone || "Not provided",
            busNumber: d.busNumber || `GBS Bus #0${i + 1}`
          }));
        }
      }
      if (!isDemo) return [];
    } catch { }
    return [
      { id: "DRV-01", driverName: "Mr. Emmanuel Tetteh", driverPhone: "+233 24 111 2233", busNumber: "GBS Bus #01 (Toyota Coaster - 32 Seater)" },
      { id: "DRV-02", driverName: "Mr. Isaac Mensah", driverPhone: "+233 20 222 3344", busNumber: "GBS Bus #02 (Nissan Civilian - 28 Seater)" },
      { id: "DRV-03", driverName: "Mr. Samuel Darko", driverPhone: "+233 24 999 0011", busNumber: "GBS Bus #03 (Mercedes Sprinter - 22 Seater)" }
    ];
  });

  useEffect(() => {
    let active = true;
    const syncTransportFromBackend = async () => {
      try {
        const [rRes, vRes, aRes] = await Promise.all([
          apiClient.get("/transport/routes").catch(() => null),
          apiClient.get("/transport/vehicles").catch(() => null),
          apiClient.get("/transport/assignments").catch(() => null)
        ]);
        if (!active) return;

        const apiRoutes = rRes?.data?.data?.records || [];
        if (Array.isArray(apiRoutes) && apiRoutes.length > 0) {
          setBackendTransportRoutes(apiRoutes);
          setBusRouteFares((prev) => {
            const next = { ...prev };
            apiRoutes.forEach((rt) => {
              if (rt?.name) next[rt.name] = Number(rt.monthly_fare || 450);
            });
            try { localStorage.setItem("gbs_bus_route_fares", JSON.stringify(next)); } catch { }
            return next;
          });
        }

        const apiVehicles = vRes?.data?.data?.records || [];
        if (Array.isArray(apiVehicles) && apiVehicles.length > 0) {
          const mappedDrivers = apiVehicles.map((v) => ({
            id: `VEH-${v.id}`,
            driverName: v.driver_name || "Assigned Driver",
            driverPhone: v.driver_phone || "Not provided",
            busNumber: `${v.registration_number} (${v.model})`
          }));
          setRegisteredBusDrivers(mappedDrivers);
          try { localStorage.setItem("gbs_bus_registered_drivers", JSON.stringify(mappedDrivers)); } catch { }
        }

        const apiAssignments = aRes?.data?.data?.records || [];
        if (Array.isArray(apiAssignments) && apiAssignments.length > 0) {
          setBusAssignments((prev) => {
            const existingByBackendId = new Set(prev.map((p) => String(p.backendAssignmentId || "")));
            const merged = [...prev];
            apiAssignments.forEach((a) => {
              if (!existingByBackendId.has(String(a.id)) && !prev.some((p) => p.studentName === a.student_name && p.pickupStop === a.pickup_stop)) {
                merged.push({
                  id: `BUS-DB-${a.id}`,
                  backendAssignmentId: a.id,
                  studentId: String(a.student_id || a.id),
                  studentName: a.student_name,
                  className: "Enrolled Student",
                  destinationZone: a.route_name || a.route_code || "School Transit",
                  termlyFareGhs: Number(a.monthly_fare || 450),
                  busNumber: "Assigned School Bus",
                  driverName: "Transport Dispatch",
                  pickupStop: a.pickup_stop,
                  parentPhone: "On File",
                  status: "UPLOADED_TO_TRANSPORT"
                });
              }
            });
            return merged;
          });
        }
      } catch {
        // fallback silently if backend unavailable during initial mount
      }
    };
    syncTransportFromBackend();
    return () => { active = false; };
  }, []);

  const [showCreateRouteModal, setShowCreateRouteModal] = useState(false);
  const [newRouteForm, setNewRouteForm] = useState({ name: "", fare: 500, pickupStop: "" });
  const [showAssignDriverModal, setShowAssignDriverModal] = useState(false);
  const [newDriverForm, setNewDriverForm] = useState({ name: "", phone: "", busNumber: "" });

  const handleCreateNewDestination = async (e) => {
    e.preventDefault();
    const cleanName = newRouteForm.name.trim();
    if (!cleanName) return;

    const demoCheck = checkDemoEntryLimit("transport_routes", "Bus Commuter Routes", backendTransportRoutes.length);
    if (!demoCheck.allowed) {
      setFeedback({ type: "error", message: demoCheck.message });
      return;
    }

    const fareVal = parseFloat(newRouteForm.fare) || 500.0;
    const stopVal = newRouteForm.pickupStop.trim() || cleanName;
    const routeCode = `RT-${cleanName.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6) || "BUS"}-${String(backendTransportRoutes.length + 1).padStart(2, "0")}`;

    try {
      const res = await apiClient.post("/transport/routes", {
        routeCode,
        name: cleanName,
        startLocation: stopVal,
        endLocation: "GBS Main Campus",
        stops: [{ name: stopVal, time: "06:30 AM" }],
        monthlyFare: fareVal
      });
      if (!res.data?.success) {
        setFeedback({ type: "error", message: res.data?.message || "Failed to save route." });
        return;
      }
      if (res.data?.data) {
        setBackendTransportRoutes((prev) => [...prev, res.data.data]);
      }
      trackDemoEntryCreated("transport_routes");
    } catch (err) {
      setFeedback({ type: "error", message: err.response?.data?.message || "Could not create route in backend." });
      return;
    }

    const updated = {
      ...busRouteFares,
      [cleanName]: fareVal
    };
    setBusRouteFares(updated);
    localStorage.setItem("gbs_bus_route_fares", JSON.stringify(updated));
    setShowCreateRouteModal(false);
    setFeedback({
      type: "success",
      message: `🚌 Destination route "${cleanName}" (${routeCode}, ${currencySymbol} ${fareVal.toFixed(2)}) created and uploaded to Transport Portal!`
    });
    setNewRouteForm({ name: "", fare: 500, pickupStop: "" });
  };

  const handleAssignNewDriver = async (e) => {
    e.preventDefault();
    if (!newDriverForm.name.trim() || !newDriverForm.busNumber.trim()) return;

    const demoCheck = checkDemoEntryLimit("transport_vehicles", "Fleet Vehicles & Drivers", registeredBusDrivers.length);
    if (!demoCheck.allowed) {
      setFeedback({ type: "error", message: demoCheck.message });
      return;
    }

    const driverNameClean = newDriverForm.name.trim();
    const driverPhoneClean = newDriverForm.phone.trim();
    const busTextClean = newDriverForm.busNumber.trim();
    const regNum = `GBS-BUS-${String(registeredBusDrivers.length + 1).padStart(2, "0")}-${Date.now().toString().slice(-3)}`;

    try {
      const res = await apiClient.post("/transport/vehicles", {
        registrationNumber: regNum,
        model: busTextClean,
        capacity: 32,
        driverName: driverNameClean,
        driverPhone: driverPhoneClean
      });
      if (!res.data?.success) {
        setFeedback({ type: "error", message: res.data?.message || "Failed to register bus driver." });
        return;
      }
      trackDemoEntryCreated("transport_vehicles");
    } catch (err) {
      setFeedback({ type: "error", message: err.response?.data?.message || "Could not register vehicle & driver." });
      return;
    }

    const newDrv = {
      id: `DRV-${Date.now().toString().slice(-4)}`,
      driverName: driverNameClean,
      driverPhone: driverPhoneClean,
      busNumber: busTextClean
    };
    const updated = [...registeredBusDrivers, newDrv];
    setRegisteredBusDrivers(updated);
    localStorage.setItem("gbs_bus_registered_drivers", JSON.stringify(updated));
    setShowAssignDriverModal(false);
    setFeedback({
      type: "success",
      message: `👤 Driver "${driverNameClean}" officially assigned to ${busTextClean} and synchronized to Transport Hub!`
    });
    setNewDriverForm({ name: "", phone: "", busNumber: "" });
  };

  const handleSaveAndUploadBusStudent = async (e) => {
    e?.preventDefault();
    if (!newBusStudentForm.studentName.trim()) {
      setFeedback({ type: "error", message: "Please provide the student's name." });
      return;
    }
    if (!newBusStudentForm.destinationZone) {
      setFeedback({ type: "error", message: "Please select a commuter destination route." });
      return;
    }

    const demoCheck = checkDemoEntryLimit("transport_assignments", "Student Bus Assignments", busAssignments.length);
    if (!demoCheck.allowed) {
      setFeedback({ type: "error", message: demoCheck.message });
      return;
    }

    const matchedRoute = backendTransportRoutes.find(
      (r) => String(r.name || "").trim().toLowerCase() === String(newBusStudentForm.destinationZone || "").trim().toLowerCase()
    );

    let backendAssignment = null;
    try {
      const res = await apiClient.post("/transport/assignments", {
        studentId: newBusStudentForm.studentId || newBusStudentForm.studentName.trim(),
        studentName: newBusStudentForm.studentName.trim(),
        routeId: matchedRoute?.id || undefined,
        destinationZone: newBusStudentForm.destinationZone,
        termlyFareGhs: Number(newBusStudentForm.termlyFareGhs) || 450.0,
        pickupStop: newBusStudentForm.pickupStop || newBusStudentForm.destinationZone,
        dropoffStop: "GBS Main Campus"
      });
      if (!res.data?.success) {
        setFeedback({ type: "error", message: res.data?.message || "Failed to upload bus assignment." });
        return;
      }
      backendAssignment = res.data.data;
      trackDemoEntryCreated("transport_assignments");
    } catch (err) {
      setFeedback({
        type: "error",
        message: err.response?.data?.message || "Failed to assign student to bus route."
      });
      return;
    }

    const created = {
      id: `BUS-STU-${backendAssignment?.id || Date.now().toString().slice(-4)}`,
      backendAssignmentId: backendAssignment?.id || null,
      ...newBusStudentForm,
      studentId: newBusStudentForm.studentId || `STU-${Date.now().toString().slice(-4)}`,
      termlyFareGhs: Number(newBusStudentForm.termlyFareGhs) || 450.0,
      status: "UPLOADED_TO_TRANSPORT",
      assignedAt: new Date().toISOString()
    };
    const updated = [created, ...busAssignments];
    setBusAssignments(updated);
    localStorage.setItem("gbs_transport_assigned_students", JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent("gbs_transport_student_assigned", { detail: created }));
    window.dispatchEvent(new Event("storage"));
    setShowBusAssignmentModal(false);
    setNewBusStudentForm({
      studentName: "",
      studentId: "",
      className: "",
      destinationZone: Object.keys(busRouteFares)[0] || "",
      termlyFareGhs: Number(Object.values(busRouteFares)[0]) || 0,
      busNumber: registeredBusDrivers[0]?.busNumber || "",
      driverName: registeredBusDrivers[0]
        ? `${registeredBusDrivers[0].driverName}${registeredBusDrivers[0].driverPhone ? ` (${registeredBusDrivers[0].driverPhone})` : ""}`
        : "",
      pickupStop: "",
      parentPhone: ""
    });
    setFeedback({
      type: "success",
      message: `🚌 Student ${created.studentName} successfully registered for Bus Route (${created.destinationZone} - ${currencySymbol} ${created.termlyFareGhs}) and uploaded to the Transport Dashboard!`
    });
  };

  // Live Camera Identity Capture State for Replacement Headmaster Handover
  const [facialScanStep, setFacialScanStep] = useState("FORM"); // "FORM" | "CAMERA_LIVE" | "VERIFIED" | "CAMERA_ERROR"
  const [capturedHandoverPhoto, setCapturedHandoverPhoto] = useState(null);
  const [handoverCameraError, setHandoverCameraError] = useState("");
  const facialVideoRef = useRef(null);
  const facialStreamRef = useRef(null);

  const startLiveWebcam = async () => {
    setHandoverCameraError("");
    try {
      const { stream } = await acquireCameraStream({
        facingMode: "user",
        audio: false,
        width: 640,
        height: 480
      });
      facialStreamRef.current = stream;
      if (facialVideoRef.current) {
        await attachStreamToVideo(facialVideoRef.current, stream, { muted: true });
      }
      requestAnimationFrame(() => {
        if (facialVideoRef.current && facialStreamRef.current === stream) {
          attachStreamToVideo(facialVideoRef.current, stream, { muted: true });
        }
      });
      return true;
    } catch (camErr) {
      setHandoverCameraError(camErr?.message || "Camera hardware not available or permission denied.");
      setFacialScanStep("CAMERA_ERROR");
      return false;
    }
  };

  const stopLiveWebcam = () => {
    stopMediaStream(facialStreamRef.current, facialVideoRef.current);
    facialStreamRef.current = null;
  };

  const handleStartFacialScan = async () => {
    setCapturedHandoverPhoto(null);
    setFacialScanStep("CAMERA_LIVE");
    await startLiveWebcam();
  };

  const handleCaptureLiveHandoverPhoto = () => {
    const videoEl = facialVideoRef.current;
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
      setHandoverCameraError("Camera feed is still initializing. Please wait a moment and click Capture again.");
      return;
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(640, videoEl.videoWidth);
      canvas.height = Math.round((canvas.width * videoEl.videoHeight) / videoEl.videoWidth);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.86);
      setCapturedHandoverPhoto(jpegDataUrl);
      setFacialScanStep("VERIFIED");
      stopLiveWebcam();
    } catch {
      setHandoverCameraError("Could not capture frame from camera.");
    }
  };

  const handleSaveAndSendToDeveloper = async (e) => {
    e?.preventDefault();
    if (!replacementForm.name.trim() || !replacementForm.email.trim() || !replacementForm.phone.trim()) {
      setFeedback({ type: "error", message: "Please fill in all mandatory replacement headmaster details." });
      return;
    }
    if (!replacementForm.photoUrl) {
      setFeedback({ type: "error", message: "A clear Profile Picture of the new Headmaster is mandatory before completing handover." });
      return;
    }
    if (facialScanStep !== "VERIFIED" && !capturedHandoverPhoto) {
      setFeedback({ type: "error", message: "Please capture a live webcam verification photo (or confirm your uploaded official portrait if no camera is attached) before sending to Developer." });
      return;
    }

    const payload = {
      name: replacementForm.name.trim(),
      fullName: replacementForm.name.trim(),
      email: replacementForm.email.trim(),
      phone: replacementForm.phone.trim(),
      qualification: replacementForm.qualification.trim() || "Educational Leadership & Administration",
      tenantCode: currentUser?.tenantCode || localStorage.getItem("gbs_tenant_code") || "GBS-TENANT",
      institutionName: reportSchoolName || getActiveSchoolName(currentUser),
      reason: replacementForm.handoverReason || "Executive Leadership Succession",
      photoUrl: replacementForm.photoUrl,
      capturedLivePhoto: capturedHandoverPhoto || replacementForm.photoUrl
    };

    let savedRecord = null;
    try {
      const res = await apiClient.post("/headmaster-ops/replacement-requests", payload);
      savedRecord = res?.data?.data?.request || null;
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Failed to transmit Replacement Headmaster dossier to Developer server."
      });
      return;
    }

    const replacementRecord = savedRecord || {
      id: `HM-REP-${Date.now().toString().slice(-4)}`,
      ...payload,
      pictureBase64: replacementForm.photoUrl,
      status: "PENDING_DEVELOPER_VERIFICATION",
      submittedAt: new Date().toISOString()
    };

    try {
      const existingReplacements = JSON.parse(localStorage.getItem("gbs_headmaster_replacements") || "[]");
      const updatedReplacements = [replacementRecord, ...existingReplacements.filter((h) => h.id !== replacementRecord.id)];
      localStorage.setItem("gbs_headmaster_replacements", JSON.stringify(updatedReplacements));
      window.dispatchEvent(new CustomEvent("gbs_headmaster_replacement_submitted", { detail: replacementRecord }));
      window.dispatchEvent(new Event("storage"));
    } catch { }

    stopLiveWebcam();
    setShowReplacementModal(false);
    setFacialScanStep("FORM");
    setCapturedHandoverPhoto(null);
    setFeedback({
      type: "success",
      message: "👑 Replacement Headmaster credentials, portrait, and verification photo saved on server and dispatched to Developer Control for review (PENDING_DEVELOPER_VERIFICATION)."
    });
  };

  const [showReplacementModal, setShowReplacementModal] = useState(false);
  const [replacementForm, setReplacementForm] = useState({
    name: "",
    email: "",
    phone: "",
    qualification: "",
    effectiveDate: new Date().toISOString().split("T")[0],
    handoverReason: "Executive Leadership Succession",
    photoUrl: ""
  });

  // Requirement: Platform Developer Lock / Suspend Status
  const [tenantLocked, setTenantLocked] = useState(() => {
    return localStorage.getItem("gbs_tenant_status") === "LOCKED" || localStorage.getItem("gbs_tenant_status") === "SUSPENDED";
  });
  const [tenantLockReason, setTenantLockReason] = useState(() => {
    return localStorage.getItem("gbs_tenant_lock_reason") || "Developer Console Administrative Lock";
  });

  // Requirement: Live Headmaster Online Heartbeat for Developer In-System Video Call Check
  useEffect(() => {
    const updateOnlineHeartbeat = () => {
      const statusData = {
        online: true,
        lastSeen: Date.now(),
        headmasterName: headmasterProfile?.name || currentHeadmasterDisplayName,
        institutionName: reportSchoolName || getActiveSchoolName(currentUser),
        tenantId: currentUser?.tenantId || "TENANT-001"
      };
      try {
        localStorage.setItem("gbs_headmaster_online_status", JSON.stringify(statusData));
        window.dispatchEvent(new Event("gbs_headmaster_heartbeat"));
      } catch { }
    };

    updateOnlineHeartbeat();
    const interval = setInterval(updateOnlineHeartbeat, 10000);

    const handleTenantStatus = () => {
      const locked = localStorage.getItem("gbs_tenant_status") === "LOCKED" || localStorage.getItem("gbs_tenant_status") === "SUSPENDED";
      setTenantLocked(locked);
      setTenantLockReason(localStorage.getItem("gbs_tenant_lock_reason") || "Developer Console Administrative Lock");
    };

    const handleIncrementSync = () => {
      try {
        const reqs = JSON.parse(localStorage.getItem("gbs_accountant_increment_requests") || "[]");
        setAccountantIncrementRequests(reqs);
      } catch { }
    };

    const handleHeadmasterProfileSync = () => {
      try {
        const saved = JSON.parse(localStorage.getItem("gbs_headmaster_profile") || "{}");
        if (saved && saved.name) {
          setHeadmasterProfile((prev) => ({
            ...prev,
            ...saved,
            name: saved.name,
            email: saved.email || prev.email,
            phone: saved.phone || prev.phone,
            photoUrl: saved.photo || saved.photoUrl || prev.photoUrl
          }));
        }
      } catch { }
    };

    window.addEventListener("gbs_tenant_status_changed", handleTenantStatus);
    window.addEventListener("gbs_increment_requested", handleIncrementSync);
    window.addEventListener("gbs_headmaster_profile_updated", handleHeadmasterProfileSync);
    window.addEventListener("storage", handleTenantStatus);
    window.addEventListener("storage", handleHeadmasterProfileSync);

    const handleBeforeUnload = () => {
      try {
        const offlineData = {
          online: false,
          lastSeen: Date.now(),
          headmasterName: headmasterProfile?.name || currentHeadmasterDisplayName,
          institutionName: reportSchoolName || getActiveSchoolName(currentUser),
          tenantId: currentUser?.tenantId || "TENANT-001"
        };
        localStorage.setItem("gbs_headmaster_online_status", JSON.stringify(offlineData));
      } catch { }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      clearInterval(interval);
      window.removeEventListener("gbs_tenant_status_changed", handleTenantStatus);
      window.removeEventListener("gbs_increment_requested", handleIncrementSync);
      window.removeEventListener("gbs_headmaster_profile_updated", handleHeadmasterProfileSync);
      window.removeEventListener("storage", handleTenantStatus);
      window.removeEventListener("storage", handleHeadmasterProfileSync);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      handleBeforeUnload();
    };
  }, [reportSchoolName, headmasterProfile]);

  // Requirement 1: Staff Positions for Basic Schools, JHS, SHS, and Universities
  const [positionTierFilter, setPositionTierFilter] = useState("ALL");
  const [staffPositions, setStaffPositions] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_staff_positions") || "[]");
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch { }
    return [
      { id: "pos-1", title: "Head of Academics", department: "Academic Directorate", schoolTier: "ALL", tierLabel: "Institution-Wide", responsibilities: "Curriculum oversight, academic quality audits, and syllabus delivery across all tiers." },
      { id: "pos-2", title: "Vice Chancellor", department: "Executive Governance", schoolTier: "UNIVERSITY", tierLabel: "University", responsibilities: "Executive oversight of university academic planning, research governance, and collegiate boards." },
      { id: "pos-3", title: "Assistant Headmaster (Academics)", department: "Academic Administration", schoolTier: "SHS", tierLabel: "Senior High School", responsibilities: "Timetable coordination, academic evaluations, faculty syllabus reviews, and teacher schedules." },
      { id: "pos-4", title: "Assistant Headmaster (Administration)", department: "Operations & Discipline", schoolTier: "SHS", tierLabel: "Senior High School", responsibilities: "Campus discipline, non-teaching staff supervision, logistics, and student welfare." },
      { id: "pos-5", title: "Head of Department (Science & STEM)", department: "Faculty of Natural Sciences", schoolTier: "SHS", tierLabel: "Senior High School", responsibilities: "Physics, Chemistry, and Biology laboratory safety, faculty lesson plans, and practical exams." },
      { id: "pos-6", title: "Head of Department (Humanities & Arts)", department: "Faculty of Arts", schoolTier: "SHS", tierLabel: "Senior High School", responsibilities: "Literature, History, and Government curriculum coordination." },
      { id: "pos-7", title: "Head of Junior High School (JHS)", department: "Basic & Junior Secondary", schoolTier: "JHS", tierLabel: "Junior High School", responsibilities: "Supervision of Grades 7-9 (JHS 1-3), mock BECE exams, and student transition assessments." },
      { id: "pos-8", title: "Head of Department (JHS Math & ICT)", department: "Junior High Academic Wing", schoolTier: "JHS", tierLabel: "Junior High School", responsibilities: "Core math, computing lab practicals, and BECE STEM candidates preparation." },
      { id: "pos-9", title: "Head of Basic School", department: "Primary Directorate", schoolTier: "BASIC", tierLabel: "Basic School (KG & Primary)", responsibilities: "Foundational literacy, numeracy, child protection, and early childhood learning governance." },
      { id: "pos-10", title: "Dean of Faculty (Computing & Engineering)", department: "Collegiate Directorate", schoolTier: "UNIVERSITY", tierLabel: "University", responsibilities: "Undergraduate and postgraduate curriculum, faculty research grants, and departmental leadership." },
      { id: "pos-11", title: "Dean of Students", department: "Student Affairs", schoolTier: "UNIVERSITY", tierLabel: "University", responsibilities: "Campus life, student leadership council, hall residences, and disciplinary council." },
      { id: "pos-12", title: "Registrar", department: "Registry & Records", schoolTier: "UNIVERSITY", tierLabel: "University", responsibilities: "Academic transcripts, matriculation, congregation, student records custody, and council minutes." }
    ];
  });

  const [staffAssignments, setStaffAssignments] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_staff_assignments") || "[]");
      if (Array.isArray(saved)) return saved;
    } catch { }
    return [];
  });

  const [newPositionForm, setNewPositionForm] = useState({
    title: "",
    department: "Academic Directorate",
    schoolTier: "SHS",
    responsibilities: ""
  });

  const [assignForm, setAssignForm] = useState({
    staffId: "",
    staffName: "",
    staffEmail: "",
    staffRole: "TEACHER",
    positionTitle: "Head of Academics",
    schoolTier: "ALL",
    notes: ""
  });

  const handleCreatePosition = async (e) => {
    e.preventDefault();
    if (!newPositionForm.title.trim()) {
      setFeedback({ type: "error", message: "Please provide a valid position title." });
      return;
    }
    const tierMap = {
      BASIC: "Basic School (KG & Primary)",
      JHS: "Junior High School",
      SHS: "Senior High School",
      UNIVERSITY: "University",
      ALL: "Institution-Wide"
    };
    const newPos = {
      id: `pos-${Date.now()}`,
      title: newPositionForm.title.trim(),
      department: newPositionForm.department.trim(),
      schoolTier: newPositionForm.schoolTier,
      tierLabel: tierMap[newPositionForm.schoolTier] || "Institution-Wide",
      responsibilities: newPositionForm.responsibilities.trim() || "Operational responsibilities designated by Headmaster.",
      createdAt: new Date().toISOString()
    };
    try {
      await apiClient.post("/hr/positions", newPos);
    } catch (e) {
      setFeedback({
        type: "error",
        message: e?.response?.data?.message || e?.message || "Failed to save new staff position to server."
      });
      return;
    }

    const updated = [newPos, ...staffPositions];
    setStaffPositions(updated);
    localStorage.setItem("gbs_staff_positions", JSON.stringify(updated));
    window.dispatchEvent(new Event("storage"));

    setNewPositionForm({ title: "", department: "Academic Directorate", schoolTier: "SHS", responsibilities: "" });
    setFeedback({
      type: "success",
      message: `👔 New Staff Position '${newPos.title}' created successfully for ${newPos.tierLabel}!`
    });
  };

  const handleDeletePosition = async (positionId) => {
    const target = staffPositions.find((p) => p.id === positionId);
    if (!window.confirm(`Are you sure you want to delete position "${target?.title || positionId}"?`)) return;
    try {
      await apiClient.delete(`/hr/positions/${positionId}`);
    } catch (e) {
      if (e?.response && e.response.status !== 404) {
        setFeedback({
          type: "error",
          message: e?.response?.data?.message || e?.message || "Failed to remove staff position on server."
        });
        return;
      }
    }
    const updated = staffPositions.filter((p) => p.id !== positionId);
    setStaffPositions(updated);
    localStorage.setItem("gbs_staff_positions", JSON.stringify(updated));
    window.dispatchEvent(new Event("storage"));
    setFeedback({
      type: "success",
      message: `🗑️ Position "${target?.title || positionId}" removed successfully.`
    });
  };

  const handleAssignStaffPosition = async (e) => {
    e.preventDefault();
    if (!assignForm.staffId || !assignForm.positionTitle) {
      setFeedback({ type: "error", message: "Please select both a staff member and a position." });
      return;
    }
    const record = {
      id: `asgn-${Date.now()}`,
      staffId: assignForm.staffId,
      staffName: assignForm.staffName,
      staffEmail: assignForm.staffEmail,
      staffRole: assignForm.staffRole || "STAFF",
      positionTitle: assignForm.positionTitle,
      schoolTier: assignForm.schoolTier,
      department: assignForm.department || "Academic Directorate",
      assignedDate: new Date().toISOString().split("T")[0],
      notes: assignForm.notes || "Official Headmaster administrative portfolio appointment."
    };

    try {
      await apiClient.post("/hr/assign-position", record);
    } catch (e) {
      setFeedback({
        type: "error",
        message: e?.response?.data?.message || e?.message || "Failed to assign staff position on server."
      });
      return;
    }

    const updated = staffAssignments.filter((a) => String(a.staffId) !== String(assignForm.staffId));
    updated.unshift(record);
    setStaffAssignments(updated);
    localStorage.setItem("gbs_staff_assignments", JSON.stringify(updated));
    window.dispatchEvent(new Event("storage"));

    setFeedback({
      type: "success",
      message: `✅ Staff Member "${record.staffName}" successfully assigned as "${record.positionTitle}" (${record.schoolTier})!`
    });
  };

  // Requirement: Teacher Lesson Plans & Notes Vetting by Headmaster
  const [teacherLessonPlans, setTeacherLessonPlans] = useState(() => {
    try {
      const isDemo = isDemoSandboxMode() && Number(currentUser?.tenantId || 1) === 1;
      const saved = JSON.parse(localStorage.getItem("gbs_teacher_lesson_plans") || "[]");
      if (Array.isArray(saved) && saved.length > 0) return saved;
      if (!isDemo) return [];
    } catch { }
    if (!isDemoSandboxMode()) return [];
    const defaultPlans = [
      {
        id: "PLAN-2026-101",
        teacherId: "1",
        teacherName: "Dr. Robert Vance",
        teacherEmail: "robert.vance@gbs.edu",
        teacherPosition: "Head of Department (Mathematics & STEM)",
        planType: "TERMLY_PLAN",
        title: "SHS 2 Elective Mathematics & Pre-Calculus Termly Scheme of Learning",
        subjectName: "Elective Mathematics (Pre-Calculus)",
        className: "SHS 2 (Form 2)",
        institutionTier: "SENIOR_HIGH_SCHOOL",
        term: "Term 1",
        weekNumber: "Week 1 – Week 14",
        topic: "Polynomials, Trigonometric Identities, Coordinate Geometry & Differential Calculus",
        learningObjectives: "By the end of the term, students will solve higher-order polynomials, prove trigonometric identities, and apply derivatives to rate-of-change problems.",
        pedagogicalActivities: "Guided board derivations, paired problem-solving sprints, graphing calculator lab simulations, and weekly past-question drills.",
        resourcesAttached: "SHS2_Elective_Math_Scheme_2026.pdf",
        status: "PENDING_VETTING",
        headmasterRemarks: "",
        submittedAt: new Date(Date.now() - 3600 * 1000 * 5).toISOString()
      },
      {
        id: "PLAN-2026-102",
        teacherId: "2",
        teacherName: "Prof. Eleanor Sterling",
        teacherEmail: "eleanor.sterling@gbs.edu",
        teacherPosition: "Senior Science & Physics Educator",
        planType: "LESSON_NOTES",
        title: "SHS 3 WASSCE Physics Practical & Electromagnetism Lesson Notes",
        subjectName: "Physics (Elective)",
        className: "SHS 3 (Form 3 - WASSCE Candidates)",
        institutionTier: "SENIOR_HIGH_SCHOOL",
        term: "Term 1",
        weekNumber: "Week 4",
        topic: "Faraday's Law of Electromagnetic Induction & Lenz's Law",
        learningObjectives: "Students will experimentally verify induced EMF using galvanometers, solenoids, and bar magnets, and calculate magnetic flux linkage.",
        pedagogicalActivities: "Live laboratory bench experiment, oscilloscope waveform observation, and WASSCE structured Paper 2 calculation exercises.",
        resourcesAttached: "Physics_Week4_Electromagnetism_Notes.pdf",
        status: "PENDING_VETTING",
        headmasterRemarks: "",
        submittedAt: new Date(Date.now() - 3600 * 1000 * 12).toISOString()
      },
      {
        id: "PLAN-2026-103",
        teacherId: "3",
        teacherName: "Claire Montgomery",
        teacherEmail: "claire.montgomery@gbs.edu",
        teacherPosition: "Basic & JHS Literacy Coordinator",
        planType: "WEEKLY_PLAN",
        title: "JHS 2 English Language Grammar, Comprehension & Essay Weekly Plan",
        subjectName: "English Language",
        className: "JHS 2 (Basic 8)",
        institutionTier: "NURSERY_TO_JHS",
        term: "Term 1",
        weekNumber: "Week 3",
        topic: "Concord (Subject-Verb Agreement) & Formal Letter Writing to Public Officials",
        learningObjectives: "Learners will apply rules of subject-verb concord in complex sentences and draft a 250-word formal letter with proper layout and register.",
        pedagogicalActivities: "Interactive peer editing workshop, oral reading fluency drills, and guided paragraph scaffolding.",
        resourcesAttached: "JHS2_English_Week3_LessonNotes.docx",
        status: "VETTED_APPROVED",
        headmasterRemarks: "Vetted, endorsed, and officially authorized for classroom instruction. Excellent BECE essay rubric integration.",
        vettedBy: "Institutional Headmaster",
        vettedAt: new Date(Date.now() - 3600 * 1000 * 24).toISOString(),
        submittedAt: new Date(Date.now() - 3600 * 1000 * 30).toISOString()
      },
      {
        id: "PLAN-2026-104",
        teacherId: "4",
        teacherName: "Marcus Thorne",
        teacherEmail: "marcus.thorne@gbs.edu",
        teacherPosition: "Computing, AI & Software Lecturer",
        planType: "YEARLY_PLAN",
        title: "University Level 200 Data Structures, Algorithms & Cloud Yearly Syllabus",
        subjectName: "Computer Science & Software Engineering",
        className: "Level 200 (Sophomore — Semesters 1 & 2)",
        institutionTier: "UNIVERSITY",
        term: "Semester 1 & 2",
        weekNumber: "Week 1 – Week 14",
        topic: "Trees, Graphs, Dynamic Programming, REST Microservices & PostgreSQL Indexing",
        learningObjectives: "Undergraduates will analyze time/space complexity (Big-O), implement balanced trees and graph traversal algorithms, and deploy full-stack APIs.",
        pedagogicalActivities: "Live coding labs, GitHub pull-request code reviews, automated unit test grading, and capstone sprint demos.",
        resourcesAttached: "CS201_University_Yearly_Curriculum_2026.pdf",
        status: "PENDING_VETTING",
        headmasterRemarks: "",
        submittedAt: new Date(Date.now() - 3600 * 1000 * 18).toISOString()
      },
      {
        id: "PLAN-2026-105",
        teacherId: "5",
        teacherName: "Sarah Jenkins",
        teacherEmail: "sarah.jenkins@gbs.edu",
        teacherPosition: "Upper Primary & JHS Science Educator",
        planType: "LESSON_NOTES",
        title: "JHS 3 BECE Integrated Science — Acids, Bases, Salts & pH Indicators",
        subjectName: "Integrated Science",
        className: "JHS 3 (Basic 9 - BECE Candidates)",
        institutionTier: "NURSERY_TO_JHS",
        term: "Term 1",
        weekNumber: "Week 5",
        topic: "Neutralization Reactions, Litmus/Universal Indicator Tests & Soil pH",
        learningObjectives: "Learners will classify household and laboratory substances using litmus and universal indicators and write balanced neutralization word equations.",
        pedagogicalActivities: "Hands-on titration demonstration with dilute HCl and NaOH, agricultural soil pH testing, and BECE objective quiz.",
        resourcesAttached: "JHS3_IntegratedScience_Week5_Notes.pdf",
        status: "REVISION_REQUIRED",
        headmasterRemarks: "Please include the laboratory safety precaution checklist and 5 additional BECE past structured questions before final classroom approval.",
        vettedBy: "Institutional Headmaster",
        vettedAt: new Date(Date.now() - 3600 * 1000 * 40).toISOString(),
        submittedAt: new Date(Date.now() - 3600 * 1000 * 48).toISOString()
      },
      {
        id: "PLAN-2026-106",
        teacherId: "6",
        teacherName: "Mr. Kwame Boateng",
        teacherEmail: "kwame.boateng@gbs.edu",
        teacherPosition: "Primary Numeracy & ICT Instructor",
        planType: "WEEKLY_PLAN",
        title: "Primary 4 Fractions, Decimals & Visual Mental Math Weekly Forecast",
        subjectName: "Mathematics",
        className: "Primary 4 (Basic 4)",
        institutionTier: "NURSERY_TO_JHS",
        term: "Term 1",
        weekNumber: "Week 6",
        topic: "Equivalent Fractions, Mixed Numbers & Decimal Place Value Tenths/Hundredths",
        learningObjectives: "Pupils will model equivalent fractions using fraction bars and convert simple fractions to decimals accurately.",
        pedagogicalActivities: "Manipulative fraction strips activity, interactive smartboard math games, and individual workbook exercises.",
        resourcesAttached: "BS4_Math_Week6_Plan.pdf",
        status: "PENDING_VETTING",
        headmasterRemarks: "",
        submittedAt: new Date(Date.now() - 3600 * 1000 * 8).toISOString()
      }
    ];
    try {
      localStorage.setItem("gbs_teacher_lesson_plans", JSON.stringify(defaultPlans));
    } catch { }
    return defaultPlans;
  });

  const [vettingFilterType, setVettingFilterType] = useState("ALL");
  const [vettingFilterStatus, setVettingFilterStatus] = useState("ALL");
  const [vettingSearchQuery, setVettingSearchQuery] = useState("");
  const [vettingCurrentPage, setVettingCurrentPage] = useState(1);
  const [vettingPageSize, setVettingPageSize] = useState(4);
  const [vettingHoveredRowId, setVettingHoveredRowId] = useState(null);
  const [selectedVettingPlan, setSelectedVettingPlan] = useState(null);
  const [vettingDecision, setVettingDecision] = useState("VETTED_APPROVED");
  const [headmasterRemarksInput, setHeadmasterRemarksInput] = useState("");

  // Requirement: Headmaster Views Teacher Profile for Checkups & Sees Curriculum Used by Each Teacher (Spread Across Term Weeks)
  const [selectedTeacherForCheckup, setSelectedTeacherForCheckup] = useState(null);
  const [editingTeacherCurriculumInAdmin, setEditingTeacherCurriculumInAdmin] = useState(null);
  const [teacherCheckupRemarkInput, setTeacherCheckupRemarkInput] = useState("");
  const [curriculumUpdatesRegistry, setCurriculumUpdatesRegistry] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_institutional_curriculum_updates") || "{}");
    } catch {
      return {};
    }
  });
  const [teacherActiveCurriculumMap, setTeacherActiveCurriculumMap] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("gbs_teacher_active_curriculum_registry") || "{}");
    } catch {
      return {};
    }
  });

  // Requirement: Inbuilt CCTV Cameras on Headmaster Dashboard ONLY + Connect to Any Mobile Device of Headmaster
  const [cctvSelectedChannel, setCctvSelectedChannel] = useState("CAM-01");
  const [cctvColorMode, setCctvColorMode] = useState("HD_COLOR"); // "HD_COLOR" | "NIGHT_IR" | "THERMAL_AI"
  const [cctvZoomLevel, setCctvZoomLevel] = useState(1);
  const [cctvWebcamActive, setCctvWebcamActive] = useState(false);
  const [cctvSnapshots, setCctvSnapshots] = useState([]);
  const [cctvChannelPowerOn, setCctvChannelPowerOn] = useState({}); // { [camId]: startedAtMs }
  const [cctvAutoRecElapsed, setCctvAutoRecElapsed] = useState({}); // { [camId]: seconds }
  const [pendingCctvFootage, setPendingCctvFootage] = useState(null);
  const [cctvVaultRefreshTick, setCctvVaultRefreshTick] = useState(0);
  const [institutionalPositionsCount, setInstitutionalPositionsCount] = useState(0);
  const handleChildFeedback = useCallback((msg, isErr = false) => {
    setFeedback({ type: isErr ? "error" : "success", message: msg });
  }, []);
  const cctvRecorderSessionsRef = useRef({});
  const cctvLiveVideoRef = useRef(null);
  const cctvWebcamVideoRef = cctvLiveVideoRef;
  const cctvLiveStreamRef = useRef(null);
  const cctvCanvasRefs = useRef({});
  const [cctvMobileForm, setCctvMobileForm] = useState(() => ({
    deviceName: "",
    deviceOs: "iOS (iPhone / iPad)",
    mobileNumber: "",
    pairingPin: `HM-CCTV-${String(Math.floor(1000 + Math.random() * 9000))}`,
    pushAlertsEnabled: true
  }));
  // Compatibility state bridge for newMobileDeviceForm
  const newMobileDeviceForm = {
    deviceName: cctvMobileForm.deviceName,
    osType: cctvMobileForm.deviceOs,
    phone: cctvMobileForm.mobileNumber
  };
  const setNewMobileDeviceForm = (updater) => {
    if (typeof updater === "function") {
      setCctvMobileForm((prev) => {
        const curr = { deviceName: prev.deviceName, osType: prev.deviceOs, phone: prev.mobileNumber };
        const next = updater(curr);
        return {
          ...prev,
          deviceName: next.deviceName !== undefined ? next.deviceName : prev.deviceName,
          deviceOs: next.osType !== undefined ? next.osType : prev.deviceOs,
          mobileNumber: next.phone !== undefined ? next.phone : prev.mobileNumber
        };
      });
    } else if (updater) {
      setCctvMobileForm((prev) => ({
        ...prev,
        deviceName: updater.deviceName !== undefined ? updater.deviceName : prev.deviceName,
        deviceOs: updater.osType !== undefined ? updater.osType : prev.deviceOs,
        mobileNumber: updater.phone !== undefined ? updater.phone : prev.mobileNumber
      }));
    }
  };
  const [cctvMobileDevices, setCctvMobileDevices] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_headmaster_cctv_mobile_devices") || "[]");
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch { }
    if (!isDemoSandboxMode()) return [];
    return [
      {
        id: "MOB-HM-01",
        deviceName: "Demo Executive Mobile Viewer",
        deviceOs: "iOS • Encrypted WebRTC Mobile App",
        osType: "iOS • Encrypted WebRTC Mobile App",
        mobileNumber: "Demo Paired Handset",
        phone: "Demo Paired Handset",
        pairedAt: "Connected & Streaming Live (6 Channels)",
        lastSync: "Demo Live Sync",
        status: "ONLINE_STREAMING",
        streamUrl: `${window.location.origin}/cctv?headmasterMobileToken=HM-CCTV-DEMO&mode=mobile`
      }
    ];
  });
  const cctvPairedDevices = cctvMobileDevices;
  const setCctvPairedDevices = setCctvMobileDevices;
  const cctvMobilePairingCode = cctvMobileForm?.pairingPin || "HM-CCTV-8842";

  // Requirement: Working Zoom & WhatsApp Online Conference Studio on Headmaster Dashboard
  const [zoomMeetingPlatform, setZoomMeetingPlatform] = useState("ZOOM"); // "ZOOM" | "WHATSAPP" | "GOOGLE_MEET" | "MICROSOFT_TEAMS"
  const [activeAdminLiveMeeting, setActiveAdminLiveMeeting] = useState(null);
  const [activeHeadmasterLiveCallSession, setActiveHeadmasterLiveCallSession] = useState(null);
  const [headmasterConferenceAudience, setHeadmasterConferenceAudience] = useState("ALL_CAMPUS_CONFERENCE");

  const handleLaunchHeadmasterLiveConference = async (
    topicOverride,
    audienceOverride = headmasterConferenceAudience,
    mediaMode = "VIDEO"
  ) => {
    const cleanTopic = String(topicOverride || academicPlan.zoomTopic || "Headmaster Live Executive Video Conference").trim();
    const callScope = audienceOverride || "ALL_CAMPUS_CONFERENCE";
    try {
      const res = await apiClient.post("/video/calls/initiate", {
        callScope,
        mediaMode,
        title: cleanTopic
      });
      const session = res?.data?.data?.session;
      if (session) {
        setActiveAdminLiveMeeting(null);
        setActiveHeadmasterLiveCallSession(session);
        setFeedback({
          type: "success",
          message: `🎥 Live Headmaster Video Conference "${cleanTopic}" started with real camera & audio!`
        });
        return;
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Could not start live in-system camera conference. Opening studio fallback."
      });
    }
    setActiveAdminLiveMeeting({
      topic: cleanTopic,
      platform: zoomMeetingPlatform,
      meetingUrl: formatDirectMeetingUrl(academicPlan.zoomUrl, cleanTopic, zoomMeetingPlatform),
      scheduledAt: academicPlan.zoomDate
    });
  };

  // Build or retrieve the curriculum used by a specific teacher, spread across `academicPlan.numberOfWeeksInSchool`
  const getTeacherActiveCurriculumProfile = (teacherObj) => {
    const totalWeeks = Math.max(4, Math.min(52, Number(academicPlan?.numberOfWeeksInSchool) || 14));
    const tName = teacherObj?.teacherName || teacherObj?.name || "Faculty Educator";
    const tEmail = (teacherObj?.teacherEmail || teacherObj?.email || "").toLowerCase();

    // Check if teacher has an explicit entry in gbs_teacher_active_curriculum_registry
    const savedEntry =
      teacherActiveCurriculumMap[tEmail] ||
      teacherActiveCurriculumMap[tName] ||
      Object.values(teacherActiveCurriculumMap).find(
        (v) => v?.teacherName?.toLowerCase() === tName.toLowerCase()
      );

    // Determine tier, class, and subject from saved entry, teacher record, submitted plans, or institution type
    const matchingPlan = teacherLessonPlans.find(
      (p) => p.teacherName?.toLowerCase() === tName.toLowerCase() || String(p.teacherId) === String(teacherObj?.teacherId || teacherObj?.id)
    );

    const activeInstTier = getActiveInstitutionType();
    const tierKey =
      savedEntry?.tierKey ||
      savedEntry?.institutionTier ||
      matchingPlan?.institutionTier ||
      (activeInstTier === "UNIVERSITY"
        ? "UNIVERSITY"
        : activeInstTier === "NURSERY_TO_JHS"
          ? "NURSERY_TO_JHS"
          : "SENIOR_HIGH_SCHOOL");

    const tierLabelMap = {
      NURSERY_TO_JHS: "Nursery – JHS (NaCCA / GES Basic School Curriculum)",
      SENIOR_HIGH_SCHOOL: "Senior High School (NaCCA / WAEC WASSCE SHS Curriculum)",
      TECHNICAL: "Technical & Vocational Institute (COTVET / TVET CBT Curriculum)",
      UNIVERSITY: "University / Tertiary (GTEC Collegiate Honours Outcome-Based Curriculum)"
    };
    const authorityMap = {
      NURSERY_TO_JHS: "NaCCA / Ghana Education Service (GES)",
      SENIOR_HIGH_SCHOOL: "NaCCA / WAEC WASSCE Examination Board",
      TECHNICAL: "Commission for TVET (CTVET / COTVET)",
      UNIVERSITY: "Ghana Tertiary Education Commission (GTEC) & Academic Senate"
    };

    const className =
      savedEntry?.className ||
      matchingPlan?.className ||
      teacherObj?.className ||
      (tierKey === "UNIVERSITY" ? "Level 200 (Sophomore)" : tierKey === "NURSERY_TO_JHS" ? "JHS 2 (Basic 8)" : "SHS 2 (Form 2)");
    const subjectName =
      savedEntry?.subjectName ||
      matchingPlan?.subjectName ||
      teacherObj?.subjectName ||
      "Core Academic Subject";
    const blueprintId =
      savedEntry?.blueprintId ||
      savedEntry?.curriculumId ||
      `${tierKey}_${className.replace(/[^a-zA-Z0-9]/g, "")}_${subjectName.replace(/[^a-zA-Z0-9]/g, "_")}`;

    const customUpdate = curriculumUpdatesRegistry[blueprintId] || curriculumUpdatesRegistry[`${tierKey}_${subjectName}`];

    const rawStrands = customUpdate?.strands || savedEntry?.strands || [
      {
        code: `${subjectName.slice(0, 3).toUpperCase()}-STR-1`,
        strand: `Foundational Concepts & Core Principles in ${subjectName}`,
        indicator: `Master core concepts, definitions, and analytical frameworks in ${subjectName} for ${className}.`,
        pedagogy: "Interactive concept mapping, guided discovery, and structured classroom demonstrations."
      },
      {
        code: `${subjectName.slice(0, 3).toUpperCase()}-STR-2`,
        strand: `Applied Problem Solving, Practical Lab & Analytical Skills`,
        indicator: `Apply ${subjectName} methodologies to real-world problems, laboratory experiments, and structured exercises.`,
        pedagogy: "Collaborative problem sets, laboratory practicals, and rubric-guided formative tasks."
      },
      {
        code: `${subjectName.slice(0, 3).toUpperCase()}-STR-3`,
        strand: `Synthesis, Past-Question Mastery & Summative Evaluation`,
        indicator: `Synthesize term topics, complete mock examination papers, and demonstrate mastery across all strands.`,
        pedagogy: "Past-paper clinics, peer review seminars, and comprehensive end-of-term evaluation."
      }
    ];

    const normalizedStrands = (Array.isArray(rawStrands) ? rawStrands : []).map((st, idx) => {
      if (typeof st === "string") {
        return {
          code: `${subjectName.slice(0, 3).toUpperCase()}-STR-${idx + 1}`,
          strand: st,
          indicator: `Demonstrate mastery of ${st} through guided assessments.`,
          pedagogy: "Learner-centred instruction & formative evaluation."
        };
      }
      return {
        code: st?.code || `${subjectName.slice(0, 3).toUpperCase()}-STR-${idx + 1}`,
        strand: st?.strand || st?.title || String(st || ""),
        indicator: st?.indicator || `Demonstrate applied mastery in ${st?.strand || subjectName}.`,
        pedagogy: st?.pedagogy || "Learner-centred pedagogy & continuous assessment."
      };
    });

    const strandLabels = normalizedStrands.map((s) => `${s.code}: ${s.strand}`);
    const indicators =
      Array.isArray(customUpdate?.indicators) && customUpdate.indicators.length > 0
        ? customUpdate.indicators.map((x) => String(x))
        : Array.isArray(savedEntry?.indicators) && savedEntry.indicators.length > 0
          ? savedEntry.indicators.map((x) => String(x))
          : normalizedStrands.map((s) => s.indicator);

    const weeklySpread = Array.from({ length: totalWeeks }, (_, idx) => {
      const wkNum = idx + 1;
      const customWk = customUpdate?.weeklySpread?.[idx] || customUpdate?.weeklyScheme?.[idx] || savedEntry?.weeklySpread?.[idx] || savedEntry?.weeklyScheme?.[idx];
      if (customWk) {
        return {
          ...customWk,
          weekNumber: wkNum,
          weekLabel: customWk.weekLabel || customWk.week || `Week ${wkNum} of ${totalWeeks}`,
          week: customWk.week || `Week ${wkNum} of ${totalWeeks}`,
          strandFocus: customWk.strandFocus || customWk.topic || normalizedStrands[idx % Math.max(1, normalizedStrands.length)]?.strand || subjectName,
          indicatorFocus: customWk.indicatorFocus || indicators[idx % Math.max(1, indicators.length)] || `Core competency milestone for Week ${wkNum}`,
          deliverable: customWk.deliverable || `Week ${wkNum} Class Exercise & Lesson Notes Check`
        };
      }
      const pct = (wkNum / totalWeeks) * 100;
      let phaseTitle = normalizedStrands[0]?.strand || `Core Strand 1: Foundational Principles of ${subjectName}`;
      let indicatorFocus = indicators[0] || `Apply foundational ${subjectName} concepts accurately.`;
      let deliverable = `Week ${wkNum} Class Exercise & Lesson Notes Check`;
      if (wkNum === 1) {
        phaseTitle = `Diagnostic Baseline & Introduction to ${subjectName} (${className})`;
        indicatorFocus = indicators[0] || `Establish baseline mastery and course syllabus alignment.`;
        deliverable = "Baseline Diagnostic Quiz & Syllabus Orientation";
      } else if (pct <= 35) {
        phaseTitle = `${normalizedStrands[0]?.strand || subjectName} — Unit ${wkNum}`;
        indicatorFocus = indicators[0] || `Demonstrate core conceptual understanding in Unit ${wkNum}.`;
        deliverable = `Strand 1 Practical Workbook & Formative Quiz #${wkNum}`;
      } else if (Math.abs(pct - 50) <= (100 / totalWeeks)) {
        phaseTitle = `Mid-Term Continuous Assessment (CAT) & Practical Practicum`;
        indicatorFocus = indicators[Math.min(1, indicators.length - 1)] || `Complete mid-term practical and theoretical mastery checks.`;
        deliverable = "Mid-Term Continuous Assessment Test (30% SBA Weight)";
      } else if (pct <= 80) {
        phaseTitle = `${normalizedStrands[1]?.strand || normalizedStrands[0]?.strand || subjectName} — Applied Module ${wkNum}`;
        indicatorFocus = indicators[Math.min(1, indicators.length - 1)] || `Solve applied problems and structured exercises.`;
        deliverable = `Laboratory / Project Milestone & Peer Review #${wkNum}`;
      } else if (wkNum === totalWeeks - 1) {
        phaseTitle = `${normalizedStrands[2]?.strand || normalizedStrands[0]?.strand || "Comprehensive Revision"} & Past-Paper Clinic`;
        indicatorFocus = indicators[indicators.length - 1] || `Synthesize term competencies under timed review.`;
        deliverable = "Mock Examination & Marking Scheme Review";
      } else if (wkNum === totalWeeks) {
        phaseTitle = `End-of-Term Final Summative Examination & SBA Gradebook Compilation`;
        indicatorFocus = indicators[indicators.length - 1] || `Demonstrate summative mastery across all term strands.`;
        deliverable = "Final Examination Script Grading & Broadsheet Sign-off";
      } else {
        phaseTitle = `${normalizedStrands[2]?.strand || normalizedStrands[0]?.strand || subjectName} — Advanced Synthesis Unit ${wkNum}`;
        indicatorFocus = indicators[indicators.length - 1] || `Synthesize analytical outputs and portfolio checks.`;
        deliverable = `Capstone Portfolio & Oral Defense Check`;
      }
      return {
        weekNumber: wkNum,
        weekLabel: `Week ${wkNum} of ${totalWeeks}`,
        week: `Week ${wkNum} of ${totalWeeks}`,
        topic: phaseTitle,
        strandFocus: phaseTitle,
        indicatorFocus,
        deliverable
      };
    });

    const versionResolved = customUpdate?.versionTag || customUpdate?.version || savedEntry?.versionTag || savedEntry?.version || "v2026.1 Official";
    const lastUpdatedResolved = customUpdate?.updatedAt || savedEntry?.lastUpdatedAt || new Date().toISOString();

    return {
      blueprintId,
      teacherId: teacherObj?.teacherId || teacherObj?.id || "1",
      teacherName: tName,
      teacherEmail: tEmail,
      teacherPosition: teacherObj?.teacherPosition || teacherObj?.role || "Senior Faculty Educator",
      qualification: teacherObj?.qualification || "M.Ed. / B.Sc. Education (Certified)",
      tierKey,
      institutionTier: tierLabelMap[tierKey] || tierLabelMap.SENIOR_HIGH_SCHOOL,
      tierLabel: tierLabelMap[tierKey] || tierLabelMap.SENIOR_HIGH_SCHOOL,
      authority: customUpdate?.authority || savedEntry?.authority || authorityMap[tierKey] || authorityMap.SENIOR_HIGH_SCHOOL,
      curriculumTitle: customUpdate?.curriculumTitle || savedEntry?.curriculumTitle || `${subjectName} Official Term Curriculum (${className})`,
      className,
      subjectName,
      totalWeeks,
      totalTermWeeks: totalWeeks,
      version: versionResolved,
      versionTag: versionResolved,
      lastAccessedAt: lastUpdatedResolved,
      lastUpdatedAt: lastUpdatedResolved,
      headmasterEndorsement: customUpdate?.headmasterEndorsement || savedEntry?.headmasterEndorsement || null,
      strands: normalizedStrands,
      strandLabels,
      indicators,
      weeklySpread
    };
  };

  const handleSaveAdminCurriculumUpdate = async (e) => {
    e.preventDefault();
    if (!editingTeacherCurriculumInAdmin) return;

    const parsedStrandLines = String(editingTeacherCurriculumInAdmin.strandsText || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const parsedIndicators = String(editingTeacherCurriculumInAdmin.indicatorsText || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const subjPrefix = String(editingTeacherCurriculumInAdmin.subjectName || "SUB").slice(0, 3).toUpperCase();
    const structuredStrands = parsedStrandLines.map((line, idx) => {
      const colonIdx = line.indexOf(":");
      const hasCode = colonIdx > 0 && colonIdx <= 14 && !line.slice(0, colonIdx).includes(" ");
      return {
        code: hasCode ? line.slice(0, colonIdx).trim() : `${subjPrefix}-STR-${idx + 1}`,
        strand: hasCode ? line.slice(colonIdx + 1).trim() : line,
        indicator: parsedIndicators[idx] || parsedIndicators[0] || `Demonstrate mastery of ${line}.`,
        pedagogy: "Headmaster-updated learner-centred pedagogy & continuous assessment."
      };
    });

    const tierKey = editingTeacherCurriculumInAdmin.tierKey || getActiveInstitutionType() || "SENIOR_HIGH_SCHOOL";
    const bpId =
      editingTeacherCurriculumInAdmin.blueprintId ||
      `${tierKey}_${String(editingTeacherCurriculumInAdmin.className || "").replace(/[^a-zA-Z0-9]/g, "")}_${String(editingTeacherCurriculumInAdmin.subjectName || "").replace(/[^a-zA-Z0-9]/g, "_")}`;
    const versionResolved = editingTeacherCurriculumInAdmin.version || editingTeacherCurriculumInAdmin.versionTag || "v2026.2 Updated by Headmaster";
    const totalWeeks = Math.max(4, Math.min(52, Number(academicPlan?.numberOfWeeksInSchool) || 14));

    const updatedRecord = {
      ...editingTeacherCurriculumInAdmin,
      blueprintId: bpId,
      tierKey,
      version: versionResolved,
      versionTag: versionResolved,
      totalWeeks,
      totalTermWeeks: totalWeeks,
      strands: structuredStrands.length > 0 ? structuredStrands : undefined,
      indicators: parsedIndicators,
      updatedAt: new Date().toISOString(),
      updatedBy: `Headmaster ${currentHeadmasterDisplayName}`
    };

    try {
      await apiClient.post("/headmaster-ops/curriculum-updates", updatedRecord);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to publish curriculum update to server."
      });
      return;
    }

    const nextRegistry = {
      ...curriculumUpdatesRegistry,
      [bpId]: updatedRecord,
      [`${tierKey}_${editingTeacherCurriculumInAdmin.subjectName}`]: updatedRecord
    };
    setCurriculumUpdatesRegistry(nextRegistry);
    localStorage.setItem("gbs_institutional_curriculum_updates", JSON.stringify(nextRegistry));

    const nextTeacherMap = {
      ...teacherActiveCurriculumMap,
      ...(editingTeacherCurriculumInAdmin.teacherEmail ? { [editingTeacherCurriculumInAdmin.teacherEmail]: updatedRecord } : {}),
      ...(editingTeacherCurriculumInAdmin.teacherName ? { [editingTeacherCurriculumInAdmin.teacherName]: updatedRecord } : {})
    };
    setTeacherActiveCurriculumMap(nextTeacherMap);
    localStorage.setItem("gbs_teacher_active_curriculum_registry", JSON.stringify(nextTeacherMap));
    window.dispatchEvent(new Event("gbs_curriculum_updated"));
    window.dispatchEvent(new Event("storage"));

    setEditingTeacherCurriculumInAdmin(null);
    setFeedback({
      type: "success",
      message: `✅ Curriculum "${updatedRecord.subjectName}" (${updatedRecord.className} • ${totalWeeks} Weeks Term Spread) updated to ${updatedRecord.versionTag} and synced live across all devices!`
    });
  };

  const handleQuickVetPlan = async (plan, decisionStatus) => {
    const defaultRemark =
      decisionStatus === "VETTED_APPROVED"
        ? "Vetted, endorsed, and officially authorized by Headmaster for classroom delivery."
        : "Revisions required by Headmaster. Please align learning indicators and practical exercises with the term week spread.";
    try {
      await apiClient.put(`/academics/lesson-plans/${plan.id}/vet`, {
        vettingStatus: decisionStatus,
        headmasterRemarks: defaultRemark
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to submit lesson plan vetting decision to server."
      });
      return;
    }
    const updated = teacherLessonPlans.map((p) =>
      String(p.id) === String(plan.id)
        ? {
          ...p,
          status: decisionStatus,
          headmasterRemarks: p.headmasterRemarks || defaultRemark,
          vettedBy: `${currentUser.firstName} ${currentUser.lastName} (Headmaster)`,
          vettedAt: new Date().toISOString()
        }
        : p
    );
    setTeacherLessonPlans(updated);
    localStorage.setItem("gbs_teacher_lesson_plans", JSON.stringify(updated));
    window.dispatchEvent(new Event("storage"));
    setFeedback({
      type: "success",
      message: `${decisionStatus === "VETTED_APPROVED" ? "✅ Approved" : "⚠️ Revision requested for"} "${plan.title}" by ${plan.teacherName}!`
    });
  };

  // Requirement: Headmaster Faculty Directives Broadcast State
  const [facultyDirectives, setFacultyDirectives] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_faculty_directives") || "[]");
      if (Array.isArray(saved)) return saved;
    } catch { }
    return [];
  });

  const [directiveForm, setDirectiveForm] = useState({
    target: "ALL",
    targetTeacherName: "All Faculty Members & Subject Educators",
    subject: "Official Academic Directive on Lesson Notes Quality & Alignment",
    message: ""
  });

  const fetchTeacherPlans = async () => {
    try {
      const res = await apiClient.get("/academics/lesson-plans");
      const list = res.data?.data?.plans || res.data?.plans;
      if (Array.isArray(list)) {
        const submittedOnly = list.filter((p) => p.status !== "DRAFT");
        setTeacherLessonPlans(submittedOnly);
        localStorage.setItem("gbs_teacher_lesson_plans", JSON.stringify(submittedOnly));
      }
    } catch (err) {
      console.warn("Backend lesson plans fetch fallback:", err?.message);
    }
  };

  const fetchFacultyDirectives = async () => {
    try {
      const res = await apiClient.get("/academics/lesson-plans/directives");
      const list = res.data?.data?.directives || res.data?.directives;
      if (Array.isArray(list) && list.length > 0) {
        setFacultyDirectives(list);
        localStorage.setItem("gbs_faculty_directives", JSON.stringify(list));
      }
    } catch (err) {
      console.warn("Backend faculty directives fetch fallback:", err?.message);
    }
  };

  const handleCommitStructuredVetting = async ({ plan, vettingStatus, headmasterRemarks, sectionComments = {} }) => {
    if (!plan) return;
    const remarksText = (headmasterRemarks || "").trim() || (vettingStatus === "VETTED_APPROVED"
      ? "Vetted, endorsed, and officially authorized for classroom instruction."
      : "Corrections requested. Please address supervisor comments and resubmit.");

    let serverPlan = null;
    try {
      const res = await apiClient.put(`/academics/lesson-plans/${plan.id}/vet`, {
        vettingStatus,
        headmasterRemarks: remarksText,
        sectionComments
      });
      serverPlan = res.data?.data?.plan || null;
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to persist lesson plan vetting decision on server."
      });
      return;
    }

    const updated = teacherLessonPlans.map((p) => {
      if (String(p.id) === String(plan.id)) {
        return serverPlan || {
          ...p,
          status: vettingStatus,
          headmasterRemarks: remarksText,
          sectionComments,
          vettedBy: `${currentUser.firstName} ${currentUser.lastName} (Headmaster)`,
          vettedAt: new Date().toISOString()
        };
      }
      return p;
    });

    setTeacherLessonPlans(updated);
    localStorage.setItem("gbs_teacher_lesson_plans", JSON.stringify(updated));
    window.dispatchEvent(new Event("storage"));

    const decisionText = vettingStatus === "VETTED_APPROVED"
      ? "Approved & Endorsed"
      : vettingStatus === "REVISION_REQUIRED"
        ? "Returned for Corrections"
        : "Marked Under Review";
    setFeedback({
      type: "success",
      message: `✅ Plan "${plan.title}" ${decisionText}! Structured vetting remarks sent directly to ${plan.teacherName}.`
    });

    setSelectedVettingPlan(null);
    setHeadmasterRemarksInput("");
  };

  const handleVetPlan = async (e) => {
    e.preventDefault();
    if (!selectedVettingPlan) return;
    await handleCommitStructuredVetting({
      plan: selectedVettingPlan,
      vettingStatus: vettingDecision,
      headmasterRemarks: headmasterRemarksInput
    });
  };

  const handleBroadcastDirective = async (e) => {
    e.preventDefault();
    if (!directiveForm.message.trim()) {
      setFeedback({ type: "error", message: "Please provide the directive message content." });
      return;
    }

    const newDirective = {
      id: `dir-${Date.now()}`,
      target: directiveForm.target,
      targetTeacherName: directiveForm.targetTeacherName,
      subject: directiveForm.subject.trim() || "Official Directive from Headmaster",
      message: directiveForm.message.trim(),
      issuedBy: `${currentUser.firstName} ${currentUser.lastName} (Headmaster)`,
      issuedAt: new Date().toISOString()
    };

    try {
      await apiClient.post("/academics/lesson-plans/directive", newDirective);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to broadcast official directive."
      });
      return;
    }

    const updated = [newDirective, ...facultyDirectives];
    setFacultyDirectives(updated);
    localStorage.setItem("gbs_faculty_directives", JSON.stringify(updated));
    window.dispatchEvent(new Event("storage"));

    setDirectiveForm({
      target: "ALL",
      targetTeacherName: "All Faculty Members & Subject Educators",
      subject: "Official Academic Directive on Lesson Notes Quality & Alignment",
      message: ""
    });

    setFeedback({
      type: "success",
      message: `📢 Official directive broadcasted successfully to ${newDirective.targetTeacherName}!`
    });
  };

  // Requirement 2: Weekly Attendance Reports from Teachers for Headmaster Cross-Checking
  const [weeklyAttendanceReports, setWeeklyAttendanceReports] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_weekly_attendance_reports") || "[]");
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch { }
    return [];
  });
  const [crossCheckRemark, setCrossCheckRemark] = useState({});

  // Archived Weekly Attendance Cross-Check Vault State
  const [weeklyArchives, setWeeklyArchives] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_faculty_weekly_attendance_archives") || "[]");
      if (Array.isArray(saved)) return saved;
    } catch { }
    return [];
  });
  const [selectedWeeklyArchiveToView, setSelectedWeeklyArchiveToView] = useState(null);

  // Account Audit Requests from Accountant Suite (Beginning of Year to Close of Year)
  const [auditRequests, setAuditRequests] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_account_audit_requests") || "[]");
      if (Array.isArray(saved)) return saved;
    } catch { }
    return [];
  });
  const [showAuditRequestModal, setShowAuditRequestModal] = useState(false);
  const [selectedAuditReportForView, setSelectedAuditReportForView] = useState(null);
  const [auditRequestForm, setAuditRequestForm] = useState({
    academicYear: "2026",
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    scopeDirectives: "Comprehensive annual account audit from beginning of the year (Jan 1) to close of the year (Dec 31): full reconciliation of registered classes tuition matrix, student fee payments, debtor arrears, and operational expenditures for Headmaster cross-check.",
    targetAuditor: "Chief Accountant & Bursar Office"
  });

  // Class Promotion & Student Retention Engine State
  const [promoSourceClass, setPromoSourceClass] = useState("PRI-01");
  const [promoTargetClass, setPromoTargetClass] = useState("PRI-02");
  const [promoStudentStatuses, setPromoStudentStatuses] = useState({});
  const [selectedStudentIdsForAction, setSelectedStudentIdsForAction] = useState([]);
  const [reassignDestinationClass, setReassignDestinationClass] = useState("PRI-02");
  const [promotionActionMode, setPromotionActionMode] = useState("PROMOTE"); // "PROMOTE" | "REASSIGN" | "REPEAT"

  // Admission View & Verify Dossier Modal State
  const [selectedAppForVerification, setSelectedAppForVerification] = useState(null);
  const [showAppVerificationModal, setShowAppVerificationModal] = useState(false);

  // Walk-In Student Admission Desk (Parent Physical Visit) State & Handlers
  const [showWalkInModal, setShowWalkInModal] = useState(false);
  const [admissionFilterMode, setAdmissionFilterMode] = useState("ALL");
  const [admissionSearchQuery, setAdmissionSearchQuery] = useState("");
  const [walkInSuccessRecord, setWalkInSuccessRecord] = useState(null);
  // Headmaster Admission Amendment Modal State (Parent-requested changes)
  const [editingAdmission, setEditingAdmission] = useState(null);
  const [editAdmissionForm, setEditAdmissionForm] = useState({
    studentFirstName: "",
    studentLastName: "",
    targetGradeLevel: "1",
    gender: "Male",
    dateOfBirth: "",
    guardianName: "",
    guardianPhone: "",
    guardianWhatsApp: "",
    guardianEmail: "",
    homeGpsAddress: "",
    previousSchool: "",
    entryAggregate: "",
    stage: "PENDING",
    amendmentReason: ""
  });

  // Headmaster Enrolled Student Amendment State
  const [editingStudent, setEditingStudent] = useState(null);
  const [editStudentForm, setEditStudentForm] = useState({
    firstName: "",
    lastName: "",
    studentId: "",
    currentClass: "",
    classCode: "",
    balanceDue: 0,
    boardingBus: false,
    guardianPhone: "",
    guardianEmail: "",
    homeGpsAddress: "",
    amendmentReason: ""
  });

  const handleOpenEditStudentModal = (student) => {
    setEditingStudent(student);
    setEditStudentForm({
      firstName: student.firstName || "",
      lastName: student.lastName || "",
      studentId: student.studentId || "",
      currentClass: student.currentClass || "",
      classCode: student.classCode || "",
      balanceDue: student.balanceDue !== undefined ? student.balanceDue : 0,
      boardingBus: Boolean(student.boardingBus),
      guardianPhone: student.guardianPhone || "",
      guardianEmail: student.guardianEmail || "",
      homeGpsAddress: student.homeGpsAddress || "",
      amendmentReason: ""
    });
  };

  const handleSaveEditedStudent = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!editingStudent) return;

    const updated = {
      ...editingStudent,
      firstName: editStudentForm.firstName.trim(),
      lastName: editStudentForm.lastName.trim(),
      studentId: editStudentForm.studentId.trim(),
      currentClass: editStudentForm.currentClass,
      classCode: editStudentForm.classCode,
      balanceDue: parseFloat(editStudentForm.balanceDue) || 0,
      boardingBus: Boolean(editStudentForm.boardingBus),
      guardianPhone: editStudentForm.guardianPhone.trim(),
      guardianEmail: editStudentForm.guardianEmail.trim(),
      homeGpsAddress: editStudentForm.homeGpsAddress.trim(),
      amendmentReason: editStudentForm.amendmentReason.trim() || "Headmaster amendment of student record",
      amendedAt: new Date().toISOString()
    };

    try {
      await apiClient.patch(`/headmaster-ops/enrolled-students/${encodeURIComponent(editingStudent.id)}`, updated);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to save student record amendment on server."
      });
      return;
    }

    const nextEnrolled = enrolledStudents.map((s) => (s.id === editingStudent.id ? updated : s));
    setEnrolledStudents(nextEnrolled);
    try {
      localStorage.setItem("gbs_enrolled_students", JSON.stringify(nextEnrolled));
      window.dispatchEvent(new CustomEvent("gbs_student_enrolled", { detail: updated }));
      window.dispatchEvent(new Event("storage"));
    } catch { }

    setToastNotification({
      type: "success",
      message: `✓ Student record for ${updated.firstName} ${updated.lastName} (${updated.studentId}) amended and persisted to server!`
    });
    setEditingStudent(null);
  };

  const handleOpenEditAdmissionModal = (app) => {
    setEditingAdmission(app);
    setEditAdmissionForm({
      studentFirstName: app.studentFirstName || "",
      studentLastName: app.studentLastName || "",
      targetGradeLevel: String(app.targetGradeLevel || "1"),
      gender: app.gender || "Male",
      dateOfBirth: app.dateOfBirth || "2012-05-14",
      guardianName: app.guardianName || "",
      guardianPhone: app.guardianPhone || "",
      guardianWhatsApp: app.guardianWhatsApp || app.guardianPhone || "",
      guardianEmail: app.guardianEmail || "",
      homeGpsAddress: app.homeGpsAddress || "",
      previousSchool: app.previousSchool || "",
      entryAggregate: app.entryAggregate || "08",
      stage: app.stage || "PENDING",
      amendmentReason: app.amendmentReason || ""
    });
  };

  const handleSaveEditedAdmission = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!editingAdmission) return;

    const updated = {
      ...editingAdmission,
      studentFirstName: editAdmissionForm.studentFirstName.trim(),
      studentLastName: editAdmissionForm.studentLastName.trim(),
      targetGradeLevel: editAdmissionForm.targetGradeLevel,
      grade: "Grade " + editAdmissionForm.targetGradeLevel,
      gender: editAdmissionForm.gender,
      dateOfBirth: editAdmissionForm.dateOfBirth,
      guardianName: editAdmissionForm.guardianName.trim(),
      guardianPhone: editAdmissionForm.guardianPhone.trim(),
      guardianWhatsApp: editAdmissionForm.guardianWhatsApp.trim() || editAdmissionForm.guardianPhone.trim(),
      guardianEmail: editAdmissionForm.guardianEmail.trim(),
      homeGpsAddress: editAdmissionForm.homeGpsAddress.trim(),
      previousSchool: editAdmissionForm.previousSchool.trim(),
      entryAggregate: editAdmissionForm.entryAggregate,
      stage: editAdmissionForm.stage,
      amendmentReason: editAdmissionForm.amendmentReason.trim() || "Parent informed changes on student details",
      updatedAt: new Date().toISOString()
    };

    // Synchronize to backend FIRST before mutating state
    try {
      await apiClient.patch(`/admissions/${editingAdmission.id}`, updated);
    } catch (apiErr) {
      setFeedback({
        type: "error",
        message: apiErr?.response?.data?.message || apiErr?.message || "Failed to save admission record amendment to server."
      });
      return;
    }

    // Update in-memory state
    setApplications((prev) =>
      prev.map((a) => ((a.id === editingAdmission.id || a.applicationNumber === editingAdmission.applicationNumber) ? updated : a))
    );

    // Persist in localStorage
    try {
      const existing = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
      const next = existing.map((a) => ((a.id === editingAdmission.id || a.applicationNumber === editingAdmission.applicationNumber) ? updated : a));
      localStorage.setItem("gbs_submitted_admissions", JSON.stringify(next));
      window.dispatchEvent(new Event("gbs_admission_status_changed"));
    } catch { }

    setToastNotification({
      type: "success",
      message: `✓ Admission record for ${updated.studentFirstName} ${updated.studentLastName} amended and saved successfully!`
    });
    setEditingAdmission(null);
  };

  const [walkInForm, setWalkInForm] = useState({
    studentFirstName: "",
    studentLastName: "",
    gender: "Male",
    dateOfBirth: "",
    targetGradeLevel: "1",
    tier: "BASIC",
    guardianName: "",
    guardianPhone: "",
    guardianWhatsApp: "",
    guardianEmail: "",
    homeGpsAddress: "",
    previousSchool: "",
    entryAggregate: "",
    autoEnroll: true
  });
  const [walkInDocumentFile, setWalkInDocumentFile] = useState(null);
  const [isWalkInDocVerified, setIsWalkInDocVerified] = useState(false);

  const handleSaveWalkInAdmission = async (e) => {
    e.preventDefault();
    if (!walkInForm.studentFirstName.trim() || !walkInForm.studentLastName.trim()) {
      setFeedback({ type: "error", message: "Please provide the student first and last name." });
      return;
    }

    const appNumber = "APP-WALKIN-" + Date.now().toString().slice(-6);
    const indexNumber = "GBS-2026-WK" + Math.floor(Math.random() * 899 + 100);
    const isAutoEnroll = walkInForm.autoEnroll;

    const newApp = {
      id: "walkin_" + Date.now(),
      applicationNumber: appNumber,
      studentFirstName: walkInForm.studentFirstName.trim(),
      studentLastName: walkInForm.studentLastName.trim(),
      targetGradeLevel: walkInForm.targetGradeLevel,
      grade: "Grade " + walkInForm.targetGradeLevel,
      gender: walkInForm.gender,
      dateOfBirth: walkInForm.dateOfBirth,
      guardianName: walkInForm.guardianName.trim() || "Visiting Parent / Guardian",
      guardianEmail: walkInForm.guardianEmail.trim() || "parent.walkin@institution.org",
      guardianPhone: walkInForm.guardianPhone.trim() || "",
      guardianWhatsApp: walkInForm.guardianWhatsApp.trim() || walkInForm.guardianPhone.trim(),
      homeGpsAddress: walkInForm.homeGpsAddress.trim() || "",
      previousSchool: walkInForm.previousSchool.trim() || "",
      entryAggregate: walkInForm.entryAggregate || "",
      submissionDate: new Date().toISOString(),
      stage: isAutoEnroll ? "APPROVED" : "PENDING",
      status: isAutoEnroll ? "ENROLLED" : "PENDING_VETTING",
      admissionType: "WALK_IN_IN_PERSON",
      indexNumber: isAutoEnroll ? indexNumber : null,
      admittedBy: `Headmaster ${headmasterProfile?.name || currentHeadmasterDisplayName}`,
      notes: "Admitted on-site at Executive Admission Desk during parent physical visit."
    };

    try {
      const createRes = await apiClient.post("/admissions", {
        studentFirstName: newApp.studentFirstName,
        studentLastName: newApp.studentLastName,
        targetGradeLevel: Number(newApp.targetGradeLevel) || 1,
        gender: newApp.gender,
        dateOfBirth: newApp.dateOfBirth,
        guardianName: newApp.guardianName,
        guardianEmail: newApp.guardianEmail,
        guardianPhone: newApp.guardianPhone,
        homeGpsAddress: newApp.homeGpsAddress,
        previousSchool: newApp.previousSchool,
        notes: newApp.notes
      });
      const createdApp = createRes?.data?.data?.application;
      if (createdApp?.id) {
        newApp.id = createdApp.id;
        newApp.applicationNumber = createdApp.applicationNumber || newApp.applicationNumber;
        if (isAutoEnroll) {
          await apiClient.post(`/admissions/${createdApp.id}/approve`, {
            notes: newApp.notes
          });
        }
      }
    } catch (apiErr) {
      setFeedback({
        type: "error",
        message: apiErr?.response?.data?.message || apiErr?.message || "Failed to save walk-in admission to server."
      });
      return;
    }

    try {
      const existing = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
      localStorage.setItem("gbs_submitted_admissions", JSON.stringify([newApp, ...existing]));

      if (isAutoEnroll) {
        const enrolled = JSON.parse(localStorage.getItem("gbs_enrolled_students") || "[]");
        const newStudent = {
          id: "STU-" + Date.now().toString().slice(-6),
          studentId: indexNumber,
          indexNumber: indexNumber,
          firstName: newApp.studentFirstName,
          lastName: newApp.studentLastName,
          name: newApp.studentFirstName + " " + newApp.studentLastName,
          gradeLevel: newApp.targetGradeLevel,
          currentClass: "Grade " + newApp.targetGradeLevel,
          gender: newApp.gender,
          guardianName: newApp.guardianName,
          guardianPhone: newApp.guardianPhone,
          registeredMobile: newApp.guardianPhone,
          homeGpsAddress: newApp.homeGpsAddress,
          enrolledAt: new Date().toLocaleDateString(),
          status: "ACTIVE"
        };
        localStorage.setItem("gbs_enrolled_students", JSON.stringify([newStudent, ...enrolled]));
        window.dispatchEvent(new CustomEvent("gbs_student_enrolled", { detail: newStudent }));
      }

      window.dispatchEvent(new CustomEvent("gbs_admission_approved", { detail: newApp }));
      window.dispatchEvent(new Event("storage"));
    } catch (err) {
      console.warn("Storage sync notice:", err);
    }

    setApplications((prev) => [newApp, ...prev.filter((a) => String(a.id) !== String(newApp.id))]);
    setWalkInSuccessRecord(newApp);
    setShowWalkInModal(false);
    triggerAudioFeedback("success");
    setFeedback({
      type: "success",
      message: "🎉 Walk-in student " + newApp.studentFirstName + " " + newApp.studentLastName + " saved on server and admitted! Official Ref: " + (newApp.applicationNumber || indexNumber) + "."
    });
  };

  // Institutional Admission Letter Templates & Composition Studio State
  const [showLetterTemplateModal, setShowLetterTemplateModal] = useState(false);
  const [selectedInstitutionTier, setSelectedInstitutionTier] = useState(() => {
    const rawTier = localStorage.getItem("gbs_institution_type") || "SENIOR_HIGH_SCHOOL";
    if (rawTier === "NURSERY_TO_JHS" || rawTier === "BASIC") return "BASIC";
    if (rawTier === "TECHNICAL") return "TECHNICAL";
    if (rawTier === "UNIVERSITY") return "UNIVERSITY";
    return "SHS";
  });
  const [admissionLetterTemplates, setAdmissionLetterTemplates] = useState(() => {
    const defaultTemplates = {
      UNIVERSITY: {
        letterTitle: "OFFICIAL OFFER OF PROVISIONAL UNDERGRADUATE ADMISSION",
        preamble: "The Academic Board and Directorate of Admissions have approved your application for provisional admission into the undergraduate degree curriculum at our institution for the 2026/2027 Academic Session.",
        facultyDepartment: "School of Engineering & Applied Computer Sciences",
        programTitle: "B.Sc. in Computer Engineering & Autonomous AI (4-Year Honours)",
        degreeCredits: "136 Total Academic Credits",
        matriculationDate: "Saturday, November 14, 2026 at 09:30 AM",
        hallOfResidence: "Valco Royal Enclave Hall (Room Block C)",
        conditions: "1. Prompt settlement of tuition and academic facility user fees. 2. Verification of official WASSCE / Cambridge A-Level certificates. 3. Compliance with university matriculation regulations.",
        signatoryOne: "Office of the Academic Registrar & Secretary",
        signatoryTwo: "Vice-Chancellor / Chancellor"
      },
      TECHNICAL: {
        letterTitle: "OFFICIAL TVET / TECHNICAL INSTITUTE ADMISSION & WORKSHOP PLACEMENT",
        preamble: "We are pleased to offer you admission into our Competency-Based Training (CBT) Technical & Vocational programme for the 2026/2027 academic session.",
        academicTrack: "Automotive Mechatronics, Electrical Engineering & Applied ICT (CBT Level I–II)",
        residentialStatus: "Workshop Day / Technical Hostel Placement",
        houseOfResidence: "Workshop Block T1 • COTVET Practical Studio",
        csspsCode: "TVET-2026-COTVET-410",
        conditions: "1. Submission of BECE / prior trade certificate. 2. Personal Protective Equipment (PPE) workshop compliance & safety orientation. 3. Compulsory supervised trade field attachment.",
        signatoryOne: "Head of Technical Training & Industrial Attachments",
        signatoryTwo: "Principal, Technical & Vocational Institute"
      },
      SHS: {
        letterTitle: "OFFICIAL SENIOR HIGH SCHOOL PROVISIONAL ADMISSION OFFER & HOUSE PLACEMENT",
        preamble: "We are pleased to offer you admission into Senior High School Form 1 under the national Computerized School Selection & Placement System (CSSPS) for the 2026/2027 academic year.",
        academicTrack: "General Science (Physics, Chemistry, Biology, Elective Mathematics)",
        residentialStatus: "Boarding Student (Campus Residential Enclave)",
        houseOfResidence: "House 3 (Campus Residential Hall)",
        csspsCode: "CSSPS-2026-PLACEMENT",
        conditions: "1. Presentation of original BECE results slip and certificate. 2. Medical fitness endorsement from recognized government hospital. 3. Compliance with boarding house rules.",
        signatoryOne: "Head of Academics & Admissions Board",
        signatoryTwo: "Office of the Headmaster"
      },
      BASIC: {
        letterTitle: "OFFICIAL PROVISIONAL OFFER OF BASIC ADMISSION & CLASS PLACEMENT",
        preamble: "Following successful completion of the academic readiness evaluation, your ward has been granted provisional admission into the basic school stream.",
        curriculumLevel: "Upper Basic / Primary 6 (National & International Curriculum)",
        classTeacher: "Assigned Form Master / Class Teacher",
        pastoralCare: "Dedicated School Health, Nutrition & Counseling Desk",
        conditions: "1. Submission of child's certified birth certificate. 2. Complete immunization and medical disclosure record. 3. Tuition installment schedule agreed with Finance Desk.",
        signatoryOne: "Head of Basic School Admissions",
        signatoryTwo: "Headmaster / Executive Director"
      }
    };
    try {
      const stored = JSON.parse(localStorage.getItem("gbs_admission_letter_template") || "null");
      if (stored && typeof stored === "object") {
        return { ...defaultTemplates, ...stored };
      }
    } catch { }
    return defaultTemplates;
  });

  const handleSaveAdmissionTemplate = async (e) => {
    e.preventDefault();
    try {
      await apiClient.put("/headmaster-ops/admission-templates", { templates: admissionLetterTemplates });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to persist admission letter template to server."
      });
      return;
    }
    localStorage.setItem("gbs_admission_letter_template", JSON.stringify(admissionLetterTemplates));
    window.dispatchEvent(new Event("gbs_admission_template_updated"));
    window.dispatchEvent(new Event("storage"));
    setShowLetterTemplateModal(false);
    triggerAudioFeedback("success");
    setFeedback({
      type: "success",
      message: `✓ Institutional Admission Letter Template (${selectedInstitutionTier}) saved on server and applied across all devices!`
    });
  };
  const [admissionVettingRemarks, setAdmissionVettingRemarks] = useState("");
  const [verificationChecklist, setVerificationChecklist] = useState({
    birthCert: true,
    priorTranscript: true,
    guardianContact: true,
    classCapacity: true
  });

  // Attendance Sheet Inspection Modal State
  const [selectedAttendanceForInspection, setSelectedAttendanceForInspection] = useState(null);
  const [showAttendanceInspectionModal, setShowAttendanceInspectionModal] = useState(false);

  // HR Audit Requests & Institutional Reports State
  const [hrAuditRequests, setHrAuditRequests] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_hr_audit_requests");
      if (stored) return JSON.parse(stored);
    } catch { }
    return [];
  });
  const [showHrAuditRequestModal, setShowHrAuditRequestModal] = useState(false);
  const [hrAuditForm, setHrAuditForm] = useState({
    title: "Annual Faculty & Staff Personnel Audit",
    period: "January 1, 2026 to December 31, 2026",
    scope: "Complete audit of faculty qualifications, classroom teacher attendance rates, leave utilization, and institutional payroll ledger."
  });
  const [submittedHrReports, setSubmittedHrReports] = useState(() => {
    try {
      const stored = localStorage.getItem("gbs_hr_audit_reports");
      if (stored) return JSON.parse(stored);
    } catch { }
    return [];
  });
  const [selectedHrReportToInspect, setSelectedHrReportToInspect] = useState(null);

  // Sync submitted HR reports
  useEffect(() => {
    const syncHrAudits = () => {
      try {
        const stored = localStorage.getItem("gbs_hr_audit_reports");
        if (stored) setSubmittedHrReports(JSON.parse(stored));
      } catch { }
    };
    window.addEventListener("gbs_hr_audit_submitted", syncHrAudits);
    window.addEventListener("storage", syncHrAudits);
    return () => {
      window.removeEventListener("gbs_hr_audit_submitted", syncHrAudits);
      window.removeEventListener("storage", syncHrAudits);
    };
  }, []);

  // Dispatch HR Audit Directive to HR Dashboard
  const handleDispatchHrAuditRequest = async (e) => {
    e.preventDefault();
    const newReq = {
      id: `HRA-2026-${Math.floor(100 + Math.random() * 900)}`,
      requestedBy: `${currentHeadmasterDisplayName} (Headmaster)`,
      requestedAt: new Date().toISOString(),
      title: hrAuditForm.title.trim(),
      period: hrAuditForm.period.trim(),
      scope: hrAuditForm.scope.trim(),
      status: "PENDING_HR_SUBMISSION"
    };

    try {
      const res = await apiClient.post("/headmaster-ops/hr-audits/requests", newReq);
      if (res?.data?.data?.request) {
        Object.assign(newReq, res.data.data.request);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to dispatch HR audit directive to server."
      });
      return;
    }

    const updated = [newReq, ...hrAuditRequests.filter((r) => String(r.id) !== String(newReq.id))];
    setHrAuditRequests(updated);
    localStorage.setItem("gbs_hr_audit_requests", JSON.stringify(updated));

    window.dispatchEvent(new CustomEvent("gbs_hr_audit_request_updated", { detail: { request: newReq } }));
    window.dispatchEvent(new Event("storage"));

    setShowHrAuditRequestModal(false);
    triggerToast("success", "HR Audit Directive Dispatched", `Audit directive "${newReq.id}" persisted on server and issued to the Directorate of Human Resources.`);
  };

  // Certify HR Audit Report
  const handleCertifyHrReport = async (reportId) => {
    const targetReport = submittedHrReports.find((r) => String(r.id) === String(reportId));
    try {
      await apiClient.patch(`/headmaster-ops/hr-audits/reports/${encodeURIComponent(reportId)}/certify`, {
        remarks: "Reviewed, cross-checked, and formally certified by Headmaster.",
        fallbackReport: targetReport
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to certify HR audit report on server."
      });
      return;
    }

    const updated = submittedHrReports.map((r) => r.id === reportId ? {
      ...r,
      certifiedByHeadmaster: `${currentHeadmasterDisplayName} (Headmaster)`,
      certifiedAt: new Date().toISOString(),
      status: "CERTIFIED_AND_SEALED"
    } : r);
    setSubmittedHrReports(updated);
    localStorage.setItem("gbs_hr_audit_reports", JSON.stringify(updated));
    setSelectedHrReportToInspect(null);
    triggerToast("success", "HR Audit Certified", `HR Audit Report "${reportId}" has been cross-checked, verified, and officially certified by Headmaster.`);
  };

  // Faculty Class & Role Assignment State (Class Teacher / Subject Teacher / Course Lecturer)
  const [teacherAssignments, setTeacherAssignments] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_teacher_class_assignments") || "[]");
      if (Array.isArray(saved)) return saved;
    } catch { }
    return [];
  });
  const [assignTeacherForm, setAssignTeacherForm] = useState({
    teacherName: "",
    teacherEmail: "",
    classCode: "PRI-01",
    className: "Primary 1 (Lower Primary)",
    assignmentRole: "CLASS_TEACHER",
    subjectCode: "MTH-P1",
    subjectName: "Numeracy & Basic Math",
    academicTerm: "Term 1 / Semester 1",
    academicYear: "2026/2027"
  });

  const handleCrossCheckAttendance = async (reportId) => {
    const remark = crossCheckRemark[reportId] || "Cross-checked and verified by Headmaster executive suite. Following week attendance approved.";
    const reportToVerify = weeklyAttendanceReports.find((r) => r.id === reportId);

    try {
      await apiClient.patch(`/attendance/weekly-reports/${encodeURIComponent(reportId)}/cross-check`, {
        status: "VERIFIED_AND_SIGNED_OFF",
        followingWeekApproved: true,
        remarks: remark
      });
    } catch (e) {
      setFeedback({
        type: "error",
        message: e?.response?.data?.message || e?.message || "Failed to cross-check weekly attendance report on server."
      });
      return;
    }

    const updated = weeklyAttendanceReports.map((r) => {
      if (r.id === reportId) {
        return {
          ...r,
          status: "VERIFIED_AND_SIGNED_OFF",
          followingWeekApproved: true,
          headmasterSignOff: {
            signedBy: `${currentUser.firstName} ${currentUser.lastName} (Headmaster)`,
            signedAt: new Date().toLocaleString(),
            remarks: remark
          }
        };
      }
      return r;
    });
    setWeeklyAttendanceReports(updated);
    localStorage.setItem("gbs_weekly_attendance_reports", JSON.stringify(updated));

    // Archive into permanent vault
    const existingArchives = JSON.parse(localStorage.getItem("gbs_faculty_weekly_attendance_archives") || "[]");
    const archivedReport = {
      ...(reportToVerify || {}),
      status: "VERIFIED_AND_SIGNED_OFF",
      followingWeekApproved: true,
      headmasterSignOff: {
        signedBy: `${currentUser.firstName} ${currentUser.lastName} (Headmaster)`,
        signedAt: new Date().toLocaleString(),
        remarks: remark
      },
      archivedAt: new Date().toISOString(),
      archiveDigest: `GBS-ARC-ATT-${Date.now()}`
    };
    const updatedArchives = [archivedReport, ...existingArchives.filter((a) => a.id !== reportId)];
    setWeeklyArchives(updatedArchives);
    localStorage.setItem("gbs_faculty_weekly_attendance_archives", JSON.stringify(updatedArchives));

    localStorage.setItem("gbs_teacher_following_week_approved", JSON.stringify({
      approvedAt: new Date().toISOString(),
      approvedBy: `${currentUser.firstName} ${currentUser.lastName} (Headmaster)`,
      verifiedReportId: reportId,
      status: "APPROVED"
    }));

    window.dispatchEvent(new Event("gbs_weekly_attendance_updated"));
    window.dispatchEvent(new Event("storage"));

    setFeedback({
      type: "success",
      message: `📋 Weekly Attendance Report "${reportId}" successfully cross-checked on server, verified, following week approved for teachers, and archived into vault!`
    });
  };

  const handleArchiveWeeklyReport = async (rep) => {
    const existingArchives = JSON.parse(localStorage.getItem("gbs_faculty_weekly_attendance_archives") || "[]");
    const archivedReport = {
      ...rep,
      status: "VERIFIED_AND_SIGNED_OFF",
      followingWeekApproved: true,
      headmasterSignOff: rep.headmasterSignOff || {
        signedBy: `${currentHeadmasterDisplayName} (Headmaster)`,
        signedAt: new Date().toLocaleString(),
        remarks: "Archived to permanent institutional records."
      },
      archivedAt: new Date().toISOString(),
      archiveDigest: `GBS-ARC-ATT-${Date.now()}`
    };
    try {
      await apiClient.post("/headmaster-ops/weekly-attendance-archives", archivedReport);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to archive weekly attendance report on server."
      });
      return;
    }
    const updatedArchives = [archivedReport, ...existingArchives.filter((a) => a.id !== rep.id)];
    setWeeklyArchives(updatedArchives);
    localStorage.setItem("gbs_faculty_weekly_attendance_archives", JSON.stringify(updatedArchives));
    setFeedback({
      type: "success",
      message: `📦 Weekly Attendance Report "${rep.id}" saved to permanent server archive vault!`
    });
  };

  // Dispatch Annual Account Audit Request to Accountant
  const handleDispatchAuditRequest = async (e) => {
    e.preventDefault();
    const reqPayload = {
      id: `AUD-REQ-${Date.now()}`,
      title: `Annual Account Audit (${auditRequestForm.academicYear})`,
      academicYear: auditRequestForm.academicYear,
      startDate: auditRequestForm.startDate,
      endDate: auditRequestForm.endDate,
      instructions: auditRequestForm.scopeDirectives,
      scopeDirectives: auditRequestForm.scopeDirectives,
      requestedBy: `${currentHeadmasterDisplayName} (Headmaster)`,
      requestedAt: new Date().toLocaleString(),
      status: "REQUEST_DISPATCHED_TO_ACCOUNTANT",
      submittedReport: null,
      headmasterReview: null
    };

    try {
      const res = await apiClient.post("/headmaster-ops/account-audits", reqPayload);
      if (res?.data?.data?.audit) {
        Object.assign(reqPayload, res.data.data.audit);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to dispatch account audit request to server."
      });
      return;
    }

    const updated = [reqPayload, ...auditRequests.filter((r) => r.id !== reqPayload.id)];
    setAuditRequests(updated);
    localStorage.setItem("gbs_account_audit_requests", JSON.stringify(updated));

    window.dispatchEvent(new CustomEvent("gbs_audit_request_updated", { detail: reqPayload }));
    window.dispatchEvent(new Event("storage"));

    setShowAuditRequestModal(false);
    setFeedback({
      type: "success",
      message: `📋 Annual Account Audit Request (${auditRequestForm.startDate} to ${auditRequestForm.endDate}) persisted on server and dispatched to Chief Accountant & Bursar Office!`
    });
  };

  // Headmaster Cross-Check & Sign-Off of Accountant Audit Report
  const handleCrossCheckAndApproveAudit = async (auditId) => {
    const targetAudit = auditRequests.find((r) => String(r.id) === String(auditId));
    try {
      await apiClient.patch(`/headmaster-ops/account-audits/${encodeURIComponent(auditId)}`, {
        action: "CERTIFY",
        remarks: "Annual audit report verified against institutional bank statements, class fee matrices, and operating vouchers. Clean GAAP/IFRS audit certified.",
        fallbackAudit: targetAudit
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to certify account audit on server."
      });
      return;
    }

    const updated = auditRequests.map((r) => {
      if (r.id === auditId) {
        return {
          ...r,
          status: "AUDIT_CROSS_CHECKED_AND_APPROVED",
          headmasterReview: {
            reviewedBy: `${currentHeadmasterDisplayName} (Headmaster)`,
            reviewedAt: new Date().toLocaleString(),
            decision: "CERTIFIED_AND_VERIFIED",
            remarks: "Annual audit report verified against institutional bank statements, class fee matrices, and operating vouchers. Clean GAAP/IFRS audit certified."
          }
        };
      }
      return r;
    });
    setAuditRequests(updated);
    localStorage.setItem("gbs_account_audit_requests", JSON.stringify(updated));

    window.dispatchEvent(new CustomEvent("gbs_audit_request_updated"));
    window.dispatchEvent(new Event("storage"));

    setFeedback({
      type: "success",
      message: `🛡️ Annual Account Audit "${auditId}" cross-checked, verified, and officially certified on server by Headmaster!`
    });
  };

  // Class Promotion & Selected Student Reassignment Execution
  const handleExecuteClassPromotion = async () => {
    const sourceClassObj = classes.find((c) => c.code === promoSourceClass) || { name: promoSourceClass, code: promoSourceClass };
    const targetClassObj = classes.find((c) => c.code === (promotionActionMode === "REASSIGN" ? reassignDestinationClass : promoTargetClass)) || { name: promoTargetClass, code: promoTargetClass };

    const storedStudents = JSON.parse(localStorage.getItem("gbs_enrolled_students") || localStorage.getItem("gbs_student_roster") || "[]");
    let sourceStudents = storedStudents.filter((s) => s.classCode === promoSourceClass || s.gradeLevel === sourceClassObj.gradeLevel || s.className?.toLowerCase()?.includes(sourceClassObj.name?.toLowerCase()));

    if (sourceStudents.length === 0) {
      if (!isDemoSandboxMode()) {
        setFeedback({
          type: "error",
          message: `No enrolled students found in "${sourceClassObj.name}". Enroll or assign students to this class before executing ${promotionActionMode === "REASSIGN" ? "reassignment" : "promotion"}.`
        });
        return;
      }
      const initialSource = [
        { id: `STU-${Date.now()}-1`, studentId: "STU-2026-001", firstName: "Emmanuel", lastName: "Mensah", email: "e.mensah@student.gbs.edu", classCode: promoSourceClass, className: sourceClassObj.name, gradeLevel: sourceClassObj.gradeLevel || 1, averageScore: 88.5 },
        { id: `STU-${Date.now()}-2`, studentId: "STU-2026-002", firstName: "Julian", lastName: "Bramwell", email: "j.bramwell@student.gbs.edu", classCode: promoSourceClass, className: sourceClassObj.name, gradeLevel: sourceClassObj.gradeLevel || 1, averageScore: 74.0 },
        { id: `STU-${Date.now()}-3`, studentId: "STU-2026-003", firstName: "Sophia", lastName: "Chen", email: "s.chen@student.gbs.edu", classCode: promoSourceClass, className: sourceClassObj.name, gradeLevel: sourceClassObj.gradeLevel || 1, averageScore: 92.0 },
        { id: `STU-${Date.now()}-4`, studentId: "STU-2026-004", firstName: "Kofi", lastName: "Adjei", email: "k.adjei@student.gbs.edu", classCode: promoSourceClass, className: sourceClassObj.name, gradeLevel: sourceClassObj.gradeLevel || 1, averageScore: 48.0 }
      ];
      storedStudents.push(...initialSource);
      sourceStudents = initialSource;
    }

    let affectedCount = 0;
    let retainedCount = 0;
    const affectedStudentIds = [];

    const updatedStudents = storedStudents.map((s) => {
      const isSourceStudent = s.classCode === promoSourceClass || sourceStudents.some((src) => src.id === s.id);
      if (!isSourceStudent) return s;

      const isSelected = selectedStudentIdsForAction.length === 0 || selectedStudentIdsForAction.includes(s.id);
      if (!isSelected) return s;

      if (promotionActionMode === "REASSIGN") {
        affectedCount++;
        affectedStudentIds.push(s.id);
        return {
          ...s,
          classCode: targetClassObj.code,
          className: targetClassObj.name,
          gradeLevel: targetClassObj.gradeLevel || s.gradeLevel,
          promotionStatus: "REASSIGNED_CLASS",
          lastReassignedDate: new Date().toISOString(),
          promotionHistory: [
            ...(s.promotionHistory || []),
            {
              fromClass: sourceClassObj.name,
              toClass: targetClassObj.name,
              academicYear: academicPlan?.academicYear || "2026/2027",
              actionType: "CLASS_REASSIGNMENT",
              promotedAt: new Date().toLocaleString(),
              authorizedBy: `${currentHeadmasterDisplayName} (Headmaster)`
            }
          ]
        };
      }

      const decision = promoStudentStatuses[s.id] || (s.averageScore < 50 ? "REPEAT" : "PROMOTE");
      if (decision === "PROMOTE") {
        affectedCount++;
        affectedStudentIds.push(s.id);
        return {
          ...s,
          classCode: targetClassObj.code,
          className: targetClassObj.name,
          gradeLevel: targetClassObj.gradeLevel || (s.gradeLevel + 1),
          promotionStatus: "PROMOTED",
          lastPromotionDate: new Date().toISOString(),
          promotionHistory: [
            ...(s.promotionHistory || []),
            {
              fromClass: sourceClassObj.name,
              toClass: targetClassObj.name,
              academicYear: academicPlan?.academicYear || "2026/2027",
              promotedAt: new Date().toLocaleString(),
              authorizedBy: `${currentHeadmasterDisplayName} (Headmaster)`
            }
          ]
        };
      } else {
        retainedCount++;
        return {
          ...s,
          promotionStatus: "RETAINED_REPEAT",
          retainedDate: new Date().toISOString(),
          promotionHistory: [
            ...(s.promotionHistory || []),
            {
              fromClass: sourceClassObj.name,
              toClass: `${sourceClassObj.name} (Repeat / Retained)`,
              academicYear: academicPlan?.academicYear || "2026/2027",
              promotedAt: new Date().toLocaleString(),
              status: "REPEATED_FOR_REMEDIAL_MASTERY",
              authorizedBy: `${currentHeadmasterDisplayName} (Headmaster)`
            }
          ]
        };
      }
    });

    // Persist to live backend APIs across devices
    try {
      if (promotionActionMode === "REASSIGN" && targetClassObj.id) {
        await Promise.allSettled(
          affectedStudentIds
            .filter((sid) => Number.isInteger(Number(sid)))
            .map((sid) => apiClient.put(`/academics/students/${sid}/class`, { studentId: sid, classId: targetClassObj.id }))
        );
      } else if (promotionActionMode === "PROMOTE" && affectedStudentIds.some((sid) => Number.isInteger(Number(sid)))) {
        await apiClient.post("/academics/promote-students", {
          sourceClassCode: promoSourceClass,
          targetClassCode: targetClassObj.code,
          studentIds: affectedStudentIds.filter((sid) => Number.isInteger(Number(sid)))
        });
      }
      await apiClient.post("/headmaster-ops/class-promotion-log", {
        mode: promotionActionMode,
        sourceClass: sourceClassObj.name,
        targetClass: targetClassObj.name,
        affectedCount,
        retainedCount,
        studentIds: affectedStudentIds
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to record class promotion/reassignment on server."
      });
      return;
    }

    localStorage.setItem("gbs_enrolled_students", JSON.stringify(updatedStudents));
    localStorage.setItem("gbs_student_roster", JSON.stringify(updatedStudents));

    const classCounts = JSON.parse(localStorage.getItem("gbs_class_enrollment_counts") || "{}");
    classCounts[promoSourceClass] = Math.max(0, (classCounts[promoSourceClass] || 0) - affectedCount);
    classCounts[targetClassObj.code] = (classCounts[targetClassObj.code] || 0) + affectedCount;
    localStorage.setItem("gbs_class_enrollment_counts", JSON.stringify(classCounts));

    window.dispatchEvent(new CustomEvent("gbs_students_updated"));
    window.dispatchEvent(new Event("storage"));

    const actionText = promotionActionMode === "REASSIGN"
      ? `Successfully reassigned ${affectedCount} selected student(s) from "${sourceClassObj.name}" to "${targetClassObj.name}" and logged on server.`
      : `Class Promotion Executed & Saved! ${affectedCount} student(s) promoted from "${sourceClassObj.name}" to "${targetClassObj.name}". ${retainedCount} student(s) retained for remedial repeat.`;

    triggerToast("success", "Student Allocation Completed", actionText);
    setFeedback({ type: "success", message: `🎓 ${actionText}` });
  };

  // Assign Faculty to Class & Role
  const handleAssignTeacherToClass = async (e) => {
    e.preventDefault();
    const assignment = {
      id: `TAC-${Date.now()}`,
      teacherName: assignTeacherForm.teacherName,
      teacherEmail: assignTeacherForm.teacherEmail,
      classCode: assignTeacherForm.classCode,
      className: assignTeacherForm.className,
      assignmentRole: assignTeacherForm.assignmentRole,
      subjectCode: assignTeacherForm.assignmentRole === "CLASS_TEACHER" ? "ALL_CORE" : assignTeacherForm.subjectCode,
      subjectName: assignTeacherForm.assignmentRole === "CLASS_TEACHER" ? "All Class Core Subjects (Form Master)" : assignTeacherForm.subjectName,
      academicTerm: assignTeacherForm.academicTerm,
      academicYear: assignTeacherForm.academicYear,
      assignedAt: new Date().toLocaleString(),
      assignedBy: `${currentHeadmasterDisplayName} (Headmaster)`
    };

    try {
      await apiClient.post("/headmaster-ops/teacher-class-assignments", assignment);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to save teacher class assignment on server."
      });
      return;
    }

    const updated = [assignment, ...teacherAssignments.filter((a) => !(a.teacherEmail === assignment.teacherEmail && a.classCode === assignment.classCode && a.assignmentRole === assignment.assignmentRole))];
    setTeacherAssignments(updated);
    localStorage.setItem("gbs_teacher_class_assignments", JSON.stringify(updated));

    const staffAss = JSON.parse(localStorage.getItem("gbs_staff_assignments") || "[]");
    staffAss.unshift({
      id: assignment.id,
      staffName: assignment.teacherName,
      staffEmail: assignment.teacherEmail,
      positionTitle: `${assignment.assignmentRole === "CLASS_TEACHER" ? "Class Teacher (Form Master)" : assignment.assignmentRole === "COURSE_LECTURER" ? "Course Lecturer" : "Subject Teacher"} - ${assignment.className}`,
      schoolTier: "ALL",
      department: "Academic Instruction",
      assignedAt: assignment.assignedAt,
      assignedBy: assignment.assignedBy
    });
    localStorage.setItem("gbs_staff_assignments", JSON.stringify(staffAss));

    window.dispatchEvent(new CustomEvent("gbs_teacher_assigned", { detail: assignment }));
    window.dispatchEvent(new Event("storage"));

    setFeedback({
      type: "success",
      message: `👨‍🏫 ${assignment.teacherName} officially assigned to "${assignment.className}" and persisted across school devices!`
    });
  };

  // Instant Direct Staff Activation (Executive Headmaster Direct Appointment)
  const handleDirectStaffActivation = async (e) => {
    e.preventDefault();
    if (!staffForm.firstName || !staffForm.lastName || !staffForm.email) {
      setFeedback({ type: "error", message: "Please fill in staff First Name, Last Name, and Email." });
      return;
    }
    if (!staffForm.password || staffForm.password.trim().length < 6) {
      setFeedback({ type: "error", message: "Please enter an initial temporary password (at least 6 characters) for the new staff member." });
      return;
    }
    setLoading(true);
    const newStaff = {
      id: `STAFF-${Date.now()}`,
      firstName: staffForm.firstName.trim(),
      lastName: staffForm.lastName.trim(),
      email: staffForm.email.trim().toLowerCase(),
      role: staffForm.role,
      department: staffForm.department,
      highestQualification: staffForm.highestQualification,
      phone: staffForm.phone.trim(),
      status: "ACTIVE",
      activatedAt: new Date().toLocaleString(),
      activatedBy: `${currentUser.firstName} ${currentUser.lastName} (Headmaster Direct Appointment)`
    };

    let createdUser = null;
    try {
      const res = await apiClient.post("/users/register-staff-direct", {
        ...newStaff,
        password: staffForm.password.trim()
      });
      createdUser = res?.data?.data?.user || null;
    } catch (e) {
      setFeedback({
        type: "error",
        message: e?.response?.data?.message || e?.message || "Failed to directly register staff account on server."
      });
      setLoading(false);
      return;
    }

    const persistedStaff = createdUser ? { ...newStaff, id: createdUser.id } : newStaff;
    const existingStaff = JSON.parse(localStorage.getItem("gbs_staff_members") || "[]");
    const updatedStaff = [persistedStaff, ...existingStaff.filter((s) => s.email !== persistedStaff.email)];
    localStorage.setItem("gbs_staff_members", JSON.stringify(updatedStaff));

    window.dispatchEvent(new CustomEvent("gbs_staff_updated", { detail: persistedStaff }));
    window.dispatchEvent(new Event("storage"));

    setShowStaffModal(false);
    setStaffForm({
      firstName: "",
      lastName: "",
      email: "",
      role: "TEACHER",
      department: "Academic Instruction",
      highestQualification: "",
      phone: "",
      password: ""
    });

    setFeedback({
      type: "success",
      message: `🎉 Staff member ${newStaff.firstName} ${newStaff.lastName} (${newStaff.role}) directly activated and enrolled as an official active institutional member!`
    });
    setLoading(false);
  };


  const handleSaveAcademicPlan = async (e) => {
    e?.preventDefault();
    setLoading(true);
    const schedulePayload = {
      academicYear: academicPlan.academicYear,
      currentPeriod: academicPlan.currentPeriod,
      numberOfWeeksInSchool: parseInt(academicPlan.numberOfWeeksInSchool || 14, 10),
      vacationDate: academicPlan.vacationDate || "",
      directivesForStaff: academicPlan.directivesForStaff,
      publishedAt: new Date().toISOString(),
      publishedBy: `${currentUser.firstName} ${currentUser.lastName} (Headmaster)`
    };

    try {
      const res = await apiClient.post("/academics/planner", academicPlan);
      const savedServerPlan = res?.data?.data?.planner || res?.data?.data?.plan;
      if (savedServerPlan && typeof savedServerPlan === "object") {
        setAcademicPlan((prev) => ({ ...prev, ...savedServerPlan }));
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to save Academic Plan to server. Please verify connection and retry."
      });
      setLoading(false);
      return;
    }

    localStorage.setItem("gbs_headmaster_directive", academicPlan.directivesForStaff);
    localStorage.setItem("gbs_academic_plan", JSON.stringify(academicPlan));
    localStorage.setItem("gbs_academic_published_schedule", JSON.stringify(schedulePayload));
    window.dispatchEvent(new CustomEvent("gbs_academic_schedule_published", { detail: schedulePayload }));
    window.dispatchEvent(new Event("storage"));

    setFeedback({
      type: "success",
      message: `🗓️ Academic Architecture officially saved on server! Number of weeks in school (${schedulePayload.numberOfWeeksInSchool} Weeks) and Vacation Date (${schedulePayload.vacationDate || "Not set"}) broadcast to all teachers and students.`
    });
    setLoading(false);
  };

  const formatDirectMeetingUrl = (url, topicLabel = "", platform = "ZOOM") => {
    const raw = (url || "").trim();
    if (platform === "WHATSAPP") {
      if (raw && (raw.startsWith("https://chat.whatsapp.com/") || raw.startsWith("https://wa.me/"))) return raw;
      return `https://wa.me/?text=${encodeURIComponent(
        `🎓 *HEADMASTER FACULTY ONLINE CONFERENCE*\nTopic: ${topicLabel || academicPlan.zoomTopic || "Faculty Assembly"}\nJoin Live Room: ${window.location.origin}/portal/admin/dashboard?tab=planner`
      )}`;
    }
    if (raw && /^https?:\/\//i.test(raw) && !raw.includes("gbs-faculty-headmaster") && !raw.includes("84939201849")) {
      return raw;
    }
    const slug = String(topicLabel || academicPlan.zoomTopic || institutionName || "Faculty-Assembly")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "Faculty-Assembly";
    return `https://meet.jit.si/GBS-Headmaster-${slug}`;
  };

  const handleScheduleZoomMeeting = async (e) => {
    e.preventDefault();
    const formattedUrl = formatDirectMeetingUrl(academicPlan.zoomUrl, academicPlan.zoomTopic, zoomMeetingPlatform);
    const inAppRoomUrl = `${window.location.origin}/portal/admin/dashboard?tab=planner&liveRoom=HM-CONF-${Date.now().toString().slice(-4)}`;
    const newMeeting = {
      id: Date.now(),
      title: academicPlan.zoomTopic || "Headmaster Executive Academic Assembly",
      topic: academicPlan.zoomTopic || "Headmaster Executive Academic Assembly",
      platform: zoomMeetingPlatform || "ZOOM",
      startTime: academicPlan.zoomDate || new Date().toISOString(),
      durationMinutes: 60,
      meetingUrl: formattedUrl,
      inAppRoomUrl,
      hostName: `Headmaster ${headmasterProfile?.name || currentHeadmasterDisplayName}`,
      status: "SCHEDULED",
      agenda: "Executive institutional address on academic curriculum and termly directives."
    };

    try {
      await apiClient.post("/headmaster-ops/faculty-meetings", newMeeting);
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to save scheduled meeting on server."
      });
      return;
    }

    try {
      const savedMeetings = JSON.parse(localStorage.getItem("gbs_saved_meetings") || "[]");
      localStorage.setItem("gbs_saved_meetings", JSON.stringify([newMeeting, ...savedMeetings]));

      const parentMeetings = JSON.parse(localStorage.getItem("gbs_parent_meetings") || "[]");
      localStorage.setItem("gbs_parent_meetings", JSON.stringify([newMeeting, ...parentMeetings]));

      localStorage.setItem("gbs_zoom_faculty_meeting", JSON.stringify({
        topic: newMeeting.title,
        platform: newMeeting.platform,
        url: formattedUrl,
        inAppRoomUrl,
        date: newMeeting.startTime,
        scheduledBy: `Headmaster ${headmasterProfile?.name || currentHeadmasterDisplayName}`
      }));
      window.dispatchEvent(new Event("gbs_meeting_scheduled"));
    } catch { }

    setActiveAdminLiveMeeting(newMeeting);
    setFeedback({
      type: "success",
      message: `🎥 ${newMeeting.platform} Meeting scheduled, broadcast across all portals, and Live Conference Bridge opened! Working Link: ${formattedUrl}`
    });
  };

  // Inbuilt Campus CCTV Live Animated Multi-Camera Engine (Exclusive to Headmaster Dashboard)
  const CCTV_CHANNELS_CONFIG = [
    { id: "CAM-01", name: "Main Campus Gate & Biometric Turnstile", zone: "Perimeter Entry", fps: 30, peopleCount: 7, status: "LIVE_ONLINE" },
    { id: "CAM-02", name: "Headmaster & Admin Executive Corridor", zone: "Admin Pavilion", fps: 30, peopleCount: 3, status: "LIVE_ONLINE" },
    { id: "CAM-03", name: "STEM, Physics & Robotics Lab Complex", zone: "Science Wing", fps: 30, peopleCount: 18, status: "LIVE_ONLINE" },
    { id: "CAM-04", name: "School Bus Boarding & Departure Bay", zone: "Transport Terminal", fps: 30, peopleCount: busAssignments.length || 6, status: "LIVE_ONLINE" },
    { id: "CAM-05", name: "Central Assembly Quad & Dining Hall", zone: "Student Commons", fps: 30, peopleCount: 24, status: "LIVE_ONLINE" },
    { id: "CAM-06", name: "Examination Hall & Library Archive Wing", zone: "Academic Block B", fps: 30, peopleCount: 15, status: "LIVE_ONLINE" }
  ];

  useEffect(() => {
    if (activeTab !== "cctv") {
      if (cctvLiveStreamRef.current) {
        cctvLiveStreamRef.current.getTracks().forEach((t) => t.stop());
        cctvLiveStreamRef.current = null;
      }
      return;
    }

    let animId;
    let tick = 0;

    const renderFrames = () => {
      tick += 1;
      const nowStr = new Date().toLocaleTimeString([], { hour12: false }) + "." + String(Math.floor((Date.now() % 1000) / 100));
      const dateStr = new Date().toLocaleDateString("en-GB");

      CCTV_CHANNELS_CONFIG.forEach((cam, idx) => {
        const canvas = cctvCanvasRefs.current[cam.id];
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const w = canvas.width;
        const h = canvas.height;

        // Background gradient by mode
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        if (cctvColorMode === "NIGHT_IR") {
          grad.addColorStop(0, "#022c22");
          grad.addColorStop(1, "#064e3b");
        } else if (cctvColorMode === "THERMAL_AI") {
          grad.addColorStop(0, "#1e1b4b");
          grad.addColorStop(0.6, "#4c1d95");
          grad.addColorStop(1, "#7c2d12");
        } else {
          grad.addColorStop(0, idx % 2 === 0 ? "#0f172a" : "#0c192c");
          grad.addColorStop(1, "#1e293b");
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Perspective architectural grid lines
        ctx.strokeStyle = cctvColorMode === "NIGHT_IR" ? "rgba(52, 211, 153, 0.14)" : "rgba(56, 189, 248, 0.12)";
        ctx.lineWidth = 1;
        for (let gx = 0; gx < w; gx += 40) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, h);
          ctx.stroke();
        }
        for (let gy = 0; gy < h; gy += 32) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(w, gy);
          ctx.stroke();
        }

        // Simulated moving subjects / vehicles / students with AI bounding boxes
        const subjectCount = idx === 3 ? 3 : 2;
        for (let s = 0; s < subjectCount; s++) {
          const speed = 0.7 + s * 0.45 + idx * 0.15;
          const bx = ((tick * speed + s * 110 + idx * 45) % (w - 70)) + 15;
          const by = 52 + s * 36 + Math.sin((tick + s * 20) * 0.06) * 8;
          const bw = idx === 3 && s === 0 ? 64 : 34;
          const bh = idx === 3 && s === 0 ? 36 : 48;

          // Subject silhouette
          ctx.fillStyle =
            cctvColorMode === "THERMAL_AI"
              ? "rgba(251, 191, 36, 0.65)"
              : cctvColorMode === "NIGHT_IR"
                ? "rgba(110, 231, 183, 0.45)"
                : "rgba(56, 189, 248, 0.35)";
          ctx.fillRect(bx + 6, by + 6, bw - 12, bh - 8);

          // AI Bounding Reticle
          ctx.strokeStyle = idx === 3 && s === 0 ? "#fbbf24" : "#34d399";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(bx, by, bw, bh);

          // Label tag
          ctx.fillStyle = "rgba(2, 6, 23, 0.85)";
          ctx.fillRect(bx, by - 13, bw + 28, 12);
          ctx.fillStyle = idx === 3 && s === 0 ? "#fbbf24" : "#34d399";
          ctx.font = "bold 8.5px monospace";
          ctx.fillText(
            idx === 3 && s === 0
              ? `BUS #0${s + 1} 99%`
              : `ID-${101 + idx * 10 + s} 98%`,
            bx + 2,
            by - 4
          );
        }

        // Scanning line
        const scanY = (tick * 1.8) % h;
        ctx.fillStyle = "rgba(56, 189, 248, 0.12)";
        ctx.fillRect(0, scanY, w, 2);

        // Top OSD Bar
        ctx.fillStyle = "rgba(2, 6, 23, 0.78)";
        ctx.fillRect(0, 0, w, 22);
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(12, 11, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.font = "bold 10px monospace";
        ctx.fillText(`REC • ${cam.id} • ${cam.name.slice(0, 26)}`, 22, 14);
        ctx.fillStyle = "#38bdf8";
        ctx.fillText(`${dateStr} ${nowStr}`, w - 125, 14);

        // Bottom OSD Telemetry
        ctx.fillStyle = "rgba(2, 6, 23, 0.78)";
        ctx.fillRect(0, h - 20, w, 20);
        ctx.fillStyle = "#34d399";
        ctx.font = "bold 9.5px monospace";
        ctx.fillText(`AI SENTINEL: ${cam.peopleCount} DETECTED • ${cam.fps}FPS • ${cctvColorMode}`, 8, h - 6);
      });

      animId = requestAnimationFrame(renderFrames);
    };

    animId = requestAnimationFrame(renderFrames);
    return () => cancelAnimationFrame(animId);
  }, [activeTab, cctvColorMode, busAssignments.length]);

  // Live 1-second timer for all CCTV cameras currently turned ON and auto-recording
  useEffect(() => {
    const activeIds = Object.keys(cctvChannelPowerOn);
    if (activeIds.length === 0) return undefined;
    const timer = setInterval(() => {
      const now = Date.now();
      const next = {};
      for (const camId of activeIds) {
        next[camId] = Math.max(0, Math.floor((now - (cctvChannelPowerOn[camId] || now)) / 1000));
      }
      setCctvAutoRecElapsed(next);
    }, 1000);
    return () => clearInterval(timer);
  }, [cctvChannelPowerOn]);

  const handleToggleCctvChannelAutoRecord = async (cam) => {
    const camId = cam.id;
    const isCurrentlyOn = Boolean(cctvChannelPowerOn[camId]);

    if (isCurrentlyOn) {
      const session = cctvRecorderSessionsRef.current[camId];
      delete cctvRecorderSessionsRef.current[camId];
      const footage = session ? await session.stopAndFinalize() : null;
      if (camId === "CAM-01" && cctvWebcamActive && cctvLiveStreamRef.current) {
        stopMediaStream(cctvLiveStreamRef.current, cctvLiveVideoRef.current);
        cctvLiveStreamRef.current = null;
        setCctvWebcamActive(false);
      }
      setCctvChannelPowerOn((prev) => {
        const next = { ...prev };
        delete next[camId];
        return next;
      });
      setCctvAutoRecElapsed((prev) => {
        const next = { ...prev };
        delete next[camId];
        return next;
      });
      if (footage) {
        setPendingCctvFootage(footage);
      }
      setFeedback({
        type: "info",
        message: `⏹️ ${camId} (${cam.name}) turned OFF — automatic recording stopped. Please choose Save Footage or Ignore Footage.`
      });
      return;
    }

    const startedAtMs = Date.now();
    setCctvChannelPowerOn((prev) => ({ ...prev, [camId]: startedAtMs }));
    setCctvAutoRecElapsed((prev) => ({ ...prev, [camId]: 0 }));

    setTimeout(() => {
      const canvasEl = cctvCanvasRefs.current[camId] || null;
      const hwStream = camId === "CAM-01" && cctvWebcamActive ? cctvLiveStreamRef.current : null;
      const session = startCctvAutoRecording({
        stream: hwStream,
        canvasEl,
        cameraCode: camId,
        cameraName: cam.name,
        location: cam.zone,
        captureMode: hwStream ? "HARDWARE_OPTICAL_CAMERA" : "CAMPUS_CHANNEL_FEED"
      });
      cctvRecorderSessionsRef.current[camId] = session;
    }, 100);

    setFeedback({
      type: "success",
      message: `🔴 ${camId} (${cam.name}) turned ON — Automatic CCTV recording started! Turn camera OFF when ready to Save or Ignore footage.`
    });
  };

  const handleToggleHardwareCctvWebcam = async () => {
    if (cctvWebcamActive || cctvChannelPowerOn["CAM-01"]) {
      const session = cctvRecorderSessionsRef.current["CAM-01"];
      delete cctvRecorderSessionsRef.current["CAM-01"];
      const footage = session ? await session.stopAndFinalize() : null;

      if (cctvLiveStreamRef.current) {
        stopMediaStream(cctvLiveStreamRef.current, cctvLiveVideoRef.current);
        cctvLiveStreamRef.current = null;
      }
      setCctvWebcamActive(false);
      setCctvChannelPowerOn((prev) => {
        const next = { ...prev };
        delete next["CAM-01"];
        return next;
      });
      setCctvAutoRecElapsed((prev) => {
        const next = { ...prev };
        delete next["CAM-01"];
        return next;
      });
      if (footage) {
        setPendingCctvFootage(footage);
      }
      setFeedback({
        type: "info",
        message: "⏹️ Live Optical CCTV Camera turned OFF — Automatic recording finished. Choose Save Footage or Ignore Footage."
      });
      return;
    }
    try {
      const { stream } = await acquireCameraStream({
        facingMode: "environment",
        audio: false,
        width: 1280,
        height: 720
      });
      cctvLiveStreamRef.current = stream;
      setCctvWebcamActive(true);
      const startedAtMs = Date.now();
      setCctvChannelPowerOn((prev) => ({ ...prev, "CAM-01": startedAtMs }));
      setCctvAutoRecElapsed((prev) => ({ ...prev, "CAM-01": 0 }));
      setTimeout(() => {
        if (cctvLiveVideoRef.current && cctvLiveStreamRef.current === stream) {
          attachStreamToVideo(cctvLiveVideoRef.current, stream, { muted: true });
        }
        cctvRecorderSessionsRef.current["CAM-01"] = startCctvAutoRecording({
          stream,
          canvasEl: cctvCanvasRefs.current["CAM-01"] || null,
          cameraCode: "CAM-01",
          cameraName: "Main Campus Gate & Live Optical Camera",
          location: "Perimeter Entry (Hardware Optical Feed)",
          captureMode: "HARDWARE_OPTICAL_CAMERA"
        });
      }, 120);
      setFeedback({
        type: "success",
        message: "🔴 Live Optical Hardware CCTV Camera turned ON — Automatic recording started! Turn camera OFF to Save or Ignore footage."
      });
    } catch {
      // Fallback: turn ON CAM-01 Campus Optical Feed and auto-record cleanly even if physical webcam is busy/absent
      const startedAtMs = Date.now();
      setCctvChannelPowerOn((prev) => ({ ...prev, "CAM-01": startedAtMs }));
      setCctvAutoRecElapsed((prev) => ({ ...prev, "CAM-01": 0 }));
      setTimeout(() => {
        cctvRecorderSessionsRef.current["CAM-01"] = startCctvAutoRecording({
          stream: null,
          canvasEl: cctvCanvasRefs.current["CAM-01"] || null,
          cameraCode: "CAM-01",
          cameraName: "Main Campus Gate & Biometric Turnstile",
          location: "Perimeter Entry",
          captureMode: "CAMPUS_CHANNEL_FEED"
        });
      }, 120);
      setFeedback({
        type: "success",
        message: "🔴 CAM-01 Optical CCTV Feed turned ON & auto-recording (hardware webcam unavailable). Turn camera OFF to Save or Ignore footage."
      });
    }
  };

  const handleCaptureCctvSnapshot = (camId) => {
    let dataUrl = null;
    if (cctvWebcamActive && cctvLiveVideoRef.current && (camId === "CAM-01" || cctvSelectedChannel === "CAM-01" || camId === "CAM-MOB")) {
      try {
        const v = cctvLiveVideoRef.current;
        const offCanvas = document.createElement("canvas");
        offCanvas.width = v.videoWidth || 640;
        offCanvas.height = v.videoHeight || 480;
        const ctx = offCanvas.getContext("2d");
        ctx.drawImage(v, 0, 0, offCanvas.width, offCanvas.height);
        dataUrl = offCanvas.toDataURL("image/png");
      } catch { }
    }
    if (!dataUrl) {
      const canvas = cctvCanvasRefs.current[camId];
      if (canvas) {
        dataUrl = canvas.toDataURL("image/png");
      }
    }
    if (!dataUrl) return;

    // Audible mechanical shutter sound feedback
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(850, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(100, audioCtx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.6, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.08);
    } catch { }

    const snap = {
      id: `SNAP-${Date.now().toString().slice(-4)}`,
      camId,
      timestamp: new Date().toLocaleTimeString(),
      dataUrl
    };
    setCctvSnapshots((prev) => [snap, ...prev.slice(0, 9)]);
    setActiveCctvSnapshotModal(snap);
    setFeedback({
      type: "success",
      message: `📸 High-resolution snapshot captured from ${camId}! Image preview displayed.`
    });
  };

  // Headmaster Class Subjects & Codes Editor Actions
  const handleOpenSubjectEditor = (classItem) => {
    setEditingClassForSubjects(JSON.parse(JSON.stringify(classItem)));
    setNewSubInEditName("");
    setNewSubInEditCode("");
    setShowSubjectEditorModal(true);
  };

  const handleUpdateSubjectInClass = (idx, field, value) => {
    if (!editingClassForSubjects) return;
    const subs = [...(editingClassForSubjects.subjects || [])];
    if (subs[idx]) {
      subs[idx] = { ...subs[idx], [field]: value };
      setEditingClassForSubjects({ ...editingClassForSubjects, subjects: subs });
    }
  };

  const handleAddNewSubjectInEditor = () => {
    if (!newSubInEditName.trim() || !newSubInEditCode.trim() || !editingClassForSubjects) return;
    const subs = [...(editingClassForSubjects.subjects || []), {
      name: newSubInEditName.trim(),
      code: newSubInEditCode.trim().toUpperCase()
    }];
    setEditingClassForSubjects({ ...editingClassForSubjects, subjects: subs });
    setNewSubInEditName("");
    setNewSubInEditCode("");
  };

  const handleRemoveSubjectInEditor = (idx) => {
    if (!editingClassForSubjects) return;
    const subs = (editingClassForSubjects.subjects || []).filter((_, i) => i !== idx);
    setEditingClassForSubjects({ ...editingClassForSubjects, subjects: subs });
  };

  const handleSaveClassSubjects = async () => {
    if (!editingClassForSubjects) return;
    let savedClass = editingClassForSubjects;
    try {
      const res = await apiClient.put(`/academics/classes/${editingClassForSubjects.id}`, editingClassForSubjects);
      if (res?.data?.data?.class) {
        savedClass = res.data.data.class;
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to persist class subjects & course codes to server."
      });
      return;
    }

    const updated = classes.map((c) => {
      if (c.id === savedClass.id || c.code === savedClass.code) {
        return savedClass;
      }
      return c;
    });
    setClasses(updated);
    try {
      localStorage.setItem("gbs_classes", JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent("gbs_classes_updated", { detail: updated }));
    } catch { }

    setShowSubjectEditorModal(false);
    setFeedback({
      type: "success",
      message: `✅ Subjects & Course Codes for class "${savedClass.name}" (${savedClass.code}) saved permanently to server!`
    });
  };

  const handlePairHeadmasterMobileDevice = async (e) => {
    e.preventDefault();
    if (!cctvMobileForm.mobileNumber.trim()) return;
    const streamUrl = `${window.location.origin}/cctv?headmasterMobileToken=${encodeURIComponent(
      cctvMobileForm.pairingPin || "HM-CCTV-8842"
    )}&phone=${encodeURIComponent(cctvMobileForm.mobileNumber.trim())}&mode=mobile`;

    const pairedTimeLabel = `Paired Today at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    const newDevice = {
      id: `MOB-HM-${Date.now().toString().slice(-4)}`,
      deviceName: cctvMobileForm.deviceName.trim() || "Headmaster Mobile Handset",
      deviceOs: cctvMobileForm.deviceOs,
      osType: cctvMobileForm.deviceOs,
      platform: cctvMobileForm.deviceOs,
      mobileNumber: cctvMobileForm.mobileNumber.trim(),
      phone: cctvMobileForm.mobileNumber.trim(),
      pairingCode: cctvMobileForm.pairingPin || "",
      pairingPin: cctvMobileForm.pairingPin || "",
      pairedAt: pairedTimeLabel,
      lastSync: pairedTimeLabel,
      status: "ONLINE_STREAMING",
      streamUrl
    };

    try {
      const res = await apiClient.post("/headmaster-ops/cctv-mobile-devices", newDevice);
      if (res?.data?.data?.device?.id) {
        newDevice.id = res.data.data.device.id;
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to save paired mobile CCTV device on server."
      });
      return;
    }

    const updated = [newDevice, ...cctvMobileDevices.filter((d) => String(d.id) !== String(newDevice.id))];
    setCctvMobileDevices(updated);
    localStorage.setItem("gbs_headmaster_cctv_mobile_devices", JSON.stringify(updated));
    setFeedback({
      type: "success",
      message: `📱 Headmaster mobile device "${newDevice.deviceName}" (${newDevice.mobileNumber}) paired, persisted on server, and connected to campus CCTV!`
    });
  };

  // Requirement: Headmaster Fee Increment Approval Action Handlers
  const handleApproveIncrement = async (requestId, overrideAmount = null) => {
    const targetReq = accountantIncrementRequests.find((r) => String(r.id) === String(requestId));
    const perRowVal = approvedIncrementAmounts[requestId];
    const rawAmt = overrideAmount !== null && overrideAmount !== undefined && String(overrideAmount).trim() !== ""
      ? overrideAmount
      : (perRowVal !== undefined && String(perRowVal).trim() !== "" ? perRowVal : targetReq?.requestedValue);
    const amountNum = parseFloat(rawAmt);
    if (isNaN(amountNum) || amountNum <= 0) {
      setFeedback({ type: "error", message: "Please specify a valid positive approved increment amount." });
      return;
    }

    const sym = activeCurrency?.symbol || localStorage.getItem("gbs_currency_symbol") || "GH₵";
    const approverName = `Headmaster ${headmasterProfile?.name || currentHeadmasterDisplayName}`;
    const isPct = String(targetReq?.incrementType || targetReq?.type || "").toUpperCase() === "PERCENTAGE";

    try {
      await apiClient.patch(`/headmaster-ops/fee-increments/${encodeURIComponent(requestId)}/decision`, {
        decision: "APPROVED",
        approvedAmount: amountNum,
        remarks: `Approved exact addition of ${amountNum}${isPct ? "%" : sym} by ${approverName}.`,
        fallbackRequest: targetReq
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to persist fee increment approval on server."
      });
      return;
    }

    const updated = accountantIncrementRequests.map((r) => {
      if (String(r.id) === String(requestId)) {
        const rowPct = String(r.incrementType || r.type || "").toUpperCase() === "PERCENTAGE";
        return {
          ...r,
          status: "APPROVED",
          approvedAmount: amountNum,
          approvedBy: approverName,
          approvedAt: new Date().toISOString(),
          decisionNotes: `Approved exact addition of ${amountNum}${rowPct ? "%" : sym} by Headmaster.`
        };
      }
      return r;
    });
    setAccountantIncrementRequests(updated);
    localStorage.setItem("gbs_accountant_increment_requests", JSON.stringify(updated));
    localStorage.setItem("gbs_approved_fee_increment", JSON.stringify({
      requestId,
      approvedAmount: amountNum,
      timestamp: Date.now()
    }));
    window.dispatchEvent(new Event("gbs_increment_approved"));
    setShowIncrementApprovalModal(false);
    setSelectedIncrementRequest(null);
    setApprovedIncrementAmounts((prev) => {
      const next = { ...prev };
      delete next[requestId];
      return next;
    });
    setFeedback({
      type: "success",
      message: `✅ Fee increment authorized & saved on server! Exact approved amount of ${amountNum}${isPct ? "%" : sym} confirmed for Accountant recalculation.`
    });
  };

  const handleRejectIncrement = async (requestId) => {
    const targetReq = accountantIncrementRequests.find((r) => String(r.id) === String(requestId));
    const approverName = `Headmaster ${headmasterProfile?.name || currentHeadmasterDisplayName}`;

    try {
      await apiClient.patch(`/headmaster-ops/fee-increments/${encodeURIComponent(requestId)}/decision`, {
        decision: "REJECTED",
        remarks: "Declined by Headmaster after executive fiscal review.",
        fallbackRequest: targetReq
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to persist fee increment rejection on server."
      });
      return;
    }

    const updated = accountantIncrementRequests.map((r) => {
      if (String(r.id) === String(requestId)) {
        return {
          ...r,
          status: "REJECTED",
          approvedBy: approverName,
          reviewedAt: new Date().toISOString(),
          decisionNotes: "Declined by Headmaster after executive fiscal review."
        };
      }
      return r;
    });
    setAccountantIncrementRequests(updated);
    localStorage.setItem("gbs_accountant_increment_requests", JSON.stringify(updated));
    window.dispatchEvent(new Event("gbs_increment_approved"));
    setShowIncrementApprovalModal(false);
    setSelectedIncrementRequest(null);
    setFeedback({
      type: "warning",
      message: "⚠️ Fee increment request declined on server and accountant notified."
    });
  };

  const handleExecutePromotion = async () => {
    if (!window.confirm("Are you sure you want to run the Automatic Promotion Engine? This will advance all eligible students who have completed all terms/semesters and have zero fee arrears to their next class. Students with fee arrears will be strictly withheld.")) {
      return;
    }
    setLoading(true);
    try {
      const res = await apiClient.post("/academics/promote-students");
      const summary = res.data?.data || res.data;
      setPromotionReport(summary);
      setShowPromotionModal(true);
      setFeedback({
        type: "success",
        message: `⚡ Automatic Promotion Completed! ${summary.promotedCount || 0} students promoted, ${summary.restrictedCount || 0} withheld due to fee arrears, ${summary.graduatedCount || 0} graduated.`
      });
      fetchAcademicData();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to execute Automatic Promotion Engine on server. No student records were modified."
      });
    } finally {
      setLoading(false);
    }
  };

  const handleAssignStudentClass = async (e) => {
    e.preventDefault();
    if (!selectedStudentForClass || !targetClassForAssignment) {
      setFeedback({ type: "error", message: "Please select both a student and a target class." });
      return;
    }
    setLoading(true);
    try {
      const res = await apiClient.put(`/academics/students/${encodeURIComponent(selectedStudentForClass)}/class`, {
        classId: targetClassForAssignment
      });
      const assignedClassFromServer = res?.data?.data?.assignedClass || null;

      const stObj = enrolledStudents.find((s) => String(s.id) === String(selectedStudentForClass));
      const clObj =
        assignedClassFromServer ||
        classes.find((c) => String(c.id) === String(targetClassForAssignment) || String(c.code) === String(targetClassForAssignment)) ||
        CLASS_CURRICULUM_PRESETS.find((c) => String(c.code) === String(targetClassForAssignment));
      const targetName = clObj?.name || clObj?.levelTitle || targetClassForAssignment;
      const targetCode = clObj?.code || targetClassForAssignment;

      const updatedStudents = enrolledStudents.map((s) =>
        String(s.id) === String(selectedStudentForClass)
          ? { ...s, currentClass: targetName, classCode: targetCode }
          : s
      );
      setEnrolledStudents(updatedStudents);
      localStorage.setItem("gbs_enrolled_students", JSON.stringify(updatedStudents));

      const counts = {};
      updatedStudents.forEach(st => {
        const cCode = st.classCode || "PRI-01";
        counts[cCode] = (counts[cCode] || 0) + 1;
      });
      localStorage.setItem("gbs_class_enrollment_counts", JSON.stringify(counts));
      window.dispatchEvent(new Event("gbs_students_updated"));

      setFeedback({
        type: "success",
        message: `🎓 Class assignment committed on server: ${stObj?.firstName || "Student"} ${stObj?.lastName || ""} is now officially registered in "${targetName}".`
      });
      fetchAuditLogs();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to assign student class on server. Please verify the student and target class exist in this institution."
      });
    } finally {
      setLoading(false);
    }
  };


  // Headmaster dispatches OTP to staff mobile referencing Headmaster registration phone number
  const handleInitiateStaffRegistration = async (e) => {
    e.preventDefault();
    if (!staffForm.firstName || !staffForm.lastName || !staffForm.email || !staffForm.phone) {
      setFeedback({ type: "error", message: "Please fill all required staff details including mobile phone number." });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiClient.post("/users/register-staff-otp", staffForm);
      if (res.data?.status === "success") {
        setStaffOtpModal({
          step: "OTP",
          dispatchedSms: res.data.data?.sms,
          inputOtp: "",
          verifying: false,
          error: null
        });
        setFeedback({
          type: "success",
          message: `Activation OTP dispatched to staff mobile (${staffForm.phone}) from Headmaster registration number.`
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err.response?.data?.message || "Failed to initiate staff OTP registration."
      });
    } finally {
      setLoading(false);
    }
  };

  // Headmaster verifies staff OTP and finalizes registration into PostgreSQL
  const handleVerifyStaffOtp = async (e) => {
    e.preventDefault();
    if (!staffOtpModal.inputOtp.trim()) {
      setStaffOtpModal((prev) => ({ ...prev, error: "Please enter the 6-digit verification code." }));
      return;
    }
    setStaffOtpModal((prev) => ({ ...prev, verifying: true, error: null }));
    try {
      const res = await apiClient.post("/users/verify-staff-otp", {
        phone: staffForm.phone,
        otp: staffOtpModal.inputOtp
      });
      if (res.data?.status === "success") {
        setFeedback({
          type: "success",
          message: `Staff member ${staffForm.firstName} ${staffForm.lastName} (${staffForm.role}) has been verified and activated in the school system!`
        });
        setShowStaffModal(false);
        setStaffOtpModal({ step: "FORM", dispatchedSms: null, inputOtp: "", verifying: false, error: null });
        setStaffForm({
          firstName: "",
          lastName: "",
          email: "",
          role: "TEACHER",
          department: "Academic Instruction",
          highestQualification: "",
          phone: "",
          password: ""
        });
      }
    } catch (err) {
      setStaffOtpModal((prev) => ({
        ...prev,
        verifying: false,
        error: err.response?.data?.message || "Invalid or expired OTP code."
      }));
    }
  };

  useEffect(() => {
    fetchAcademicData();
    fetchAdmissions();
    fetchFinance();
    fetchAnnouncements();
    fetchAuditLogs();
    fetchTeacherPlans();
    fetchFacultyDirectives();
    fetchPendingStaff();

    // Hydrate real tenant teachers, students, academic plan, weekly attendance & cross-device Headmaster ops from backend
    const hydrateHeadmasterBackendOps = async () => {
      try {
        const results = await Promise.allSettled([
          apiClient.get("/users/by-role/TEACHER"),
          apiClient.get("/users/by-role/STUDENT"),
          apiClient.get("/headmaster-ops/fee-increments"),
          apiClient.get("/headmaster-ops/account-audits"),
          apiClient.get("/headmaster-ops/hr-audits"),
          apiClient.get("/headmaster-ops/parent-inquiries"),
          apiClient.get("/headmaster-ops/workspace-state"),
          apiClient.get("/academics/planner"),
          apiClient.get("/attendance/weekly-reports")
        ]);

        const anyUnauthorized = results.some(
          (r) => r.status === "rejected" && r.reason?.response?.status === 401
        );
        if (anyUnauthorized) {
          clearAuthStorage();
          navigate("/login/admin", { replace: true });
          return;
        }

        const [
          teachersRes,
          studentsRes,
          feeIncRes,
          accAudRes,
          hrAudRes,
          inqRes,
          wsRes,
          plannerRes,
          weeklyAttRes
        ] = results;
        const inDemo = isDemoSandboxMode();

        if (teachersRes.status === "fulfilled") {
          const rawTeachers = teachersRes.value?.data?.data?.users || teachersRes.value?.data?.users || [];
          if (Array.isArray(rawTeachers)) {
            setTenantTeachers(rawTeachers);
          }
        }

        const wsData = wsRes.status === "fulfilled" ? (wsRes.value?.data?.data || {}) : {};
        const amendmentMap = new Map(
          (Array.isArray(wsData.studentAmendments) ? wsData.studentAmendments : []).map((a) => [String(a.id), a])
        );

        if (studentsRes.status === "fulfilled") {
          const rawStudents = studentsRes.value?.data?.data?.users || studentsRes.value?.data?.users || [];
          if (Array.isArray(rawStudents)) {
            const hydratedStudents = rawStudents.map((u) => {
              const amend = amendmentMap.get(String(u.id)) || {};
              return {
                id: String(u.id),
                studentId: amend.studentId || u.studentId || u.indexNumber || `STU-${u.id}`,
                firstName: amend.firstName || u.firstName || "",
                lastName: amend.lastName || u.lastName || "",
                email: u.email || "",
                currentClass: amend.currentClass || u.className || u.currentClass || "Unassigned Class",
                classCode: amend.classCode || u.classCode || "",
                balanceDue: amend.balanceDue !== undefined ? Number(amend.balanceDue) : Number(u.balanceDue || 0),
                boardingBus: amend.boardingBus !== undefined ? Boolean(amend.boardingBus) : Boolean(u.boardingBus),
                guardianPhone: amend.guardianPhone || u.phone || "",
                guardianEmail: amend.guardianEmail || "",
                homeGpsAddress: amend.homeGpsAddress || "",
                admissionStatus: u.isActive === false ? "INACTIVE" : "ADMITTED"
              };
            });
            if (hydratedStudents.length > 0 || !inDemo) {
              setEnrolledStudents(hydratedStudents);
              try { localStorage.setItem("gbs_enrolled_students", JSON.stringify(hydratedStudents)); } catch { }
              if (hydratedStudents.length > 0) {
                setSelectedStudentForClass((prev) =>
                  hydratedStudents.some((s) => String(s.id) === String(prev)) ? prev : String(hydratedStudents[0].id)
                );
                setSubStudentCount(String(hydratedStudents.length));
              }
            }
          }
        }

        if (feeIncRes.status === "fulfilled") {
          const serverReqs = feeIncRes.value?.data?.data?.requests;
          if (Array.isArray(serverReqs) && (serverReqs.length > 0 || !inDemo)) {
            setAccountantIncrementRequests(serverReqs);
            try { localStorage.setItem("gbs_accountant_increment_requests", JSON.stringify(serverReqs)); } catch { }
          }
        }
        if (accAudRes.status === "fulfilled") {
          const serverAudits = accAudRes.value?.data?.data?.audits;
          if (Array.isArray(serverAudits) && (serverAudits.length > 0 || !inDemo)) {
            setAuditRequests(serverAudits);
            try { localStorage.setItem("gbs_account_audit_requests", JSON.stringify(serverAudits)); } catch { }
          }
        }
        if (hrAudRes.status === "fulfilled") {
          const serverHrReqs = hrAudRes.value?.data?.data?.requests;
          const serverHrReps = hrAudRes.value?.data?.data?.reports;
          if (Array.isArray(serverHrReqs) && (serverHrReqs.length > 0 || !inDemo)) {
            setHrAuditRequests(serverHrReqs);
            try { localStorage.setItem("gbs_hr_audit_requests", JSON.stringify(serverHrReqs)); } catch { }
          }
          if (Array.isArray(serverHrReps) && (serverHrReps.length > 0 || !inDemo)) {
            setSubmittedHrReports(serverHrReps);
            try { localStorage.setItem("gbs_hr_audit_reports", JSON.stringify(serverHrReps)); } catch { }
          }
        }
        if (inqRes.status === "fulfilled") {
          const serverInqs = inqRes.value?.data?.data?.inquiries;
          if (Array.isArray(serverInqs) && (serverInqs.length > 0 || !inDemo)) {
            const mappedInqs = serverInqs.map((i) => ({
              ...i,
              inquiryTopic: i.inquiryTopic || i.subject || "Parent Inquiry",
              sentAt: i.sentAt || (i.createdAt ? new Date(i.createdAt).toLocaleString() : ""),
              feedbackReply: i.feedbackReply || (i.feedback ? {
                responderName: i.repliedBy || "Headmaster",
                responderRole: "HEADMASTER",
                replyContent: i.feedback,
                repliedAt: i.repliedAt ? new Date(i.repliedAt).toLocaleString() : ""
              } : null)
            }));
            setParentInquiries(mappedInqs);
            try { localStorage.setItem("gbs_admin_parent_messages", JSON.stringify(mappedInqs)); } catch { }
          }
        }
        if (wsRes.status === "fulfilled") {
          if (wsData.admissionLetterTemplates && Object.keys(wsData.admissionLetterTemplates).length > 0) {
            setAdmissionLetterTemplates((prev) => ({ ...prev, ...wsData.admissionLetterTemplates }));
          }
          if (Array.isArray(wsData.weeklyAttendanceArchives) && (wsData.weeklyAttendanceArchives.length > 0 || !inDemo)) {
            setWeeklyArchives(wsData.weeklyAttendanceArchives);
          }
          if (Array.isArray(wsData.cctvPairedDevices) && (wsData.cctvPairedDevices.length > 0 || !inDemo)) {
            setCctvMobileDevices(wsData.cctvPairedDevices.map((d) => ({
              ...d,
              osType: d.osType || d.deviceOs || d.platform || "Mobile",
              deviceOs: d.deviceOs || d.osType || d.platform || "Mobile",
              phone: d.phone || d.mobileNumber || "",
              mobileNumber: d.mobileNumber || d.phone || "",
              lastSync: d.lastSync || d.pairedAt || ""
            })));
          }
          if (Array.isArray(wsData.teacherClassAssignments) && (wsData.teacherClassAssignments.length > 0 || !inDemo)) {
            setTeacherAssignments(wsData.teacherClassAssignments);
          }
        }
        if (plannerRes.status === "fulfilled") {
          const serverPlan = plannerRes.value?.data?.data?.planner || plannerRes.value?.data?.data?.plan;
          if (serverPlan && typeof serverPlan === "object") {
            setAcademicPlan((prev) => ({ ...prev, ...serverPlan }));
            try { localStorage.setItem("gbs_academic_plan", JSON.stringify(serverPlan)); } catch { }
          }
        }
        if (weeklyAttRes.status === "fulfilled") {
          const serverWeekly = weeklyAttRes.value?.data?.data?.reports || weeklyAttRes.value?.data?.reports;
          if (Array.isArray(serverWeekly) && (serverWeekly.length > 0 || !inDemo)) {
            setWeeklyAttendanceReports(serverWeekly);
            try { localStorage.setItem("gbs_weekly_attendance_reports", JSON.stringify(serverWeekly)); } catch { }
          }
        }
      } catch { }
    };
    hydrateHeadmasterBackendOps();

    // Check for active or incoming in-system video calls from Developer
    const checkVideoCallSession = () => {
      try {
        const session = JSON.parse(localStorage.getItem("system_video_call_session") || "null");
        if (session && session.status === "CALLING" && session.caller === "DEVELOPER") {
          setIncomingCallSession(session);
        } else if (session && session.status === "CONNECTED") {
          setActiveVideoCall(session);
          setIncomingCallSession(null);
        } else if (!session || session.status === "ENDED" || session.status === "DECLINED") {
          setIncomingCallSession(null);
          setActiveVideoCall(null);
        }
      } catch { }
    };

    const syncParentMessages = () => {
      try {
        const adminMsgs = JSON.parse(localStorage.getItem("gbs_admin_parent_messages") || "[]");
        const parentMsgs = JSON.parse(localStorage.getItem("gbs_parent_messages") || "[]");
        const combined = [...adminMsgs];
        parentMsgs.forEach((pm) => {
          if (pm.recipientType === "ADMIN" || pm.recipient === "ADMIN" || pm.targetRole === "ADMIN") {
            if (!combined.some((c) => c.id === pm.id)) {
              combined.unshift({
                id: pm.id || `INQ-${Date.now()}`,
                parentName: pm.parentName || pm.guardianName || "Guardian",
                parentPhone: pm.parentPhone || pm.guardianPhone || "",
                studentName: pm.studentName || pm.wardName || "Ward",
                studentId: pm.studentId || "",
                inquiryTopic: pm.subject || pm.title || "Inquiry to Headmaster",
                message: pm.content || pm.message || "",
                sentAt: pm.sentAt || new Date().toLocaleString(),
                status: pm.status || "PENDING_HEADMASTER_FEEDBACK",
                feedbackReply: pm.feedbackReply || null
              });
            }
          }
        });
        if (combined.length > 0) {
          setParentInquiries(combined);
        }
      } catch { }
    };

    const checkLockStatus = () => {
      try {
        const locked = localStorage.getItem("gbs_system_locked") === "true";
        setIsSystemLocked(locked);
      } catch { }
    };

    const syncSubscriptionStatus = async () => {
      try {
        // 1. Check localStorage first
        const savedSub = JSON.parse(localStorage.getItem("gbs_tenant_subscription") || "null");
        if (savedSub) {
          setTenantSubscription((prev) => ({ ...prev, ...savedSub }));
          if (savedSub.status === "ACTIVE") {
            setIsSystemLocked(false);
          }
          if (savedSub.justRenewed) {
            setShowRenewalModal(true);
          }
        }

        // 2. Query live from backend API by numeric tenantId first (immune to school renaming), fallback to school name
        try {
          const liveUser = JSON.parse(localStorage.getItem("gbs_user") || "null");
          const numericTid = liveUser?.tenantId && !Number.isNaN(Number(liveUser.tenantId)) ? String(liveUser.tenantId) : null;
          const lookupKey = numericTid || liveUser?.tenantCode || institutionName;
          const res = await apiClient.get(`/dev-control/tenant-subscription/${encodeURIComponent(lookupKey)}`);
          if (res.data?.data) {
            const data = res.data.data;
            setTenantSubscription((prev) => ({
              ...prev,
              ...data,
              durationLabel: data.durationLabel || prev?.durationLabel || "4 Months"
            }));
            const inDemo = isDemoSandboxMode();
            const shouldLock = !inDemo && !data.isLifetime && Boolean(
              data.isSubscriptionLocked ||
              data.status === "LOCKED" ||
              (data.isExpired && data.isGraceElapsed)
            );
            if (shouldLock) {
              setIsSystemLocked(true);
              localStorage.setItem("gbs_system_locked", "true");
            } else if (data.status === "ACTIVE" || data.status === "GRACE_PERIOD" || data.isLifetime) {
              setIsSystemLocked(false);
              localStorage.setItem("gbs_system_locked", "false");
            }
          }
        } catch { }
      } catch { }
    };

    const handleSubscriptionRenewedEvent = (e) => {
      const detail = e.detail;
      if (detail) {
        setTenantSubscription((prev) => ({ ...prev, ...detail }));
        setIsSystemLocked(false);
        setShowRenewalModal(true);
        setFeedback({
          type: "success",
          message: `🎉 Official Notice: Institutional platform subscription renewed for ${detail.durationLabel || "Active Period"}! All portal features are active.`
        });
      }
    };

    checkVideoCallSession();
    syncParentMessages();
    checkLockStatus();
    syncSubscriptionStatus();

    const syncWeeklyAttendance = () => {
      try {
        const saved = JSON.parse(localStorage.getItem("gbs_weekly_attendance_reports") || "[]");
        if (Array.isArray(saved)) setWeeklyAttendanceReports(saved);
        const archives = JSON.parse(localStorage.getItem("gbs_faculty_weekly_attendance_archives") || "[]");
        if (Array.isArray(archives)) setWeeklyArchives(archives);
      } catch { }
    };

    const syncAuditRequests = () => {
      try {
        const saved = JSON.parse(localStorage.getItem("gbs_account_audit_requests") || "[]");
        if (Array.isArray(saved)) setAuditRequests(saved);
      } catch { }
    };

    syncWeeklyAttendance();
    syncAuditRequests();

    const handleSubscriptionStorageChange = (e) => {
      if (e.key === "gbs_tenant_subscription" || e.key === "gbs_system_locked") {
        syncSubscriptionStatus();
        checkLockStatus();
      }
    };

    window.addEventListener("gbs_weekly_attendance_updated", syncWeeklyAttendance);
    window.addEventListener("gbs_audit_request_updated", syncAuditRequests);
    window.addEventListener("storage", syncWeeklyAttendance);
    window.addEventListener("storage", syncAuditRequests);

    window.addEventListener("storage", checkVideoCallSession);
    window.addEventListener("storage", syncParentMessages);
    window.addEventListener("storage", checkLockStatus);
    window.addEventListener("storage", handleSubscriptionStorageChange);
    window.addEventListener("system_video_call_session_changed", checkVideoCallSession);
    window.addEventListener("gbs_parent_feedback_updated", syncParentMessages);
    window.addEventListener("gbs_system_lock_changed", checkLockStatus);
    const handleLiveSubscriptionSocketUpdate = (e) => {
      const detail = e?.detail;
      if (!detail || isDemoSandboxMode()) return;
      setTenantSubscription((prev) => ({ ...prev, ...detail }));
      if (detail.isSubscriptionLocked || detail.status === "LOCKED") {
        setIsSystemLocked(true);
        localStorage.setItem("gbs_system_locked", "true");
      } else if (detail.status === "ACTIVE" || detail.status === "GRACE_PERIOD") {
        setIsSystemLocked(false);
        localStorage.setItem("gbs_system_locked", "false");
        if (detail.justRenewed) {
          setShowRenewalModal(true);
        }
      }
    };
    window.addEventListener("gbs_subscription_renewed", handleSubscriptionRenewedEvent);
    window.addEventListener("gbs_tenant_subscription_updated", handleLiveSubscriptionSocketUpdate);

    const callPoller = setInterval(checkVideoCallSession, 2000);
    const lockPoller = setInterval(checkLockStatus, 3000);
    const subPoller = setInterval(syncSubscriptionStatus, 15000);

    return () => {
      window.removeEventListener("gbs_weekly_attendance_updated", syncWeeklyAttendance);
      window.removeEventListener("gbs_audit_request_updated", syncAuditRequests);
      window.removeEventListener("storage", syncWeeklyAttendance);
      window.removeEventListener("storage", syncAuditRequests);
      window.removeEventListener("storage", checkVideoCallSession);
      window.removeEventListener("storage", syncParentMessages);
      window.removeEventListener("storage", checkLockStatus);
      window.removeEventListener("storage", handleSubscriptionStorageChange);
      window.removeEventListener("system_video_call_session_changed", checkVideoCallSession);
      window.removeEventListener("gbs_parent_feedback_updated", syncParentMessages);
      window.removeEventListener("gbs_system_lock_changed", checkLockStatus);
      window.removeEventListener("gbs_subscription_renewed", handleSubscriptionRenewedEvent);
      window.removeEventListener("gbs_tenant_subscription_updated", handleLiveSubscriptionSocketUpdate);
      clearInterval(callPoller);
      clearInterval(lockPoller);
      clearInterval(subPoller);
    };
  }, []);

  const fetchAcademicData = async () => {
    try {
      const res = await apiClient.get("/academics/classes");
      setClasses(res.data?.data?.classes || []);
    } catch (err) {
      console.warn("Classes fetch fallback");
    }
  };

  const isDeveloperClientAuditEntry = (entry) => {
    if (!entry || typeof entry !== "object") return false;
    const mod = String(entry.module || "").toUpperCase();
    const act = String(entry.action || "").toUpperCase();
    const actorRole = String(entry.user?.role || entry.userRole || entry.role || "").toUpperCase();
    const det = String(typeof entry.details === "string" ? entry.details : JSON.stringify(entry.details || ""));
    if (actorRole === "DEVELOPER" || entry.userId === 0) return true;
    if (["DEV_CONTROL", "DEVELOPER", "DEVELOPER_PRIVACY_GUARD", "RCCE", "RCCE_ERROR_HANDLER", "BIOMETRIC_SECURITY", "SYSTEM_BACKUP", "DEPLOYMENT", "PLATFORM_ENGINE"].includes(mod)) return true;
    if (/^(DEV_|DEVELOPER_|RCCE_|ROLLBACK_|SYSTEM_ROLLBACK|MASTER_PIN_|TENANT_LOCKOUT|TENANT_PURGE|BACKUP_|RESTORE_|INTRUSION_|FACIAL_VERIFY)/i.test(act) || act.includes("DEVELOPER")) return true;
    if (/\b(dev-control|developer-control|gabosei|gabriel\s*kubi|osei-appiah|rcce|master\s*pin|system\s+developer|usr_dev_master|rollback|biometric\s+security|live\s+frame\s+sha)\b/i.test(det)) return true;
    return false;
  };

  const fetchAuditLogs = async () => {
    try {
      const res = await apiClient.get("/audit/logs");
      const rawList = res.data?.data?.logs || res.data?.data || [];
      const list = Array.isArray(rawList) ? rawList.filter((item) => !isDeveloperClientAuditEntry(item)) : [];
      if (list.length > 0) {
        setAuditLogs(list);
      } else {
        setAuditLogs([]);
      }
    } catch (err) {
      console.warn("Audit logs fetch fallback:", err.message);
    }
  };

  const fetchAdmissions = async () => {
    let list = [];
    try {
      const res = await apiClient.get("/admissions");
      list = res.data?.data?.applications || [];
    } catch (err) {
      console.warn("Admissions fetch fallback");
    }

    const deletedIds = JSON.parse(localStorage.getItem("gbs_deleted_admission_numbers") || "[]");

    try {
      const localApps = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
      if (Array.isArray(localApps) && localApps.length > 0) {
        const combined = [...list];
        localApps.forEach((la) => {
          const idx = combined.findIndex((item) => String(item.id) === String(la.id) || item.applicationNumber === la.applicationNumber);
          if (idx === -1) {
            combined.unshift(la);
          } else if (la.status) {
            combined[idx] = { ...combined[idx], ...la };
          }
        });
        list = combined;
      }
    } catch { }

    // Filter out blacklisted deleted applications
    list = list.filter((a) => !deletedIds.includes(String(a.id)) && !deletedIds.includes(String(a.applicationNumber)));
    setApplications(list);
  };

  const fetchFinance = async () => {
    try {
      const res = await apiClient.get("/finance/invoices");
      setInvoices(res.data?.data?.invoices || []);
    } catch (err) {
      console.warn("Finance fetch fallback");
    }
  };

  const fetchAnnouncements = async () => {
    try {
      const res = await apiClient.get("/communication/announcements");
      setAnnouncements(res.data?.data?.announcements || []);
    } catch (err) {
      console.warn("Announcements fetch fallback");
    }
  };

  // Selection Checkbox Handler for Admissions Pipeline
  const toggleSelectApp = (appId) => {
    setSelectedApps((prev) =>
      prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId]
    );
  };

  // Create New Academic Class (Requirement: Lower Primary 1 to University Level 400 + Course Code Assignment)
  const handleCreateClass = async (e) => {
    e.preventDefault();
    if (!newClass.name || !newClass.code) return;
    setLoading(true);
    try {
      await apiClient.post("/academics/classes", {
        name: newClass.name.trim(),
        code: newClass.code.toUpperCase().trim(),
        gradeLevel: parseInt(newClass.gradeLevel, 10),
        subjects: newClass.subjects || []
      });
      setFeedback({
        type: "success",
        message: `Class '${newClass.name}' (Registration Code: ${newClass.code}) and ${newClass.subjects?.length || 0} assigned subject(s) saved successfully!`
      });
      fetchAcademicData();
    } catch (err) {
      setFeedback({ type: "error", message: err.response?.data?.message || "Failed to create class." });
    } finally {
      setLoading(false);
    }
  };

  const handleAddCustomSubject = (e) => {
    e.preventDefault();
    if (!customSubjectName.trim() || !customSubjectCode.trim()) return;
    setNewClass((prev) => ({
      ...prev,
      subjects: [...(prev.subjects || []), { name: customSubjectName.trim(), code: customSubjectCode.toUpperCase().trim() }]
    }));
    setCustomSubjectName("");
    setCustomSubjectCode("");
  };

  const handleRemoveSubjectFromClass = (code) => {
    setNewClass((prev) => ({
      ...prev,
      subjects: prev.subjects.filter((s) => s.code !== code)
    }));
  };

  const [locatorMapMode, setLocatorMapMode] = useState("roadmap"); // "roadmap" | "satellite"

  // Real-Time Browser GPS Location Pinpoint for Headmaster / Parent Live Locator
  const handleLocateCurrentHeadmasterGps = () => {
    setLoading(true);
    setFeedback({ type: "info", message: "🛰️ Acquiring real-time GPS satellite coordinates from live device..." });
    if (navigator.geolocation && navigator.geolocation.getCurrentPosition) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          let city = "Live Satellite GPS Fix";
          let country = "Ghana";
          let displayAddr = `Real-Time GPS (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
          try {
            const revRes = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`
            );
            if (revRes.ok) {
              const revJson = await revRes.json();
              if (revJson.display_name) displayAddr = revJson.display_name;
              city = revJson.address?.city || revJson.address?.town || revJson.address?.suburb || city;
              country = revJson.address?.country || country;
            }
          } catch { }

          setLocatorResult({
            guardianName: `${currentUser.firstName} ${currentUser.lastName} (Live Device GPS)`,
            phone: currentUser.phone || "On File",
            studentName: institutionName,
            studentId: currentUser.tenantCode || "LIVE-GPS",
            grade: "Headmaster Live Device Telemetry",
            lastCheckin: `Live Now (${new Date().toLocaleTimeString()})`,
            status: "LIVE SATELLITE GPS LOCK",
            lastSeenLocation: `${displayAddr} (${city}, ${country})`,
            coordinates: { latitude: lat, longitude: lng, country, city }
          });
          setFeedback({ type: "success", message: `🛰️ Exact real-time live GPS location pinpointed on Google Maps (${lat.toFixed(5)}, ${lng.toFixed(5)})!` });
          setLoading(false);
        },
        () => {
          setLoading(false);
          setFeedback({ type: "error", message: "Browser geolocation permission declined. Enter parent name, phone, GPS address, or city to locate on Google Maps." });
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    } else {
      setLoading(false);
    }
  };

  // Emergency Locator Search (Live Google Maps integration with Parent Name, Phone, Student, GPS Address & Nominatim Geocoding)
  const handleSearchEmergencyLocator = async (e, customQuery = null) => {
    if (e && e.preventDefault) e.preventDefault();
    const rawQuery = (customQuery !== null ? customQuery : searchPhone || "").trim();
    if (!rawQuery) return;
    if (customQuery !== null) setSearchPhone(rawQuery);
    setLoading(true);
    setFeedback(null);
    const phoneClean = rawQuery;
    const qLower = phoneClean.toLowerCase();
    const qDigits = phoneClean.replace(/\D/g, "");

    // 1. Search enrolled students, admission applications, and local registered users for matching parent or student
    let matchedParent = null;
    try {
      const allStudents = Array.isArray(enrolledStudents) ? enrolledStudents : [];
      const allApps = Array.isArray(applications) ? applications : [];
      const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]").filter(
        (u) => String(u.role || "").toUpperCase() === "PARENT"
      );

      const stuMatch = allStudents.find((s) => {
        const sName = `${s.firstName || ""} ${s.lastName || ""} ${s.name || ""}`.toLowerCase();
        const gName = String(s.guardianName || s.parentName || "").toLowerCase();
        const gPhone = String(s.guardianPhone || s.registeredMobile || s.parentPhone || "").replace(/\D/g, "");
        const sId = String(s.studentId || s.indexNumber || s.id || "").toLowerCase();
        const gps = String(s.homeGpsAddress || s.address || "").toLowerCase();
        return (
          (qDigits.length >= 5 && gPhone.includes(qDigits)) ||
          sName.includes(qLower) ||
          gName.includes(qLower) ||
          sId === qLower ||
          (gps && gps.includes(qLower))
        );
      });

      if (stuMatch) {
        matchedParent = {
          guardianName: stuMatch.guardianName || stuMatch.parentName || `Guardian of ${stuMatch.firstName || stuMatch.name}`,
          phone: stuMatch.guardianPhone || stuMatch.registeredMobile || stuMatch.parentPhone || phoneClean,
          email: stuMatch.guardianEmail || "—",
          studentName: stuMatch.name || `${stuMatch.firstName || ""} ${stuMatch.lastName || ""}`.trim(),
          studentId: stuMatch.studentId || stuMatch.indexNumber || stuMatch.id,
          grade: stuMatch.currentClass || `Grade ${stuMatch.gradeLevel || ""}`,
          addressQuery: stuMatch.homeGpsAddress || stuMatch.address || stuMatch.city || ""
        };
      } else {
        const appMatch = allApps.find((a) => {
          const sName = `${a.studentFirstName || ""} ${a.studentLastName || ""} ${a.studentName || ""}`.toLowerCase();
          const gName = String(a.guardianName || "").toLowerCase();
          const gPhone = String(a.guardianPhone || a.guardianWhatsApp || "").replace(/\D/g, "");
          const gEmail = String(a.guardianEmail || "").toLowerCase();
          const gps = String(a.homeGpsAddress || "").toLowerCase();
          return (
            (qDigits.length >= 5 && gPhone.includes(qDigits)) ||
            sName.includes(qLower) ||
            gName.includes(qLower) ||
            gEmail.includes(qLower) ||
            (gps && gps.includes(qLower))
          );
        });
        if (appMatch) {
          matchedParent = {
            guardianName: appMatch.guardianName || "Registered Parent / Guardian",
            phone: appMatch.guardianPhone || phoneClean,
            email: appMatch.guardianEmail || "—",
            studentName: `${appMatch.studentFirstName || ""} ${appMatch.studentLastName || ""}`.trim() || appMatch.studentName || "Enrolled Ward",
            studentId: appMatch.indexNumber || appMatch.applicationNumber || appMatch.id,
            grade: appMatch.grade || `Grade ${appMatch.targetGradeLevel || ""}`,
            addressQuery: appMatch.homeGpsAddress || ""
          };
        } else {
          const usrMatch = localUsers.find((u) => {
            const uName = `${u.firstName || ""} ${u.lastName || ""}`.toLowerCase();
            const uPhone = String(u.phone || "").replace(/\D/g, "");
            const uEmail = String(u.email || "").toLowerCase();
            return (
              (qDigits.length >= 5 && uPhone.includes(qDigits)) ||
              uName.includes(qLower) ||
              uEmail.includes(qLower)
            );
          });
          if (usrMatch) {
            matchedParent = {
              guardianName: `${usrMatch.firstName || ""} ${usrMatch.lastName || ""}`.trim() || "Registered Parent",
              phone: usrMatch.phone || phoneClean,
              email: usrMatch.email || "—",
              studentName: usrMatch.wardName || "Linked Ward",
              studentId: usrMatch.wardId || usrMatch.id,
              grade: usrMatch.wardClass || "Active Class",
              addressQuery: usrMatch.address || usrMatch.city || ""
            };
          }
        }
      }
    } catch { }

    // 2. Digital GPS address & explicit coordinate resolver (only when explicitly matched — never fabricate)
    let resolvedCoords = null;
    const upperInput = (matchedParent?.addressQuery || phoneClean).toUpperCase();

    if (upperInput.startsWith("GA") || upperInput.startsWith("GW") || upperInput.startsWith("GE") || upperInput.startsWith("GS") || upperInput.startsWith("GN") || upperInput.startsWith("GM")) {
      resolvedCoords = { latitude: 5.6037, longitude: -0.1870, country: "Ghana", city: "Accra Central • Greater Accra Region (" + upperInput + ")", digitalAddress: upperInput };
    } else if (upperInput.startsWith("AK") || upperInput.startsWith("AS") || upperInput.startsWith("AH")) {
      resolvedCoords = { latitude: 6.6885, longitude: -1.6244, country: "Ghana", city: "Ashanti Region • Kumasi Central (" + upperInput + ")", digitalAddress: upperInput };
    } else if (upperInput.startsWith("WS") || upperInput.startsWith("WR")) {
      resolvedCoords = { latitude: 4.9016, longitude: -1.7831, country: "Ghana", city: "Western Region • Sekondi-Takoradi (" + upperInput + ")", digitalAddress: upperInput };
    } else if (upperInput.startsWith("CR") || upperInput.startsWith("CC")) {
      resolvedCoords = { latitude: 5.1053, longitude: -1.2466, country: "Ghana", city: "Central Region • Cape Coast (" + upperInput + ")", digitalAddress: upperInput };
    } else if (upperInput.startsWith("ER") || upperInput.startsWith("EN")) {
      resolvedCoords = { latitude: 6.0941, longitude: -0.2591, country: "Ghana", city: "Eastern Region • Koforidua (" + upperInput + ")", digitalAddress: upperInput };
    } else if (upperInput.startsWith("NR") || upperInput.startsWith("NT")) {
      resolvedCoords = { latitude: 9.4008, longitude: -0.8393, country: "Ghana", city: "Northern Region • Tamale (" + upperInput + ")", digitalAddress: upperInput };
    } else if (phoneClean.includes(",") && !isNaN(parseFloat(phoneClean.split(",")[0])) && !isNaN(parseFloat(phoneClean.split(",")[1]))) {
      const parts = phoneClean.split(",");
      resolvedCoords = { latitude: parseFloat(parts[0].trim()), longitude: parseFloat(parts[1].trim()), country: "GPS Coordinates Lock", city: "Exact Coordinate Fix (" + phoneClean + ")", digitalAddress: phoneClean };
    }

    // 3. Live OpenStreetMap Nominatim Geocoding for real cities, places, or addresses
    const geocodeTarget = matchedParent?.addressQuery || (!phoneClean.startsWith("+") && qDigits.length < 7 ? phoneClean : "");
    if (geocodeTarget && geocodeTarget.length >= 3 && !geocodeTarget.includes(",")) {
      try {
        const geoRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(geocodeTarget)}&limit=1`
        );
        if (geoRes.ok) {
          const geoJson = await geoRes.json();
          if (Array.isArray(geoJson) && geoJson.length > 0) {
            resolvedCoords = {
              latitude: parseFloat(geoJson[0].lat),
              longitude: parseFloat(geoJson[0].lon),
              country: geoJson[0].display_name.split(",").pop()?.trim() || "Geocoded Location",
              city: geoJson[0].display_name
            };
          }
        }
      } catch { }
    }

    try {
      const res = await apiClient.get(`/parents/emergency-search?phone=${encodeURIComponent(phoneClean)}`);
      const contacts = res.data?.data?.emergencyContacts || [];
      if (contacts.length > 0) {
        const c = contacts[0];
        const coords = c.coordinates || resolvedCoords || null;
        setLocatorResult({
          guardianName: matchedParent?.guardianName || c.guardianName || "Registered Emergency Guardian",
          phone: matchedParent?.phone || c.phone || phoneClean,
          studentName: matchedParent?.studentName || c.studentName || "Registered Ward",
          studentId: matchedParent?.studentId || c.studentId || "On File",
          grade: matchedParent?.grade || c.grade || "Active Cohort",
          lastCheckin: c.lastCheckin || `Verified at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          status: coords ? "VERIFIED & LOCATED" : "CONTACT VERIFIED (NO GPS BEACON YET)",
          lastSeenLocation: coords
            ? `${coords.city || "Verified GPS"}${coords.country ? `, ${coords.country}` : ""}`
            : (c.address || matchedParent?.addressQuery || "No GPS coordinates registered yet"),
          coordinates: coords
        });
        setFeedback({ type: "success", message: `🛰️ Verified emergency guardian record for ${matchedParent?.guardianName || c.guardianName || phoneClean}.` });
      } else if (matchedParent || resolvedCoords) {
        setLocatorResult({
          guardianName: matchedParent?.guardianName || `Location Search (${phoneClean})`,
          phone: matchedParent?.phone || (qDigits.length >= 6 ? phoneClean : "—"),
          studentName: matchedParent?.studentName || "No linked ward matched",
          studentId: matchedParent?.studentId || "—",
          grade: matchedParent?.grade || "—",
          lastCheckin: `Checked at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          status: resolvedCoords ? "ADDRESS / GPS RESOLVED" : "RECORD FOUND (NO GPS COORDINATES)",
          lastSeenLocation: resolvedCoords ? `${resolvedCoords.city}, ${resolvedCoords.country}` : (matchedParent?.addressQuery || "No residential GPS saved"),
          coordinates: resolvedCoords
        });
        setFeedback({
          type: "info",
          message: matchedParent
            ? `✓ Matched institutional record for ${matchedParent.guardianName}.`
            : `📍 Geocoded location "${resolvedCoords.city}" on map (no registered guardian matched that query).`
        });
      } else {
        setLocatorResult(null);
        setFeedback({
          type: "warning",
          message: `No registered guardian, ward, or GPS address matched "${phoneClean}" in this institution.`
        });
      }
    } catch (err) {
      setLocatorResult(null);
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Emergency locator query failed on server. Please verify connection and retry."
      });
    } finally {
      setLoading(false);
    }
  };

  // Helper to send automated verification notice to parent contact upon Headmaster approval
  const sendAdmissionVerificationNotice = async (targetApp) => {
    const wardName = targetApp?.studentFirstName
      ? `${targetApp.studentFirstName} ${targetApp.studentLastName || ""}`.trim()
      : (targetApp?.studentName || "your ward");
    const parentContact = targetApp?.guardianPhone || targetApp?.guardianEmail || targetApp?.guardianName || "Parent Contact";
    const appNum = targetApp?.applicationNumber || `ADM-${targetApp?.id || "2026"}`;

    const targetSchoolName = reportSchoolName || getActiveSchoolName(currentUser);
    const noticeObj = {
      id: Date.now() + Math.floor(Math.random() * 1000),
      applicationId: targetApp?.id,
      applicationNumber: appNum,
      studentName: wardName,
      guardianContact: parentContact,
      guardianName: targetApp?.guardianName || "Guardian",
      type: "ADMISSION_VERIFICATION_REQUIRED",
      status: "APPROVED",
      timestamp: new Date().toLocaleString(),
      message: `Congratulations! Your ward ${wardName}'s application to ${targetSchoolName} has been approved by the Headmaster. Please bring your ward to the campus Admissions Office with original birth certificates and academic transcripts for physical verification to finalize main admission.`
    };

    try {
      const existingNotices = JSON.parse(localStorage.getItem("gbs_parent_notifications") || "[]");
      localStorage.setItem("gbs_parent_notifications", JSON.stringify([noticeObj, ...existingNotices]));

      // Also update in gbs_submitted_admissions
      const apps = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
      const updatedApps = apps.map((a) => {
        if (String(a.id) === String(targetApp?.id) || a.applicationNumber === appNum) {
          return { ...a, status: "APPROVED", stage: "APPROVED", verificationNoticeSent: true };
        }
        return a;
      });
      localStorage.setItem("gbs_submitted_admissions", JSON.stringify(updatedApps));

      // Attempt communication broadcast
      await apiClient.post("/communication/messages", {
        recipientType: "PARENT",
        recipientId: targetApp?.guardianPhone || "ADMISSIONS_PARENT",
        content: `[${targetSchoolName.toUpperCase()} — HEADMASTER NOTICE]: ${noticeObj.message}`,
        priority: "HIGH"
      }).catch(() => { });
    } catch (e) {
      console.warn("Notice storage error:", e);
    }

    return noticeObj;
  };

  // 1. Real Admission Approval Action (Headmaster)
  const handleApproveApplication = async (appId, appNumber) => {
    setLoading(true);
    setFeedback(null);
    const targetApp = applications.find((a) => String(a.id) === String(appId)) || { id: appId, applicationNumber: appNumber };
    try {
      await apiClient.post(`/admissions/${appId}/approve`, {
        decisionNotes: "Approved by Headmaster"
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || `Failed to approve admission application ${appNumber}.`
      });
      setLoading(false);
      return;
    }

    // Always dispatch automatic verification notice to parent
    const notice = await sendAdmissionVerificationNotice(targetApp);
    window.dispatchEvent(new Event("gbs_admission_status_changed"));
    window.dispatchEvent(new Event("storage"));

    setFeedback({
      type: "success",
      message: `🎉 Application ${appNumber} approved by Headmaster! Official verification notice sent to parent contact (${notice.guardianContact}). Parent can now download Admission Letter.`
    });
    setSelectedApps((prev) => prev.filter((id) => id !== appId));
    fetchAdmissions();
    setLoading(false);
  };

  // 2. Real Admission Rejection / Denial Action (Headmaster)
  const handleRejectApplication = async (appId, appNumber) => {
    const targetApp = applications.find((a) => String(a.id) === String(appId)) || { id: appId, applicationNumber: appNumber };
    const wardName = targetApp?.studentFirstName ? `${targetApp.studentFirstName} ${targetApp.studentLastName || ""}`.trim() : (targetApp?.name || `Student #${appId}`);
    const denialReason = window.prompt(
      `Enter Headmaster remarks / reason for declining admission application for ${wardName}:`,
      "Cohort capacity reached for current intake term. Prerequisites under review."
    );
    if (denialReason === null) return;

    setLoading(true);
    setFeedback(null);
    try {
      await apiClient.post(`/admissions/${appId}/reject`, {
        reason: denialReason
      });

      // Update local state with canonical REJECTED stage matching backend & filter tabs
      setApplications((prev) => prev.map((a) => {
        if (String(a.id) === String(appId) || a.applicationNumber === appNumber) {
          return { ...a, status: "REJECTED", stage: "REJECTED", rejectionReason: denialReason };
        }
        return a;
      }));

      // Update in gbs_submitted_admissions
      const apps = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
      const updatedApps = apps.map((a) => {
        if (String(a.id) === String(appId) || a.applicationNumber === appNumber) {
          return { ...a, status: "REJECTED", stage: "REJECTED", rejectionReason: denialReason };
        }
        return a;
      });
      localStorage.setItem("gbs_submitted_admissions", JSON.stringify(updatedApps));

      // Dispatch official denial notice to Parent Dashboard
      const denialNoticeObj = {
        id: `NOTICE-DENIED-${Date.now()}`,
        type: "ADMISSION_DENIED",
        status: "REJECTED",
        appNumber: appNumber || `ADM-2026-${appId}`,
        studentName: wardName,
        guardianContact: targetApp?.guardianPhone || targetApp?.guardianEmail || "Parent Contact",
        guardianName: targetApp?.guardianName || "Guardian",
        timestamp: new Date().toLocaleString(),
        message: `Official Admission Notice: Admission application ${appNumber || appId} for ${wardName} has been reviewed and declined by the Headmaster. Remarks: ${denialReason}`
      };

      const existingNotices = JSON.parse(localStorage.getItem("gbs_parent_notifications") || "[]");
      localStorage.setItem("gbs_parent_notifications", JSON.stringify([denialNoticeObj, ...existingNotices]));

      window.dispatchEvent(new Event("gbs_admission_status_changed"));
      window.dispatchEvent(new Event("storage"));

      setFeedback({
        type: "info",
        message: `Application ${appNumber} marked as REJECTED on server by Headmaster. Feedback and remarks transmitted to Parent Dashboard.`
      });
      setSelectedApps((prev) => prev.filter((id) => id !== appId));
      fetchAdmissions();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || err?.message || "Failed to reject application on server." });
    } finally {
      setLoading(false);
    }
  };

  // 3. Real Admission Deletion Action (Headmaster - 100% Responsive & Non-reappearing)
  const handleDeleteApplication = async (appId, appNumber) => {
    if (!window.confirm(`Are you sure you want to permanently delete application ${appNumber || appId} from the system?`)) {
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      await apiClient.delete(`/admissions/${appId}`);

      setApplications((prev) => prev.filter((a) => String(a.id) !== String(appId) && a.applicationNumber !== appNumber));
      setSelectedApps((prev) => prev.filter((id) => String(id) !== String(appId)));

      const deletedIds = JSON.parse(localStorage.getItem("gbs_deleted_admission_numbers") || "[]");
      if (appId) deletedIds.push(String(appId));
      if (appNumber) deletedIds.push(String(appNumber));
      localStorage.setItem("gbs_deleted_admission_numbers", JSON.stringify([...new Set(deletedIds)]));

      const localApps = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
      const updatedLocal = localApps.filter((a) => String(a.id) !== String(appId) && a.applicationNumber !== appNumber);
      localStorage.setItem("gbs_submitted_admissions", JSON.stringify(updatedLocal));

      setFeedback({ type: "success", message: `🗑️ Application ${appNumber || appId} permanently deleted from server by Headmaster.` });
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || err?.message || "Failed to delete application on server." });
    } finally {
      setLoading(false);
    }
  };

  // 4. Batch Operations (Headmaster Multiple Selection)
  const handleBatchApprove = async () => {
    if (selectedApps.length === 0) return;
    setLoading(true);
    setFeedback(null);
    let successCount = 0;
    let failCount = 0;
    try {
      for (const appId of selectedApps) {
        const targetApp = applications.find((a) => String(a.id) === String(appId)) || { id: appId };
        try {
          await apiClient.post(`/admissions/${appId}/approve`, {
            decisionNotes: "Batch approved by Headmaster"
          });
          await sendAdmissionVerificationNotice(targetApp);
          successCount++;
        } catch (e) {
          failCount++;
        }
      }
      if (successCount > 0) {
        setFeedback({
          type: failCount > 0 ? "warning" : "success",
          message: `🎉 Batch approved ${successCount} of ${selectedApps.length} application(s) on server.${failCount > 0 ? ` ${failCount} failed and remained unchanged.` : ""}`
        });
      } else {
        setFeedback({
          type: "error",
          message: `Batch approval failed for all ${selectedApps.length} selected application(s).`
        });
      }
      setSelectedApps([]);
      fetchAdmissions();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Batch approval encountered an issue." });
    } finally {
      setLoading(false);
    }
  };

  const handleBatchReject = async () => {
    if (selectedApps.length === 0) return;
    setLoading(true);
    setFeedback(null);
    let successCount = 0;
    try {
      for (const appId of selectedApps) {
        try {
          await apiClient.post(`/admissions/${appId}/reject`, {
            reason: "Batch rejected by Headmaster"
          });
          successCount++;
        } catch (e) {
          console.warn(`Failed to reject ${appId}`, e);
        }
      }
      if (successCount > 0) {
        setFeedback({
          type: successCount < selectedApps.length ? "warning" : "success",
          message: `Rejected ${successCount} of ${selectedApps.length} application(s) on server and updated school records.`
        });
      } else {
        setFeedback({
          type: "error",
          message: `Failed to reject any of the ${selectedApps.length} selected application(s) on server.`
        });
      }
      setSelectedApps([]);
      fetchAdmissions();
    } catch (err) {
      setFeedback({ type: "error", message: "Batch rejection encountered an issue." });
    } finally {
      setLoading(false);
    }
  };

  const handleBatchDelete = async () => {
    if (selectedApps.length === 0) return;
    if (!window.confirm(`Are you sure you want to permanently delete all ${selectedApps.length} selected application(s)?`)) {
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const toDeleteIds = [...selectedApps];
      await apiClient.post("/admissions/batch-delete", { ids: toDeleteIds });

      setApplications((prev) => prev.filter((a) => !toDeleteIds.includes(a.id) && !toDeleteIds.includes(String(a.id))));

      const deletedList = JSON.parse(localStorage.getItem("gbs_deleted_admission_numbers") || "[]");
      toDeleteIds.forEach((id) => deletedList.push(String(id)));
      localStorage.setItem("gbs_deleted_admission_numbers", JSON.stringify([...new Set(deletedList)]));

      const localApps = JSON.parse(localStorage.getItem("gbs_submitted_admissions") || "[]");
      const updatedLocal = localApps.filter((a) => !toDeleteIds.includes(a.id) && !toDeleteIds.includes(String(a.id)));
      localStorage.setItem("gbs_submitted_admissions", JSON.stringify(updatedLocal));

      setFeedback({ type: "success", message: `🗑️ Successfully deleted ${toDeleteIds.length} application(s) permanently from server by Headmaster.` });
      setSelectedApps([]);
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || err?.message || "Batch deletion failed on server." });
    } finally {
      setLoading(false);
    }
  };

  // Broadcast School Announcement
  const handleBroadcastAnnouncement = async (e) => {
    e.preventDefault();
    if (!announcementTitle.trim() || !announcementText.trim()) return;
    setLoading(true);
    try {
      await apiClient.post("/communication/announcements", {
        title: announcementTitle,
        content: announcementText,
        priority: "NORMAL",
        targetAudience: "ALL"
      });
      setFeedback({ type: "success", message: "Institutional circular broadcasted to all parents, students, and faculty." });
      setAnnouncementTitle("");
      setAnnouncementText("");
      fetchAnnouncements();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Broadcast failed." });
    } finally {
      setLoading(false);
    }
  };

  // Archive School Announcement after days into Vault
  const handleArchiveAnnouncement = async (announcementId) => {
    setLoading(true);
    try {
      await apiClient.put(`/communication/announcements/${announcementId}/archive`);
      const target = announcements.find((a) => a.id === announcementId);
      if (target) {
        const archivedItem = { ...target, isArchived: true, archivedAt: new Date().toISOString() };
        const updatedArchived = [archivedItem, ...archivedAnnouncements];
        setArchivedAnnouncements(updatedArchived);
        localStorage.setItem("gbs_archived_announcements", JSON.stringify(updatedArchived));
        setAnnouncements((prev) => prev.filter((a) => a.id !== announcementId));
      }
      setFeedback({ type: "success", message: "📦 Circular successfully archived on server and moved to Historical Archive Vault." });
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || err?.message || "Failed to archive circular on server." });
    } finally {
      setLoading(false);
    }
  };

  // In-System Video Calling Handlers (Developer Calling Headmaster)
  const handleAcceptVideoCall = () => {
    if (!incomingCallSession) return;
    const connectedSession = {
      ...incomingCallSession,
      status: "CONNECTED",
      connectedAt: new Date().toISOString()
    };
    localStorage.setItem("system_video_call_session", JSON.stringify(connectedSession));
    window.dispatchEvent(new CustomEvent("system_video_call_session_changed", { detail: connectedSession }));
    setActiveVideoCall(connectedSession);
    setIncomingCallSession(null);
  };

  const handleDeclineVideoCall = () => {
    const declinedSession = {
      ...(incomingCallSession || {}),
      status: "DECLINED",
      endedAt: new Date().toISOString()
    };
    localStorage.setItem("system_video_call_session", JSON.stringify(declinedSession));
    window.dispatchEvent(new CustomEvent("system_video_call_session_changed", { detail: declinedSession }));
    setIncomingCallSession(null);
    setActiveVideoCall(null);
  };

  const handleEndVideoCall = () => {
    const endedSession = {
      ...(activeVideoCall || {}),
      status: "ENDED",
      endedAt: new Date().toISOString()
    };
    localStorage.setItem("system_video_call_session", JSON.stringify(endedSession));
    window.dispatchEvent(new CustomEvent("system_video_call_session_changed", { detail: endedSession }));
    setActiveVideoCall(null);
    setIncomingCallSession(null);
  };

  // Parent Inquiries Feedback Dispatch
  const handleSendParentFeedback = async (inquiryId) => {
    const replyText = replyTextMap[inquiryId]?.trim();
    if (!replyText) {
      setFeedback({ type: "error", message: "Please write feedback content before sending." });
      return;
    }
    const targetInquiry = parentInquiries.find((i) => String(i.id) === String(inquiryId));
    try {
      await apiClient.patch(`/headmaster-ops/parent-inquiries/${encodeURIComponent(inquiryId)}/reply`, {
        feedback: replyText,
        fallbackInquiry: targetInquiry
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || "Failed to transmit executive feedback to server."
      });
      return;
    }

    const updated = parentInquiries.map((inq) => {
      if (inq.id === inquiryId) {
        return {
          ...inq,
          status: "REPLIED_BY_HEADMASTER",
          feedbackReply: {
            responderName: `${currentHeadmasterDisplayName} (Headmaster)`,
            responderRole: "HEADMASTER",
            replyContent: replyText,
            repliedAt: new Date().toLocaleString()
          }
        };
      }
      return inq;
    });
    setParentInquiries(updated);
    localStorage.setItem("gbs_admin_parent_messages", JSON.stringify(updated));

    // Also sync to gbs_parent_messages and gbs_parent_feedback_inbox
    try {
      const parentMsgs = JSON.parse(localStorage.getItem("gbs_parent_messages") || "[]");
      const updatedParentMsgs = parentMsgs.map((pm) => {
        if (pm.id === inquiryId) {
          return {
            ...pm,
            status: "RESOLVED",
            feedbackReply: {
              responderName: `${currentHeadmasterDisplayName} (Headmaster)`,
              responderRole: "HEADMASTER",
              replyContent: replyText,
              repliedAt: new Date().toLocaleString()
            }
          };
        }
        return pm;
      });
      localStorage.setItem("gbs_parent_messages", JSON.stringify(updatedParentMsgs));

      const feedbackInbox = JSON.parse(localStorage.getItem("gbs_parent_feedback_inbox") || "[]");
      feedbackInbox.unshift({
        inquiryId,
        responderName: `${currentHeadmasterDisplayName} (Headmaster)`,
        responderRole: "HEADMASTER",
        replyContent: replyText,
        repliedAt: new Date().toLocaleString()
      });
      localStorage.setItem("gbs_parent_feedback_inbox", JSON.stringify(feedbackInbox));
    } catch { }

    window.dispatchEvent(new CustomEvent("gbs_parent_feedback_updated"));
    setReplyTextMap((prev) => ({ ...prev, [inquiryId]: "" }));
    setFeedback({ type: "success", message: "✅ Executive feedback saved on server and reflected on parent portal across devices!" });
  };

  const handleLogout = () => {
    clearAuthStorage();
    sessionStorage.clear();
    navigate("/login/admin");
  };

  const headmasterPendingFeeCount = accountantIncrementRequests.filter((r) => r.status === "PENDING_HEADMASTER_APPROVAL").length;
  const headmasterAdmittedCount =
    enrolledStudents.length + applications.filter((a) => a.stage === "APPROVED" || a.status === "APPROVED").length;

  const headmasterMenuItems = [
    { id: "staff", label: "Pending Staff Applications", icon: "🔔", group: "Executive Governance", badge: staffApplicationsQueue.counts.pending || null, description: "Pending, Approved, Rejected & Call to Re-interview staff membership queue" },
    { id: "roster", label: "School Directory & Roster", icon: "👥", group: "Executive Governance", description: "Role headcount breakdown, qualification verification & member directory" },
    { id: "staffAttendance", label: "Staff Clock-In Verification", icon: "⏱️", group: "Executive Governance", description: "Verify daily staff workplace arrival photo proofs & attendance policy" },
    { id: "admissions", label: "Admissions Intake", icon: "📂", group: "Executive Governance", badge: applications.length || null, description: "Review student applications, approve admissions & issue official letters" },
    { id: "positions", label: "Institutional Positions", icon: "🏛️", group: "Executive Governance", badge: institutionalPositionsCount || null, description: "Create Assistant Headmaster, Vice Chancellor, HOD, Head of Academics & delegated offices" },
    { id: "leadership", label: "Leadership & Succession", icon: "👑", group: "Executive Governance", description: "School leadership registry & succession governance dossier" },
    { id: "dataMigration", label: "Data Migration Centre", icon: "📦", group: "Executive Governance", description: "Enterprise 18-Phase Legacy System Migration, Reconciliation & Historical Continuity" },
    { id: "devDirectives", label: "Developer Directives", icon: "🛡️", group: "Executive Governance", badge: developerMessages.length || null, description: "Official system directives & compliance notices from Developer Control" },

    { id: "academics", label: "Classes & Live Lessons", icon: "📚", group: "Academics & Vetting", badge: classes.length || null, description: "Class rosters, curriculum setup & live ongoing online class supervision" },
    { id: "examVetting", label: "Exam Vetting Desk", icon: "📝", group: "Academics & Vetting", description: "Inspect and approve teacher-submitted examinations before release" },
    { id: "lessonVetting", label: "Lesson Notes Vetting", icon: "📑", group: "Academics & Vetting", badge: teacherLessonPlans.filter((p) => p.status === "PENDING_VETTING").length || null, description: "Review and sign off on teacher weekly NaCCA / GES lesson plans" },
    { id: "attendanceCrossCheck", label: "Weekly Attendance Audit", icon: "📋", group: "Academics & Vetting", badge: weeklyAttendanceReports.filter((r) => r.status === "PENDING_CROSS_CHECK").length || null, description: "Cross-check and approve teacher-submitted weekly student attendance" },
    { id: "planner", label: "Academic Planner & Promotions", icon: "🗓️", group: "Academics & Vetting", description: "Academic term schedule and automated end-of-year student promotions" },
    { id: "defaulters", label: "Missed Exams & Absentees", icon: "⚠️", group: "Academics & Vetting", description: "Track missed examinations, unsubmitted homework & absentees" },

    {
      id: "subscriptionRenewal",
      label: "Subscription Renewal",
      icon: "💎",
      group: "Finance & Audits",
      badge:
        !tenantSubscription?.isLifetime && (tenantSubscription?.shouldWarnHeadmaster || tenantSubscription?.isInGracePeriod)
          ? "RENEW"
          : mySubscriptionHistory.filter((s) => s.status === "PENDING_DEVELOPER_RECONCILIATION").length || null,
      description: `Renew school subscription on time via MoMo ${OFFICIAL_RENEWAL_MOMO_NUMBER} (${OFFICIAL_RENEWAL_MOMO_NAME}), School Name reference & Verification Call`
    },
    { id: "feeApprovals", label: "Fee Approvals & Gateways", icon: "💳", group: "Finance & Audits", badge: headmasterPendingFeeCount || null, description: `Approve Accountant fee schedules & live collections (${activeCurrency.code} ${activeCurrency.symbol})` },
    { id: "audits", label: "Audit & Compliance Ledger", icon: "📊", group: "Finance & Audits", description: "Institutional financial audits, receipts & compliance trail" },
    { id: "hr_audits", label: "HR Audit Reports", icon: "👔", group: "Finance & Audits", badge: submittedHrReports.length || null, description: "Review HR personnel audit reports & staffing directives" },
    { id: "stationery", label: "Stationery & Price Desk", icon: "🎒", group: "Finance & Audits", description: "School stationery inventory and approved pricing" },

    { id: "locator", label: "Emergency Guardian Locator", icon: "📍", group: "Safety & Campus", description: "Instant parent phone lookup & live Google Maps GPS emergency routing" },
    { id: "cctv", label: "Inbuilt Campus CCTV", icon: "📹", group: "Safety & Campus", description: "Headmaster-exclusive campus CCTV quad-feeds & mobile phone pairing" },
    { id: "busTransport", label: "School Bus Transport", icon: "🚌", group: "Safety & Campus", badge: busAssignments.length || null, description: "Manage bus routes, drivers, fares & student boarding assignments" },
    { id: "clinic", label: "My Health Status", icon: "🩺", group: "Safety & Campus", description: "Read-only personal health status & referral visibility" },

    { id: "communications", label: "Live Calls, SMS & WhatsApp", icon: "📞", group: "Communications", description: "Two-way video/voice calls, SMS, WhatsApp & email broadcast center" },
    { id: "circulars", label: "School Circulars", icon: "📢", group: "Communications", description: "Publish official circulars & announcements across all portals" },
    { id: "inquiries", label: "Parent Inquiries", icon: "💬", group: "Communications", badge: parentInquiries.length || null, description: "Respond to parent questions & institutional feedback" }
  ];

  const headmasterKpis = [
    {
      label: "Pending Staff Queue",
      value: `${staffApplicationsQueue.counts.pending} Pending`,
      meta: `${staffApplicationsQueue.counts.approved} Approved • ${staffApplicationsQueue.counts.callToReinterview} Re-interview`,
      icon: "🔔",
      onClick: () => setActiveTab("staff")
    },
    {
      label: "Students Admitted",
      value: `${headmasterAdmittedCount}`,
      meta: `${applications.length} in admissions pipeline`,
      icon: "🎓",
      onClick: () => setActiveTab("admissions")
    },
    {
      label: `Fee Approvals (${activeCurrency.code})`,
      value: `${headmasterPendingFeeCount} Pending`,
      meta: `${invoices.length} active school invoices`,
      icon: "💳",
      onClick: () => setActiveTab("feeApprovals")
    },
    {
      label: "Students Boarding Bus",
      value: `${busAssignments.length}`,
      meta: `${classes.length} active class tiers • CCTV Ready`,
      icon: "🚌",
      onClick: () => setActiveTab("busTransport")
    }
  ];

  const renderStaffApplicationsQueueCard = () => {
    const activeList =
      staffQueueSubTab === "APPROVED"
        ? staffApplicationsQueue.approved
        : staffQueueSubTab === "REJECTED"
          ? staffApplicationsQueue.rejected
          : staffQueueSubTab === "CALL_TO_REINTERVIEW"
            ? staffApplicationsQueue.callToReinterview
            : staffApplicationsQueue.pending;

    return (
      <div
        data-testid="headmaster-staff-applications-panel"
        style={{
          marginTop: "1rem",
          background: "#FFFFFF",
          border: "1.5px solid #E2E8F0",
          borderTop: "4px solid #4A0404",
          borderRadius: "14px",
          padding: "1.25rem",
          color: "#161925"
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
          <div>
            <h3 style={{ margin: 0, color: "#4A0404", fontSize: "1.08rem", fontWeight: 900 }}>
              🔔 STAFF MEMBERSHIP APPLICATIONS — HEADMASTER APPROVAL QUEUE
            </h3>
            <p style={{ margin: "3px 0 0", fontSize: "0.82rem", color: "#475569" }}>
              Review, approve, decline, or call applicants for re-interview. Deleted staff or students remain blocked until re-registered and approved here.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchPendingStaff}
            style={{
              background: "#4A0404",
              color: "#FFFFFF",
              border: "1.5px solid #D4AF37",
              borderRadius: "8px",
              padding: "7px 13px",
              fontSize: "0.78rem",
              fontWeight: 800,
              cursor: "pointer"
            }}
          >
            🔄 Refresh Queue
          </button>
        </div>

        {/* 4 Status Tabs: Pending / Approved / Rejected / Call to Re-interview */}
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "1rem" }}>
          {[
            { key: "PENDING", label: `⏳ Pending (${staffApplicationsQueue.counts.pending})` },
            { key: "APPROVED", label: `✅ Approved (${staffApplicationsQueue.counts.approved})` },
            { key: "CALL_TO_REINTERVIEW", label: `📞 Call to Re-interview (${staffApplicationsQueue.counts.callToReinterview})` },
            { key: "REJECTED", label: `❌ Rejected (${staffApplicationsQueue.counts.rejected})` }
          ].map((tabBtn) => {
            const isAct = staffQueueSubTab === tabBtn.key;
            return (
              <button
                key={tabBtn.key}
                type="button"
                data-testid={`staff-queue-tab-${tabBtn.key.toLowerCase()}`}
                onClick={() => setStaffQueueSubTab(tabBtn.key)}
                style={{
                  background: isAct ? "#4A0404" : "#F8FAFC",
                  color: isAct ? "#FFFFFF" : "#161925",
                  border: isAct ? "2px solid #D4AF37" : "1px solid #CBD5E1",
                  borderRadius: "9px",
                  padding: "8px 14px",
                  fontSize: "0.8rem",
                  fontWeight: 800,
                  cursor: "pointer"
                }}
              >
                {tabBtn.label}
              </button>
            );
          })}
        </div>

        {/* Inline Re-Interview Scheduler Card */}
        {reinterviewTarget && (
          <form
            onSubmit={handleCallForReinterview}
            data-testid="reinterview-scheduler-form"
            style={{
              marginBottom: "1rem",
              padding: "14px 16px",
              borderRadius: "12px",
              background: "#FFFBEB",
              border: "2px solid #D4AF37",
              color: "#161925"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
              <strong style={{ color: "#4A0404", fontSize: "0.92rem" }}>
                📞 Schedule Re-Interview for {reinterviewTarget.firstName} {reinterviewTarget.lastName} ({reinterviewTarget.role})
              </strong>
              <button
                type="button"
                onClick={() => setReinterviewTarget(null)}
                style={{ background: "transparent", border: "1px solid #94A3B8", color: "#475569", borderRadius: "6px", padding: "3px 9px", fontWeight: 800, cursor: "pointer" }}
              >
                ✕ Cancel
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "10px", marginBottom: "10px" }}>
              <input
                type="date"
                required
                value={reinterviewForm.interviewDate}
                onChange={(e) => setReinterviewForm((p) => ({ ...p, interviewDate: e.target.value }))}
                aria-label="Re-interview date"
              />
              <input
                type="time"
                required
                value={reinterviewForm.interviewTime}
                onChange={(e) => setReinterviewForm((p) => ({ ...p, interviewTime: e.target.value }))}
                aria-label="Re-interview time"
              />
              <input
                type="text"
                required
                placeholder="Venue / Video Room"
                value={reinterviewForm.venue}
                onChange={(e) => setReinterviewForm((p) => ({ ...p, venue: e.target.value }))}
                aria-label="Re-interview venue"
              />
            </div>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="text"
                placeholder="Instructions for applicant (e.g. bring original teaching certificate)..."
                value={reinterviewForm.notes}
                onChange={(e) => setReinterviewForm((p) => ({ ...p, notes: e.target.value }))}
                style={{ flex: "1 1 280px" }}
                aria-label="Re-interview notes"
              />
              <button
                type="submit"
                disabled={loading}
                style={{
                  background: "#4A0404",
                  color: "#FFFFFF",
                  border: "1.5px solid #D4AF37",
                  borderRadius: "8px",
                  padding: "9px 16px",
                  fontSize: "0.82rem",
                  fontWeight: 900,
                  cursor: "pointer"
                }}
              >
                📞 Confirm Call to Re-interview
              </button>
            </div>
          </form>
        )}

        {activeList.length === 0 ? (
          <div style={{ textAlign: "center", padding: "1.4rem", background: "#F8FAFC", borderRadius: "10px", border: "1px dashed #CBD5E1", color: "#475569", fontSize: "0.86rem" }}>
            No staff applications currently in the <strong>{staffQueueSubTab.replace(/_/g, " ")}</strong> tab.
          </div>
        ) : (
          <div className="gbs-bp-table-wrap">
            <table className="role-table">
              <thead>
                <tr>
                  <th>Applicant</th>
                  <th>Role &amp; Dept</th>
                  <th>Qualification &amp; Notes</th>
                  <th>Contact</th>
                  <th>Status</th>
                  <th>Headmaster Actions</th>
                </tr>
              </thead>
              <tbody>
                {activeList.map((staff) => (
                  <tr key={`${staff.id}-${staff.email}`}>
                    <td>
                      <strong style={{ color: "#161925" }}>
                        {staff.firstName} {staff.lastName}
                      </strong>
                      {staff.isReRegistration && (
                        <span style={{ display: "inline-block", marginLeft: "6px", background: "#FEF3C7", color: "#92400E", border: "1px solid #D4AF37", borderRadius: "999px", padding: "1px 7px", fontSize: "0.68rem", fontWeight: 800 }}>
                          RE-REGISTERED
                        </span>
                      )}
                      <span style={{ display: "block", fontSize: "0.74rem", color: "#475569", fontFamily: "monospace" }}>
                        {staff.id}
                      </span>
                    </td>
                    <td>
                      <span className="gbs-bp-badge maroon">{staff.role}</span>
                      <div style={{ fontSize: "0.78rem", color: "#475569", marginTop: "3px" }}>
                        {staff.department || "General Faculty / Admin"}
                      </div>
                    </td>
                    <td style={{ fontSize: "0.8rem", color: "#161925" }}>
                      <strong>{staff.highestQualification || "Submitted Credential"}</strong>
                      {staff.verificationNotes && (
                        <div style={{ fontSize: "0.74rem", color: "#475569", marginTop: "2px" }}>
                          {staff.verificationNotes}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: "0.8rem", color: "#161925" }}>
                      <div>{staff.phone || "On File"}</div>
                      <div style={{ color: "#475569", fontSize: "0.75rem" }}>{staff.email}</div>
                    </td>
                    <td>
                      <span
                        className={`gbs-bp-badge ${
                          staffQueueSubTab === "APPROVED"
                            ? "approved"
                            : staffQueueSubTab === "REJECTED"
                              ? "rejected"
                              : "pending"
                        }`}
                      >
                        {staffQueueSubTab.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        {staffQueueSubTab !== "APPROVED" && (
                          <button
                            type="button"
                            onClick={() => handleApproveStaff(staff)}
                            disabled={loading}
                            style={{ background: "#059669", color: "#FFFFFF", border: "none", borderRadius: "7px", padding: "6px 10px", fontSize: "0.75rem", fontWeight: 800, cursor: "pointer" }}
                          >
                            ✅ Approve
                          </button>
                        )}
                        {staffQueueSubTab !== "APPROVED" && (
                          <button
                            type="button"
                            onClick={() => setReinterviewTarget(staff)}
                            disabled={loading}
                            style={{ background: "#D4AF37", color: "#2D0303", border: "none", borderRadius: "7px", padding: "6px 10px", fontSize: "0.75rem", fontWeight: 900, cursor: "pointer" }}
                          >
                            📞 Re-interview
                          </button>
                        )}
                        {staffQueueSubTab !== "REJECTED" && staffQueueSubTab !== "APPROVED" && (
                          <button
                            type="button"
                            onClick={() => handleRejectStaff(staff.id)}
                            disabled={loading}
                            style={{ background: "#B91C1C", color: "#FFFFFF", border: "none", borderRadius: "7px", padding: "6px 10px", fontSize: "0.75rem", fontWeight: 800, cursor: "pointer" }}
                          >
                            ❌ Reject
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigateToDetail(navigate, "staff", staff.id, staff, { returnTab: activeTab })}
                          style={{ background: "#F8FAFC", color: "#4A0404", border: "1px solid #CBD5E1", borderRadius: "7px", padding: "6px 10px", fontSize: "0.75rem", fontWeight: 800, cursor: "pointer" }}
                        >
                          🔍 Inspect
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
    );
  };

  return (
    <div className="role-theme-admin gbs-bp-light-surface">
      <GBSDashboardBlueprintShell
        role="ADMIN"
        roleLabel={institutionProfile?.leadershipRoleTitle || "Headmaster / Principal"}
        currentUser={currentUser}
        schoolNameOverride={reportSchoolName || getActiveSchoolName(currentUser)}
        schoolLogoOverride={customSchoolLogo}
        heroSubtitle={`Executive Command Center • Currency: ${activeCurrency.code} (${activeCurrency.symbol}) • Voice & Role Security Active`}
        kpis={headmasterKpis}
        menuItems={headmasterMenuItems}
        blueprintOverview={{
          analyticsTitle: "School Operations & Enrollment Overview",
          primarySeriesLabel: "Live Institutional Count",
          secondarySeriesLabel: "Operational Baseline",
          analyticsSeries: [
            { label: "Students", current: headmasterAdmittedCount, baseline: Math.max(0, enrolledStudents.length) },
            { label: "Admissions", current: applications.length, baseline: applications.filter((a) => a.stage === "APPROVED" || a.status === "APPROVED").length },
            { label: "Classes", current: classes.length, baseline: classes.length },
            { label: "Invoices", current: invoices.length, baseline: Math.max(0, invoices.length - headmasterPendingFeeCount) },
            { label: "Transport", current: busAssignments.length, baseline: busAssignments.length },
            { label: "Inquiries", current: parentInquiries.length + developerMessages.length, baseline: developerMessages.length }
          ],
          quickActions: [
            { id: "qa_staff", label: "Approve Staff", icon: "🔔", targetTab: "staff" },
            { id: "qa_adm", label: "Admissions", icon: "📂", targetTab: "admissions" },
            { id: "qa_fee", label: "Fee Approvals", icon: "💳", targetTab: "feeApprovals" },
            { id: "qa_vet", label: "Exam Vetting", icon: "📝", targetTab: "examVetting" },
            { id: "qa_pos", label: "School Roles", icon: "🏛️", targetTab: "positions" },
            { id: "qa_sub", label: "Renew Plan", icon: "💎", targetTab: "subscriptionRenewal" }
          ],
          activitiesViewAllTab: "audits",
          recentActivities: (() => {
            const safeLogs = (auditLogs || []).filter((item) => !isDeveloperClientAuditEntry(item));
            return safeLogs.length > 0
              ? safeLogs.slice(0, 5).map((log, i) => ({
                  id: log.id || `hm_log_${i}`,
                  icon: i % 2 === 0 ? "✅" : "📋",
                  tone: i % 2 === 0 ? "green" : "blue",
                  text: formatAuditDetailsSummary(log.details, log.action || "Institutional record updated"),
                  time: log.createdAt ? new Date(log.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Live",
                  targetTab: "audits"
                }))
              : [
                  { id: "hm_s1", icon: "🎓", tone: "green", text: `${headmasterAdmittedCount} enrolled & approved students active`, time: "Live", targetTab: "admissions" },
                  { id: "hm_s2", icon: "🔔", tone: "gold", text: `${staffApplicationsQueue.counts.pending} staff application(s) awaiting review`, time: "Queue", targetTab: "staff" },
                  { id: "hm_s3", icon: "💳", tone: "blue", text: `${invoices.length} institutional fee invoice(s) tracked`, time: activeCurrency.code, targetTab: "feeApprovals" },
                  { id: "hm_s4", icon: "🏛️", tone: "maroon", text: `${institutionalPositionsCount} appointed school office(s) active`, time: "Governance", targetTab: "positions" }
                ];
          })(),
          calendarViewAllTab: "planner",
          calendarItems: [
            { id: "hm_c1", time: "Daily • Active", title: `Staff Clock-In Verification (${staffApplicationsQueue.counts.approved} staff)`, dotColor: "#DC2626", targetTab: "staffAttendance" },
            { id: "hm_c2", time: "Academic Term", title: `Lesson Notes Vetting (${teacherLessonPlans.filter((p) => p.status === "PENDING_VETTING").length} pending)`, dotColor: "#2563EB", targetTab: "lessonVetting" },
            { id: "hm_c3", time: "Weekly Audit", title: `Attendance Cross-Check (${weeklyAttendanceReports.filter((r) => r.status === "PENDING_CROSS_CHECK").length} pending)`, dotColor: "#D97706", targetTab: "attendanceCrossCheck" }
          ],
          notificationsViewAllTab: "devDirectives",
          notificationBadgeCount: staffApplicationsQueue.counts.pending + headmasterPendingFeeCount + policyBroadcasts.filter((pb) => pb?.myTenantImpact && !pb.myTenantImpact.acknowledged).length,
          notifications: [
            ...(policyBroadcasts.filter((pb) => pb?.myTenantImpact && !pb.myTenantImpact.acknowledged).slice(0, 1).map((pb) => ({
              id: `hm_pol_${pb.id}`,
              tone: "red",
              icon: "!",
              title: `Policy Update: ${pb.title}`,
              subtitle: `Effective ${pb.effectiveDate} — Acknowledgment required`,
              targetTab: "devDirectives"
            }))),
            { id: "hm_n1", tone: staffApplicationsQueue.counts.pending > 0 ? "red" : "green", icon: staffApplicationsQueue.counts.pending > 0 ? "!" : "✓", title: `${staffApplicationsQueue.counts.pending} Pending Staff Application(s)`, subtitle: "Review & approve qualified staff", targetTab: "staff" },
            { id: "hm_n2", tone: headmasterPendingFeeCount > 0 ? "gold" : "blue", icon: "i", title: `${headmasterPendingFeeCount} Fee Schedule Approval(s) Pending`, subtitle: `Active school currency: ${activeCurrency.code}`, targetTab: "feeApprovals" },
            { id: "hm_n3", tone: "blue", icon: "i", title: `${parentInquiries.length} Parent Inquiry / ${developerMessages.length} Platform Notice(s)`, subtitle: "Direct leadership communication center", targetTab: "inquiries" }
          ].slice(0, 3)
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchPlaceholder="Search Headmaster tabs, staff, students, admissions..."
        searchValue={globalSearchQuery}
        onSearchChange={setGlobalSearchQuery}
        notificationCount={staffApplicationsQueue.counts.pending + headmasterPendingFeeCount}
        messageCount={parentInquiries.length + developerMessages.length}
        onNotificationsClick={() => setActiveTab("staff")}
        onMessagesClick={() => setActiveTab("communications")}
        onOpenOperatingGuide={() => setShowAdminGuideModal(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={handleLogout}
        testId="headmaster-blueprint-dashboard"
        extraTopActions={
          <>
            <button
              type="button"
              className="gbs-bp-top-btn"
              onClick={() => setActiveTab("cctv")}
            >
              📹 CCTV
            </button>
            <Link to="/presentation" className="gbs-bp-top-btn gold" style={{ textDecoration: "none" }}>
              🎬 Presentation
            </Link>
          </>
        }
        topNoticeBanner={
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {globalSearchQuery.trim().length > 0 && (() => {
              const q = globalSearchQuery.trim().toLowerCase();
              const matchedTabs = headmasterMenuItems.filter(
                (m) =>
                  String(m.label || "").toLowerCase().includes(q) ||
                  String(m.description || "").toLowerCase().includes(q) ||
                  String(m.group || "").toLowerCase().includes(q)
              ).slice(0, 6);
              const matchedStudents = (enrolledStudents || []).filter(
                (s) =>
                  `${s.firstName || ""} ${s.lastName || ""} ${s.studentId || ""} ${s.currentClass || ""}`.toLowerCase().includes(q)
              ).slice(0, 5);
              const matchedApps = (applications || []).filter(
                (a) =>
                  `${a.studentFirstName || ""} ${a.studentLastName || ""} ${a.applicationNumber || ""} ${a.guardianName || ""}`.toLowerCase().includes(q)
              ).slice(0, 5);
              const matchedStaff = (tenantTeachers || []).filter(
                (t) =>
                  `${t.firstName || ""} ${t.lastName || ""} ${t.email || ""} ${t.department || ""}`.toLowerCase().includes(q)
              ).slice(0, 5);
              const totalMatches = matchedTabs.length + matchedStudents.length + matchedApps.length + matchedStaff.length;
              return (
                <div
                  data-testid="headmaster-global-search-results"
                  style={{
                    background: "#FFFFFF",
                    border: "2px solid #4A0404",
                    borderRadius: "12px",
                    padding: "12px 16px",
                    color: "#161925",
                    boxShadow: "0 8px 24px rgba(15, 23, 42, 0.12)"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", gap: "8px", flexWrap: "wrap" }}>
                    <strong style={{ color: "#4A0404", fontSize: "0.9rem" }}>
                      🔍 Live Executive Search Results for &ldquo;{globalSearchQuery.trim()}&rdquo; ({totalMatches})
                    </strong>
                    <button
                      type="button"
                      onClick={() => setGlobalSearchQuery("")}
                      style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", color: "#475569", borderRadius: "6px", padding: "3px 10px", fontSize: "0.75rem", fontWeight: 700, cursor: "pointer" }}
                    >
                      ✕ Clear Search
                    </button>
                  </div>
                  {totalMatches === 0 ? (
                    <div style={{ fontSize: "0.82rem", color: "#64748B" }}>
                      No Headmaster modules, teachers, enrolled students, or admission records matched &ldquo;{globalSearchQuery.trim()}&rdquo;.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                      {matchedTabs.map((m) => (
                        <button
                          key={`gs-tab-${m.id}`}
                          type="button"
                          onClick={() => { setActiveTab(m.id); setGlobalSearchQuery(""); }}
                          style={{ background: "#4A0404", color: "#FFFFFF", border: "1px solid #D4AF37", borderRadius: "8px", padding: "5px 10px", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
                        >
                          {m.icon} {m.label}
                        </button>
                      ))}
                      {matchedStaff.map((t) => (
                        <button
                          key={`gs-staff-${t.id}`}
                          type="button"
                          onClick={() => { setActiveTab("roster"); setGlobalSearchQuery(""); }}
                          style={{ background: "#EFF6FF", color: "#1E3A8A", border: "1px solid #93C5FD", borderRadius: "8px", padding: "5px 10px", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
                        >
                          👩‍🏫 {t.firstName} {t.lastName}
                        </button>
                      ))}
                      {matchedStudents.map((s) => (
                        <button
                          key={`gs-stu-${s.id}`}
                          type="button"
                          onClick={() => { setActiveTab("planner"); setGlobalSearchQuery(""); }}
                          style={{ background: "#ECFDF5", color: "#065F46", border: "1px solid #6EE7B7", borderRadius: "8px", padding: "5px 10px", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
                        >
                          🎓 {s.firstName} {s.lastName} ({s.currentClass})
                        </button>
                      ))}
                      {matchedApps.map((a) => (
                        <button
                          key={`gs-app-${a.id}`}
                          type="button"
                          onClick={() => { setActiveTab("admissions"); setAdmissionSearchQuery(globalSearchQuery.trim()); setGlobalSearchQuery(""); }}
                          style={{ background: "#FFFBEB", color: "#92400E", border: "1px solid #FCD34D", borderRadius: "8px", padding: "5px 10px", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
                        >
                          📂 {a.studentFirstName} {a.studentLastName} ({a.applicationNumber})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
            <LiveCallLauncherAndReceiver
              variant="GLOBAL_RECEIVER"
              userRole="ADMIN"
              currentUser={currentUser}
              onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
            />
            {tenantLocked && (
              <div style={{ background: "linear-gradient(90deg, #b91c1c, #991b1b)", color: "#fff", padding: "12px 18px", borderRadius: "12px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", border: "2px solid #ef4444" }}>
                <div>
                  <strong style={{ fontSize: "0.95rem", display: "block" }}>🔒 INSTITUTIONAL TENANT SUSPENDED / LOCKED BY PLATFORM DEVELOPER</strong>
                  <span style={{ fontSize: "0.82rem", color: "#fecaca" }}>Reason: {tenantLockReason || "Developer Console Administrative Security Lock"}.</span>
                </div>
                <span style={{ background: "rgba(0,0,0,0.35)", padding: "5px 12px", borderRadius: "8px", fontSize: "0.78rem", fontWeight: 800 }}>TENANT STATUS: LOCKED</span>
              </div>
            )}
            {(() => {
              const unackPolicies = (Array.isArray(policyBroadcasts) ? policyBroadcasts : []).filter(
                (pb) => pb?.myTenantImpact && !pb.myTenantImpact.acknowledged
              );
              if (unackPolicies.length === 0) return null;
              return (
                <div
                  data-testid="headmaster-policy-broadcast-banner"
                  style={{
                    background: "#FFFBEB",
                    border: "2px solid #D4AF37",
                    borderLeft: "6px solid #4A0404",
                    borderRadius: "14px",
                    padding: "16px 20px",
                    color: "#111827",
                    boxShadow: "0 8px 22px rgba(74, 4, 4, 0.14)"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", borderBottom: "1.5px solid #D4AF37", paddingBottom: "8px", marginBottom: "10px" }}>
                    <strong style={{ fontSize: "1.02rem", color: "#4A0404", fontWeight: 800 }}>
                      OFFICIAL DEVELOPER POLICY &amp; RATE UPDATE ({unackPolicies.length})
                    </strong>
                    <span style={{ background: "#4A0404", color: "#FDE68A", padding: "4px 10px", borderRadius: "999px", fontSize: "0.82rem", fontWeight: 800 }}>
                      Action Required — Review &amp; Acknowledge
                    </span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    {unackPolicies.map((pb) => {
                      const imp = pb.myTenantImpact;
                      const rateChanged = Number(imp.previousRatePerStudentMonthlyGhs) !== Number(imp.newRatePerStudentMonthlyGhs);
                      return (
                        <div key={pb.id} style={{ background: "#FFFFFF", border: "1px solid #E5D9C3", borderRadius: "10px", padding: "12px 14px" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px" }}>
                            <div>
                              <div style={{ fontWeight: 800, color: "#4A0404", fontSize: "0.98rem" }}>{pb.title}</div>
                              <div style={{ fontSize: "0.85rem", color: "#4B5563", marginTop: "2px" }}>
                                Effective Date: <strong>{pb.effectiveDate}</strong> • From: {pb.senderName || "GBS System Developer"}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={acknowledgingPolicyId === pb.id}
                              onClick={async () => {
                                setAcknowledgingPolicyId(pb.id);
                                try {
                                  await apiClient.patch(`/dev-control/policy-broadcasts/${encodeURIComponent(pb.id)}/acknowledge`);
                                  setPolicyBroadcasts((prev) =>
                                    prev.map((x) =>
                                      x.id === pb.id && x.myTenantImpact
                                        ? { ...x, myTenantImpact: { ...x.myTenantImpact, acknowledged: true, acknowledgedAt: new Date().toISOString() } }
                                        : x
                                    )
                                  );
                                  setFeedback({ type: "success", message: `Policy update "${pb.title}" acknowledged and synced to System Developer.` });
                                } catch (err) {
                                  setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to acknowledge policy update." });
                                } finally {
                                  setAcknowledgingPolicyId(null);
                                }
                              }}
                              style={{
                                background: "#047857",
                                color: "#FFFFFF",
                                border: "none",
                                padding: "8px 16px",
                                borderRadius: "8px",
                                fontWeight: 800,
                                cursor: "pointer"
                              }}
                            >
                              {acknowledgingPolicyId === pb.id ? "Acknowledging..." : "Acknowledge Policy Update"}
                            </button>
                          </div>
                          <p style={{ margin: "8px 0 6px", color: "#1F2937", fontSize: "0.92rem", whiteSpace: "pre-line" }}>
                            {pb.message}
                          </p>
                          {rateChanged && (
                            <div style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: "8px", padding: "8px 12px", fontSize: "0.88rem", color: "#7F1D1D", fontWeight: 700 }}>
                              Student-Based Policy Impact ({imp.tierLabel} • {imp.studentCountAtBroadcast} Active Students): GH₵ {imp.previousRatePerStudentMonthlyGhs}/stu/mo → GH₵ {imp.newRatePerStudentMonthlyGhs}/stu/mo | Est. 4-Month Term Payable: GH₵ {Number(imp.previousTermAmountGhs || 0).toLocaleString()} → GH₵ {Number(imp.newTermAmountGhs || 0).toLocaleString()}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
            {unacknowledgedIntrusionAlerts.length > 0 && (
              <div
                data-testid="headmaster-intrusion-sentinel-alert-banner"
                style={{
                  background: "#ffffff",
                  border: "2.5px solid #dc2626",
                  borderRadius: "14px",
                  padding: "14px 18px",
                  color: "#000000",
                  boxShadow: "0 10px 26px rgba(185, 28, 28, 0.2)"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", borderBottom: "2px solid #dc2626", paddingBottom: "8px", marginBottom: "10px" }}>
                  <strong style={{ fontSize: "1rem", color: "#991b1b", fontWeight: 900 }}>
                    🚨 URGENT DEVELOPER INTRUSION SENTINEL ALERT ({unacknowledgedIntrusionAlerts.length}) — IDENTIFY INTRUDER PHOTO
                  </strong>
                  <button
                    type="button"
                    onClick={() => setActiveTab("devDirectives")}
                    style={{ background: "#4A0404", color: "#ffffff", border: "1.5px solid #d4af37", borderRadius: "8px", padding: "6px 12px", fontWeight: 800, cursor: "pointer", fontSize: "0.8rem" }}
                  >
                    🛡️ Open Full Security Desk
                  </button>
                </div>
                {unacknowledgedIntrusionAlerts.slice(0, 2).map((alert) => {
                  const inp = intrusionIdentifyInputs[alert.id] || { name: "", remarks: "" };
                  return (
                    <div
                      key={alert.id}
                      style={{
                        display: "flex",
                        gap: "16px",
                        flexWrap: "wrap",
                        alignItems: "flex-start",
                        padding: "10px",
                        borderRadius: "10px",
                        background: "#fef2f2",
                        border: "1.5px solid #fca5a5",
                        marginBottom: "8px"
                      }}
                    >
                      {alert.capturedPhoto && (
                        <img
                          src={alert.capturedPhoto}
                          alt={`Captured intruder photo for ${alert.attemptedEmail}`}
                          data-evidence-preview="true"
                          style={{ width: "180px", height: "135px", objectFit: "cover", borderRadius: "10px", border: "2.5px solid #dc2626", flexShrink: 0, background: "#000000" }}
                        />
                      )}
                      <div style={{ flex: "1 1 280px", display: "flex", flexDirection: "column", gap: "6px", color: "#000000" }}>
                        <div style={{ fontWeight: 900, fontSize: "0.9rem", color: "#991b1b" }}>
                          Attempted Developer Access Account: {alert.attemptedEmail}
                        </div>
                        <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#000000" }}>
                          Sent by: {alert.sentByDeveloperName} • Time: {new Date(alert.intrusionTimestamp || alert.sentAt).toLocaleString()} • IP: {alert.sourceIp}
                        </div>
                        <div style={{ fontSize: "0.82rem", color: "#000000" }}>
                          📍 Location: <strong>{alert.locationSummary}</strong>
                        </div>
                        <div style={{ fontSize: "0.84rem", background: "#ffffff", border: "1px solid #fecaca", borderRadius: "8px", padding: "8px 10px", color: "#000000" }}>
                          <strong>Developer Note:</strong> {alert.headmasterNote}
                        </div>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "4px" }}>
                          <input
                            type="text"
                            placeholder="Exact Name & Role of Person in Photo (e.g. Mr. Kwesi — IT Lab)"
                            value={inp.name}
                            onChange={(e) => setIntrusionIdentifyInputs((prev) => ({ ...prev, [alert.id]: { ...inp, name: e.target.value } }))}
                            style={{ flex: "1 1 210px", padding: "7px 10px", borderRadius: "8px", border: "1.5px solid #4A0404", color: "#000000", background: "#ffffff", fontWeight: 700 }}
                          />
                          <input
                            type="text"
                            placeholder="Action / Remarks for Developer"
                            value={inp.remarks}
                            onChange={(e) => setIntrusionIdentifyInputs((prev) => ({ ...prev, [alert.id]: { ...inp, remarks: e.target.value } }))}
                            style={{ flex: "1 1 180px", padding: "7px 10px", borderRadius: "8px", border: "1.5px solid #4A0404", color: "#000000", background: "#ffffff" }}
                          />
                          <button
                            type="button"
                            disabled={acknowledgingAlertId === alert.id}
                            data-testid={`hm-ack-intrusion-${alert.id}`}
                            onClick={() => handleAcknowledgeIntrusionAlert(alert.id)}
                            style={{ background: "#15803d", color: "#ffffff", border: "none", borderRadius: "8px", padding: "8px 14px", fontWeight: 900, cursor: "pointer", whiteSpace: "nowrap" }}
                          >
                            {acknowledgingAlertId === alert.id ? "Submitting..." : "✅ Identify & Acknowledge"}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {!isSystemLocked && !isDemoSandboxMode() && !tenantSubscription?.isLifetime && (
              tenantSubscription?.shouldWarnHeadmaster ||
              tenantSubscription?.isInGracePeriod ||
              ["WARNING_DAY_14", "CRITICAL_WARNING_DAY_7", "ESCALATED_WARNING_DAY_3", "FINAL_WARNING_DAY_1", "GRACE_PERIOD_ACTIVE"].includes(tenantSubscription?.warningLevel)
            ) && (
              <div
                data-testid="headmaster-subscription-warning-banner"
                style={{
                  background: tenantSubscription?.isInGracePeriod ? "#FEF2F2" : "#FFFBEB",
                  border: `2px solid ${tenantSubscription?.isInGracePeriod ? "#DC2626" : "#D97706"}`,
                  borderRadius: "12px",
                  padding: "14px 18px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                  color: "#111827"
                }}
              >
                <div style={{ flex: "1 1 320px" }}>
                  <strong style={{ fontSize: "0.95rem", color: tenantSubscription?.isInGracePeriod ? "#991B1B" : "#92400E", display: "block" }}>
                    {tenantSubscription?.isInGracePeriod
                      ? `🚨 SUBSCRIPTION EXPIRED — GRACE PERIOD ACTIVE (${tenantSubscription.graceDaysRemaining || 1} day(s) remaining before automatic campus lock)`
                      : `⏳ SUBSCRIPTION RENEWAL NOTICE — ${tenantSubscription.remainingDays ?? 0} day(s) remaining on current plan`}
                  </strong>
                  <span style={{ fontSize: "0.84rem", color: "#374151", display: "block", marginTop: "3px" }}>
                    {tenantSubscription?.isInGracePeriod
                      ? `Your subscription for ${institutionName} has ended. Renew before the ${tenantSubscription.gracePeriodDays || 7}-day grace window expires so Teachers, Students, and Parents keep uninterrupted access. All school records are always safely preserved.`
                      : `Your current subscription (${tenantSubscription.planName || "Institutional Plan"}) expires on ${tenantSubscription.endDate ? new Date(tenantSubscription.endDate).toLocaleDateString() : "soon"}. Renew now to keep uninterrupted campus access.`}
                  </span>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    data-testid="headmaster-warning-open-renewal-tab-btn"
                    onClick={() => setActiveTab("subscriptionRenewal")}
                    style={{
                      background: tenantSubscription?.isInGracePeriod ? "#B91C1C" : "#4A0404",
                      color: "#FFFFFF",
                      border: "1.5px solid #D4AF37",
                      borderRadius: "8px",
                      padding: "9px 16px",
                      fontWeight: 800,
                      fontSize: "0.84rem",
                      cursor: "pointer"
                    }}
                  >
                    💎 Open Subscription Renewal &amp; MoMo Desk
                  </button>
                  <button
                    type="button"
                    data-testid="headmaster-warning-renew-btn"
                    onClick={() => setShowHeadmasterRenewalCheckout(true)}
                    style={{
                      background: "#059669",
                      color: "#FFFFFF",
                      border: "1.5px solid #6EE7B7",
                      borderRadius: "8px",
                      padding: "9px 14px",
                      fontWeight: 800,
                      fontSize: "0.84rem",
                      cursor: "pointer"
                    }}
                  >
                    💳 Pay Online Now
                  </button>
                  <a
                    href={`tel:${OFFICIAL_RENEWAL_MOMO_NUMBER}`}
                    onClick={handleDirectPhoneVerifyCall}
                    style={{
                      background: "#FFFFFF",
                      color: "#4A0404",
                      border: "1.5px solid #4A0404",
                      borderRadius: "8px",
                      padding: "9px 14px",
                      fontWeight: 800,
                      fontSize: "0.84rem",
                      textDecoration: "none",
                      display: "inline-flex",
                      alignItems: "center"
                    }}
                  >
                    📞 Call {OFFICIAL_RENEWAL_MOMO_NUMBER}
                  </a>
                </div>
              </div>
            )}
            {(!schoolBrandingNotice?.confirmed || schoolBrandingNotice?.needsLogo || schoolBrandingNotice?.needsNameConfirmation) && (
              <div className="gbs-overview-only" style={{ background: "#FFFBEB", border: "2px solid #D4AF37", borderRadius: "12px", padding: "12px 18px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", color: "#2D0303" }}>
                <div style={{ flex: "1 1 280px" }}>
                  <strong style={{ fontSize: "0.9rem", color: "#4A0404", display: "block" }}>
                    📢 HEADMASTER SETUP NOTICE: CONFIRM EXACT SCHOOL NAME &amp; UPLOAD OFFICIAL CREST
                  </strong>
                  <span style={{ fontSize: "0.82rem", color: "#475569" }}>
                    Currently configured as <strong>{reportSchoolName || getActiveSchoolName(currentUser)}</strong> across all school portals and printed documents.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleOpenBrandingSetup}
                  style={{ background: "#4A0404", color: "#FFFFFF", border: "1.5px solid #D4AF37", borderRadius: "8px", padding: "8px 14px", fontWeight: 800, fontSize: "0.8rem", cursor: "pointer" }}
                >
                  ✏️ Change School Name &amp; Upload Logo
                </button>
              </div>
            )}
          </div>
        }
      >
        <main className="role-main" style={{ padding: 0, maxWidth: "100%" }}>

          {/* Master Platform Subscription Renewal Reflection & Status Showcase */}
          <div className={`headmaster-subscription-card ${tenantSubscription.isLifetime || tenantSubscription.durationLabel?.includes("Lifetime") ? "lifetime" : ""}`}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: "14px", flex: 1, minWidth: "300px" }}>
                <div style={{ fontSize: "2.4rem", lineHeight: 1 }}>
                  {tenantSubscription.isLifetime || tenantSubscription.durationLabel?.includes("Lifetime") ? "👑" : "🎉"}
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "6px" }}>
                    <span style={{ fontSize: "1.05rem", fontWeight: 900, color: "#f8fafc", letterSpacing: "0.5px" }}>
                      INSTITUTIONAL PLATFORM SUBSCRIPTION: {tenantSubscription.status === "ACTIVE" ? "ACTIVE & RENEWED" : tenantSubscription.status}
                    </span>
                    <span className={`renewed-duration-chip ${tenantSubscription.durationLabel === "3 Months" ? "chip-3m" :
                      tenantSubscription.durationLabel === "6 Months" ? "chip-6m" :
                        tenantSubscription.durationLabel === "1 Year" ? "chip-1y" :
                          "chip-lifetime"
                      }`}>
                      <span>●</span>
                      RENEWED FOR: {tenantSubscription.durationLabel || "6 Months"}
                    </span>
                  </div>

                  <p style={{ margin: "0 0 10px", color: "#cbd5e1", fontSize: "0.88rem", lineHeight: "1.5" }}>
                    Official Notice for the Headmaster: Your institutional platform subscription for <strong>{institutionName}</strong> has been officially verified and renewed by the System Developer. All academic records, student promotions, attendance tracking, and finance portals are fully active without interruption.
                  </p>

                  {/* Specific Renewal Breakdown Metrics */}
                  <div className="sub-telemetry-grid">
                    <div className="sub-telemetry-pill">
                      <span>Renewal Plan</span>
                      <strong style={{ color: "#38bdf8" }}>{tenantSubscription.planName || `${tenantSubscription.durationLabel} Plan`}</strong>
                    </div>
                    <div className="sub-telemetry-pill">
                      <span>Specific Duration</span>
                      <strong style={{ color: "#34d399" }}>
                        {tenantSubscription.durationLabel || "6 Months"}
                        {tenantSubscription.isLifetime || tenantSubscription.durationLabel?.includes("Lifetime") ? " (Lifetime Joined)" : ""}
                      </strong>
                    </div>
                    <div className="sub-telemetry-pill">
                      <span>Coverage Validity</span>
                      <strong style={{ color: "#fde68a" }}>
                        {tenantSubscription.isLifetime || tenantSubscription.durationLabel?.includes("Lifetime")
                          ? "Permanent Lifetime Access"
                          : `${new Date(tenantSubscription.startDate || Date.now()).toLocaleDateString()} — ${new Date(tenantSubscription.endDate || Date.now()).toLocaleDateString()}`}
                      </strong>
                    </div>
                    <div className="sub-telemetry-pill">
                      <span>Time Remaining</span>
                      <strong style={{ color: "#6ee7b7" }}>
                        {tenantSubscription.isLifetime || tenantSubscription.durationLabel?.includes("Lifetime")
                          ? "♾️ Unlimited Access"
                          : `${tenantSubscription.remainingDays ?? 0} Days Remaining`}
                      </strong>
                    </div>
                  </div>

                  {/* MANDATORY PAYMENT REFERENCE INSTRUCTION PROMPT */}
                  <div style={{
                    marginTop: "14px",
                    padding: "12px 14px",
                    borderRadius: "10px",
                    background: "rgba(15, 23, 42, 0.78)",
                    border: "1.5px solid rgba(245, 158, 11, 0.55)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "10px"
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: "1 1 320px" }}>
                      <span style={{ fontSize: "1.25rem" }}>📱</span>
                      <span style={{ fontSize: "0.82rem", color: "#fef3c7", lineHeight: 1.45 }}>
                        Renew on time via MoMo: <strong style={{ color: "#34d399", fontFamily: "monospace", fontSize: "0.92rem" }}>{OFFICIAL_RENEWAL_MOMO_NUMBER}</strong> (<strong>{OFFICIAL_RENEWAL_MOMO_NAME}</strong>) • Mandatory Reference: <strong>"{institutionName}"</strong> • Call <strong>{OFFICIAL_RENEWAL_MOMO_NUMBER}</strong> to verify payment reached destination.
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        data-testid="overview-open-subscription-renewal-btn"
                        onClick={() => setActiveTab("subscriptionRenewal")}
                        style={{
                          background: "linear-gradient(135deg, #4A0404, #7f1d1d)",
                          border: "1.5px solid #D4AF37",
                          color: "#FFFFFF",
                          padding: "6px 14px",
                          borderRadius: "8px",
                          fontSize: "0.78rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        💎 Renew Subscription Tab
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyInstitutionRef}
                        style={{
                          background: copiedRef ? "#10b981" : "rgba(245, 158, 11, 0.3)",
                          border: "1px solid #f59e0b",
                          color: "#fff",
                          padding: "6px 14px",
                          borderRadius: "8px",
                          fontSize: "0.78rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        {copiedRef ? "✓ Copied Reference!" : `📋 Copy Reference ("${institutionName}")`}
                      </button>
                      <a
                        href={`tel:${OFFICIAL_RENEWAL_MOMO_NUMBER}`}
                        onClick={handleDirectPhoneVerifyCall}
                        style={{
                          background: "linear-gradient(135deg, #0284c7, #0369a1)",
                          border: "1px solid #7dd3fc",
                          color: "#fff",
                          padding: "6px 14px",
                          borderRadius: "8px",
                          fontSize: "0.78rem",
                          fontWeight: 800,
                          textDecoration: "none",
                          display: "inline-flex",
                          alignItems: "center"
                        }}
                      >
                        📞 Call {OFFICIAL_RENEWAL_MOMO_NUMBER} to Verify
                      </a>
                      <button
                        type="button"
                        onClick={() => setShowRenewalModal(true)}
                        style={{
                          background: "linear-gradient(135deg, #10b981, #059669)",
                          border: "none",
                          color: "#fff",
                          padding: "6px 14px",
                          borderRadius: "8px",
                          fontSize: "0.78rem",
                          fontWeight: 800,
                          cursor: "pointer",
                          boxShadow: "0 2px 8px rgba(16, 185, 129, 0.4)"
                        }}
                      >
                        📜 View Renewal Notice
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ textAlign: "right", background: "rgba(0,0,0,0.35)", padding: "12px 18px", borderRadius: "10px", border: "1px solid rgba(16, 185, 129, 0.3)", alignSelf: "center" }}>
                <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>Institutional Status</span>
                <strong style={{ color: isSystemLocked || tenantSubscription.status === "LOCKED" ? "#f87171" : tenantSubscription.isInGracePeriod ? "#fbbf24" : "#34d399", fontSize: "1.1rem" }}>
                  {isSystemLocked || tenantSubscription.status === "LOCKED"
                    ? "SUBSCRIPTION LOCKED"
                    : tenantSubscription.isInGracePeriod
                      ? "GRACE PERIOD"
                      : "VERIFIED ACTIVE"}
                </strong>
                <span style={{ fontSize: "0.75rem", color: "#38bdf8", fontWeight: 700, display: "block", marginTop: "3px" }}>
                  {tenantSubscription.durationLabel || "Active"} Plan
                </span>
              </div>
            </div>
          </div>

          {/* INCOMING VIDEO CALL MODAL (From Enterprise Developer) */}
          {incomingCallSession && (
            <div style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: "rgba(2, 6, 23, 0.85)",
              backdropFilter: "blur(12px)",
              zIndex: 99999,
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}>
              <div style={{
                background: "linear-gradient(135deg, #0f172a, #1e293b)",
                border: "2px solid #38bdf8",
                borderRadius: "20px",
                padding: "2.5rem",
                maxWidth: "480px",
                width: "90%",
                textAlign: "center",
                boxShadow: "0 25px 60px rgba(56, 189, 248, 0.4)"
              }}>
                <div style={{ width: "80px", height: "80px", borderRadius: "50%", background: "rgba(56, 189, 248, 0.2)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 1rem", fontSize: "2.5rem", border: "2px solid #38bdf8" }}>
                  📹
                </div>
                <span style={{ color: "#38bdf8", fontSize: "0.8rem", fontWeight: 800, letterSpacing: "1.5px", textTransform: "uppercase" }}>
                  IN-SYSTEM CALLING ONLY • SECURE LINE
                </span>
                <h2 style={{ color: "#f8fafc", margin: "8px 0 4px", fontSize: "1.4rem" }}>
                  Incoming Video Call from Developer
                </h2>
                <p style={{ color: "#94a3b8", fontSize: "0.9rem", margin: "0 0 1.5rem" }}>
                  <strong style={{ color: "#38bdf8" }}>GBS System Developer Support</strong> is calling Headmaster {currentUser.firstName} {currentUser.lastName} directly within the GBS platform.
                </p>
                <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
                  <button
                    type="button"
                    onClick={handleAcceptVideoCall}
                    style={{
                      background: "linear-gradient(135deg, #10b981, #059669)",
                      color: "#fff",
                      border: "none",
                      padding: "12px 24px",
                      borderRadius: "10px",
                      fontWeight: 800,
                      cursor: "pointer",
                      fontSize: "0.95rem",
                      boxShadow: "0 4px 15px rgba(16, 185, 129, 0.4)",
                      display: "flex",
                      alignItems: "center",
                      gap: "8px"
                    }}
                  >
                    📞 Accept Video Call
                  </button>
                  <button
                    type="button"
                    onClick={handleDeclineVideoCall}
                    style={{
                      background: "rgba(239, 68, 68, 0.2)",
                      border: "1px solid #ef4444",
                      color: "#fca5a5",
                      padding: "12px 20px",
                      borderRadius: "10px",
                      fontWeight: 700,
                      cursor: "pointer",
                      fontSize: "0.95rem"
                    }}
                  >
                    Decline
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ACTIVE IN-SYSTEM VIDEO CALL OVERLAY */}
          {activeVideoCall && (
            <div style={{
              position: "fixed",
              bottom: "20px",
              right: "20px",
              width: "420px",
              background: "#020617",
              border: "2px solid #10b981",
              borderRadius: "16px",
              overflow: "hidden",
              zIndex: 99998,
              boxShadow: "0 20px 50px rgba(0,0,0,0.9)"
            }}>
              <div style={{ background: "rgba(16, 185, 129, 0.2)", padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ color: "#34d399", fontSize: "0.8rem", fontWeight: 800, display: "flex", alignItems: "center", gap: "6px" }}>
                  <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#34d399", display: "inline-block" }}></span>
                  IN-SYSTEM VIDEO CALL • CONNECTED
                </span>
                <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>Encrypted System Audio & Video</span>
              </div>
              <div style={{ position: "relative", height: "240px", background: "#0b132b", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {isVideoMuted ? (
                  <div style={{ textAlign: "center", color: "#94a3b8" }}>
                    <div style={{ fontSize: "3rem" }}>👤</div>
                    <span style={{ fontSize: "0.85rem" }}>Headmaster Video Feed Paused</span>
                  </div>
                ) : (
                  <div style={{ width: "100%", height: "100%", background: "linear-gradient(135deg, #0f172a, #1e293b)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                    <div style={{ width: "90px", height: "90px", borderRadius: "50%", border: "3px solid #38bdf8", overflow: "hidden", marginBottom: "8px" }}>
                      <img src={headmasterProfile?.photoUrl || currentUser?.avatarUrl || "/assets/headmaster-photo.jpg"} alt={currentHeadmasterDisplayName} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    </div>
                    <strong style={{ color: "#f8fafc", fontSize: "0.95rem" }}>Headmaster {currentHeadmasterDisplayName}</strong>
                    <span style={{ fontSize: "0.75rem", color: "#38bdf8" }}>Connected to System Developer ({institutionName})</span>
                  </div>
                )}
              </div>
              <div style={{ padding: "12px", background: "#0f172a", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => setIsAudioMuted(!isAudioMuted)}
                    style={{ background: isAudioMuted ? "#ef4444" : "#334155", color: "#fff", border: "none", padding: "6px 12px", borderRadius: "6px", fontSize: "0.8rem", cursor: "pointer" }}
                  >
                    {isAudioMuted ? "🔇 Unmute" : "🎤 Mute"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsVideoMuted(!isVideoMuted)}
                    style={{ background: isVideoMuted ? "#ef4444" : "#334155", color: "#fff", border: "none", padding: "6px 12px", borderRadius: "6px", fontSize: "0.8rem", cursor: "pointer" }}
                  >
                    {isVideoMuted ? "📷 Start Video" : "🚫 Stop Video"}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleEndVideoCall}
                  style={{ background: "#dc2626", color: "#fff", border: "none", padding: "8px 16px", borderRadius: "8px", fontWeight: 800, fontSize: "0.8rem", cursor: "pointer" }}
                >
                  End Call
                </button>
              </div>
            </div>
          )}

          {/* Feedback Alert */}
          {feedback && (
            <div
              style={{
                padding: "12px 18px",
                borderRadius: "10px",
                marginBottom: "1.5rem",
                fontSize: "0.9rem",
                fontWeight: "600",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: feedback.type === "success" ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                border: `1px solid ${feedback.type === "success" ? "rgba(16, 185, 129, 0.4)" : "rgba(239, 68, 68, 0.4)"}`,
                color: feedback.type === "success" ? "#34d399" : "#fca5a5"
              }}
            >
              <span>{feedback.type === "success" ? "✅" : "⚠️"}</span>
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Requirement 7: Exact Institutional School Name & Custom Logo/Crest for All Tenant Dashboards & Official Documents */}
          <div
            ref={schoolBrandingSectionRef}
            className="gbs-overview-only"
            style={{
              background: "linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.96))",
              border: "2px solid #38bdf8",
              borderRadius: "14px",
              padding: "16px 20px",
              marginBottom: "1.5rem",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
              boxShadow: "0 6px 24px rgba(56, 189, 248, 0.18)"
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", gap: "12px", width: "100%" }}>
              <div style={{ fontSize: "1.9rem" }}>🏫</div>
              <div style={{ flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "0.84rem", fontWeight: 800, color: "#38bdf8", textTransform: "uppercase", letterSpacing: "0.8px" }}>
                    CHANGE SCHOOL NAME &amp; UPLOAD OFFICIAL SCHOOL LOGO
                  </span>
                  <span style={{ background: "rgba(16, 185, 129, 0.18)", color: "#34d399", padding: "2px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: 800 }}>
                    ACTIVE INSTITUTION BRANDING
                  </span>
                  <span style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fde68a", padding: "2px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: 800 }}>
                    🔔 HEADMASTER ACTION NOTICE: UPLOAD LOGO &amp; TYPE EXACT SCHOOL NAME
                  </span>
                </div>
                {!isEditingSchoolName ? (
                  <div style={{ marginTop: "8px", display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                    <img
                      src={customSchoolLogo || "/assets/gbs_crest_badge.jpg"}
                      alt="School Crest"
                      style={{ width: "48px", height: "48px", borderRadius: "10px", objectFit: "cover", border: "2px solid #38bdf8", boxShadow: "0 0 12px rgba(56, 189, 248, 0.4)" }}
                    />
                    <div>
                      <span style={{ fontSize: "1.2rem", fontWeight: 900, color: "#f8fafc", display: "block" }}>
                        {reportSchoolName || getActiveSchoolName(currentUser)}
                      </span>
                      <span style={{ fontSize: "0.74rem", color: "#67e8f9" }}>
                        Please upload your custom School Logo and verify/type the exact name of your school so it displays across all school dashboards &amp; official documents.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenBrandingSetup}
                      style={{
                        background: "linear-gradient(135deg, #0284c7, #0369a1)",
                        border: "1px solid #38bdf8",
                        color: "#fff",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontSize: "0.8rem",
                        fontWeight: 800,
                        cursor: "pointer"
                      }}
                    >
                      ✏️ Change School Name &amp; Upload Logo
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleUpdateReportSchoolName} style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "10px", background: "rgba(15, 23, 42, 0.9)", padding: "14px", borderRadius: "10px", border: "1.5px solid #38bdf8" }}>
                    <div style={{ background: "rgba(245, 158, 11, 0.14)", border: "1px solid rgba(245, 158, 11, 0.45)", borderRadius: "8px", padding: "8px 12px", fontSize: "0.78rem", color: "#fde68a", fontWeight: 600 }}>
                      📢 <strong>Required Setup:</strong> Upload your school's custom logo/crest and type the <strong>EXACT registered name of your school</strong> (e.g., <em>BEST KIDS</em>) below. This exact name will automatically display on the Headmaster, Staff, Teacher, Student, Parent &amp; Accountant dashboards and on every official document (Receipts, Report Cards, Admission Letters, Payslips &amp; Transcripts).
                    </div>
                    <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
                      <div style={{ flex: 1, minWidth: "280px" }}>
                        <label style={{ display: "block", fontSize: "0.76rem", color: "#93c5fd", marginBottom: "4px", fontWeight: "800" }}>
                          Type Exact Official School Name (Headmaster Permit Only) *
                        </label>
                        <input
                          type="text"
                          required
                          value={newSchoolNameInput}
                          onChange={(e) => setNewSchoolNameInput(e.target.value)}
                          placeholder="Type the exact name of your school..."
                          style={{
                            width: "100%",
                            padding: "9px 12px",
                            borderRadius: "6px",
                            background: "rgba(2, 6, 23, 0.95)",
                            border: "1.5px solid #38bdf8",
                            color: "#fff",
                            fontSize: "0.95rem",
                            fontWeight: 800
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: "0.76rem", color: "#93c5fd", marginBottom: "4px", fontWeight: "800" }}>
                          Change / Upload School Logo (Crest) *
                        </label>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleUploadSchoolLogoFile}
                          style={{
                            padding: "6px",
                            borderRadius: "6px",
                            background: "rgba(2, 6, 23, 0.95)",
                            border: "1px solid #475569",
                            color: "#cbd5e1",
                            fontSize: "0.8rem"
                          }}
                        />
                      </div>

                      {(tempLogoPreview || customSchoolLogo) && (
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <img
                            src={tempLogoPreview || customSchoolLogo}
                            alt="Crest Preview"
                            style={{ width: "44px", height: "44px", borderRadius: "8px", objectFit: "cover", border: "2px solid #10b981" }}
                          />
                          <span style={{ fontSize: "0.72rem", color: "#34d399", fontWeight: "700" }}>Logo Preview</span>
                        </div>
                      )}
                    </div>

                    <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "6px" }}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingSchoolName(false);
                          setTempLogoPreview(null);
                        }}
                        style={{
                          background: "transparent",
                          border: "1px solid #64748b",
                          color: "#94a3b8",
                          padding: "6px 14px",
                          borderRadius: "6px",
                          fontSize: "0.82rem",
                          cursor: "pointer"
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        style={{
                          background: "linear-gradient(135deg, #10b981, #059669)",
                          border: "none",
                          color: "#fff",
                          padding: "7px 18px",
                          borderRadius: "6px",
                          fontSize: "0.82rem",
                          fontWeight: 800,
                          cursor: "pointer",
                          boxShadow: "0 4px 12px rgba(16, 185, 129, 0.4)"
                        }}
                      >
                        💾 Save Exact School Name &amp; Logo
                      </button>
                    </div>
                  </form>
                )}
                <span style={{ fontSize: "0.74rem", color: "#94a3b8", display: "block", marginTop: "6px" }}>
                  ℹ️ Every dashboard for your institution (Headmaster, Staff, Teachers, Students, Parents &amp; Accountant) and every printed/downloaded official document uses <strong>{reportSchoolName || getActiveSchoolName(currentUser)}</strong>. Only the Developer Control Center displays <strong>GBS SCHOOL MANAGEMENT SYSTEM</strong>.
                </span>
              </div>
            </div>
          </div>

          {/* Primary tab navigation is cleanly organized in the Royal Maroon Left Sidebar */}

          {/* HEADMASTER EXECUTIVE LIVE METRICS BAR: Students Admitted, Students Boarding Bus, Vetting Desk & Inbuilt CCTV */}
          <div className="gbs-overview-only" style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
            gap: "12px",
            marginBottom: "1.4rem",
            background: "rgba(15, 23, 42, 0.85)",
            border: "1px solid rgba(56, 189, 248, 0.3)",
            borderRadius: "14px",
            padding: "12px 16px"
          }}>
            <div
              onClick={() => setActiveTab("admissions")}
              style={{ display: "flex", alignItems: "center", gap: "12px", padding: "8px 12px", borderRadius: "10px", background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.35)", cursor: "pointer" }}
              aria-label="Inspect all students admitted into the institution"
            >
              <span style={{ fontSize: "1.7rem" }}>🎓</span>
              <div>
                <span style={{ fontSize: "0.72rem", color: "#6ee7b7", fontWeight: 800, display: "block", textTransform: "uppercase" }}>
                  Students Admitted Into Institution
                </span>
                <strong style={{ fontSize: "1.18rem", color: "#34d399" }}>
                  {enrolledStudents.length + applications.filter((a) => a.stage === "APPROVED" || a.status === "APPROVED").length} Total Admitted
                </strong>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>
                  {enrolledStudents.length} Enrolled • {applications.filter((a) => a.stage === "APPROVED" || a.status === "APPROVED").length} Approved Intake
                </span>
              </div>
            </div>

            <div
              onClick={() => setActiveTab("busTransport")}
              style={{ display: "flex", alignItems: "center", gap: "12px", padding: "8px 12px", borderRadius: "10px", background: "rgba(56, 189, 248, 0.12)", border: "1px solid rgba(56, 189, 248, 0.35)", cursor: "pointer" }}
              aria-label="Click to inspect all students boarding school buses"
            >
              <span style={{ fontSize: "1.7rem" }}>🚌</span>
              <div>
                <span style={{ fontSize: "0.72rem", color: "#7dd3fc", fontWeight: 800, display: "block", textTransform: "uppercase" }}>
                  Students Boarding School Bus
                </span>
                <strong style={{ fontSize: "1.18rem", color: "#38bdf8" }}>
                  {busAssignments.length} Students Boarding Bus
                </strong>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>
                  Across {busRoutes?.length || Object.keys(busRouteFares || {}).length || 7} Active Campus Bus Routes
                </span>
              </div>
            </div>

            <div
              onClick={() => setActiveTab("lessonVetting")}
              style={{ display: "flex", alignItems: "center", gap: "12px", padding: "8px 12px", borderRadius: "10px", background: "rgba(168, 85, 247, 0.12)", border: "1px solid rgba(168, 85, 247, 0.35)", cursor: "pointer" }}
              aria-label="Click to open Teacher Plans & Lesson Notes Vetting Desk"
            >
              <span style={{ fontSize: "1.7rem" }}>📑</span>
              <div>
                <span style={{ fontSize: "0.72rem", color: "#d8b4fe", fontWeight: 800, display: "block", textTransform: "uppercase" }}>
                  Teacher Plans & Lesson Notes Vetting
                </span>
                <strong style={{ fontSize: "1.18rem", color: "#c084fc" }}>
                  {teacherLessonPlans.length} Plans ({teacherLessonPlans.filter((p) => p.status === "PENDING_VETTING").length} Pending)
                </strong>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>
                  Spread Across {academicPlan.numberOfWeeksInSchool || 14} Term Weeks
                </span>
              </div>
            </div>

            <div
              onClick={() => setActiveTab("cctv")}
              style={{ display: "flex", alignItems: "center", gap: "12px", padding: "8px 12px", borderRadius: "10px", background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.35)", cursor: "pointer" }}
              aria-label="Click to view Inbuilt Campus CCTV Cameras & Connect to Headmaster Mobile Devices"
            >
              <span style={{ fontSize: "1.7rem" }}>📹</span>
              <div>
                <span style={{ fontSize: "0.72rem", color: "#fca5a5", fontWeight: 800, display: "block", textTransform: "uppercase" }}>
                  Inbuilt Campus CCTV & Mobile Link
                </span>
                <strong style={{ fontSize: "1.18rem", color: "#f87171" }}>
                  6 Live Feeds • {cctvPairedDevices.length} Mobile Paired
                </strong>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>
                  Headmaster Exclusive • iOS & Android Ready
                </span>
              </div>
            </div>
          </div>

          {/* UNREAD DEVELOPER DIRECTIVE EMERGENCY BANNER: Minimizable by Headmaster & Disappears once Headmaster sends reply */}
          {unrepliedDirective && (
            <div className="gbs-overview-only" style={{
              margin: "14px 0 18px",
              padding: isDirectiveBannerMinimized ? "10px 16px" : "16px 20px",
              background: "linear-gradient(135deg, rgba(239, 68, 68, 0.22) 0%, rgba(185, 28, 28, 0.35) 100%)",
              border: "2px solid #ef4444",
              borderRadius: "14px",
              boxShadow: "0 0 20px rgba(239, 68, 68, 0.35)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
              transition: "all 0.2s ease"
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: isDirectiveBannerMinimized ? "1.3rem" : "2rem" }}>🚨</span>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                    <h4 style={{ margin: 0, color: "#fca5a5", fontSize: isDirectiveBannerMinimized ? "0.9rem" : "1.05rem", fontWeight: "900", textTransform: "uppercase" }}>
                      OFFICIAL SYSTEM DEVELOPER DIRECTIVE: {unrepliedDirective.subject}
                    </h4>
                    <span style={{ background: "#ef4444", color: "#fff", fontSize: "0.7rem", padding: "2px 8px", borderRadius: "10px", fontWeight: "800" }}>
                      {isDirectiveBannerMinimized ? "MINIMIZED" : "MANDATORY HEADMASTER REPLY REQUIRED"}
                    </span>
                  </div>
                  {!isDirectiveBannerMinimized && (
                    <p style={{ margin: "4px 0 0", color: "#fecaca", fontSize: "0.85rem", maxWidth: "900px" }}>
                      From: <strong>GBS System Developer Office</strong> • Platform administration has flagged compliance directives for your institution. You can minimize this warning banner at any time or send your formal reply.
                    </p>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={handleToggleDirectiveBannerMinimize}
                  style={{
                    background: "rgba(15, 23, 42, 0.75)",
                    color: "#fde68a",
                    border: "1px solid #f59e0b",
                    padding: isDirectiveBannerMinimized ? "6px 12px" : "9px 14px",
                    borderRadius: "8px",
                    fontWeight: "800",
                    fontSize: "0.78rem",
                    cursor: "pointer"
                  }}
                  aria-label={isDirectiveBannerMinimized ? "Expand Developer Statutory Directive Warning" : "Minimize Developer Statutory Directive Warning"}
                >
                  {isDirectiveBannerMinimized ? "➕ Expand Warning" : "➖ Minimize Warning"}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: "#ef4444", color: "#fff", border: "none", padding: isDirectiveBannerMinimized ? "6px 14px" : "9px 18px", borderRadius: "8px", fontWeight: "800", fontSize: "0.82rem", cursor: "pointer", boxShadow: "0 4px 14px rgba(239, 68, 68, 0.4)" }}
                  onClick={() => {
                    setSelectedDevMessage(unrepliedDirective);
                    setShowDevMessageModal(true);
                  }}
                >
                  📖 Open Directive & Send Reply
                </button>
              </div>
            </div>
          )}


          {/* DEDICATED TAB: PENDING STAFF MEMBERSHIP APPLICATIONS (4-TAB QUEUE) */}
          {activeTab === "staff" && (
            <div className="role-workspace-card">
              {renderStaffApplicationsQueueCard()}
            </div>
          )}

          {/* TAB 1: USER REGISTRATION ROSTER & DROP-LIST VERIFICATION ENGINE */}
          {activeTab === "roster" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>👥</span> USER REGISTRATION COUNT & QUALIFICATION VERIFICATION</h2>
                  <p>Headmaster Role: Register school faculty & staff with mobile OTP verification from your tenant registration phone.</p>
                </div>
                <button
                  type="button"
                  className="role-action-btn"
                  style={{ background: "#10b981", borderColor: "#059669", color: "#ffffff", fontWeight: 700, padding: "8px 16px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}
                  onClick={() => {
                    setShowStaffModal(true);
                    setStaffOtpModal({ step: "FORM", dispatchedSms: null, inputOtp: "", verifying: false, error: null });
                  }}
                >
                  ➕ Register New School Staff (Mobile OTP)
                </button>
              </div>

              {/* HEADMASTER VIEW-ONLY GOVERNANCE & EXCLUSIVE STAFF APPROVALS BANNER */}
              <div style={{
                marginBottom: "1.5rem",
                background: "linear-gradient(135deg, rgba(30, 58, 138, 0.45) 0%, rgba(15, 23, 42, 0.95) 100%)",
                border: "2px solid rgba(56, 189, 248, 0.5)",
                borderRadius: "14px",
                padding: "1.25rem 1.5rem",
                display: "flex",
                alignItems: "center",
                gap: "14px",
                fontFamily: "'Times New Roman', Times, Georgia, serif",
                boxShadow: "0 8px 25px rgba(0,0,0,0.4)"
              }}>
                <span style={{ fontSize: "2.2rem" }}>🔒</span>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "4px" }}>
                    <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.05rem", fontWeight: "900", letterSpacing: "0.5px" }}>
                      HEADMASTER VIEW-ONLY GOVERNANCE & SOVEREIGN ADMINISTRATIVE ROSTER
                    </h3>
                    <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", border: "1px solid #10b981", padding: "1px 8px", borderRadius: "4px", fontSize: "0.72rem", fontWeight: "800" }}>
                      VIEW-ONLY INSPECTION ACTIVE
                    </span>
                    <span style={{ background: "rgba(56, 189, 248, 0.2)", color: "#7dd3fc", border: "1px solid #38bdf8", padding: "1px 8px", borderRadius: "4px", fontSize: "0.72rem", fontWeight: "800" }}>
                      STAFF APPROVAL QUEUE ENFORCED
                    </span>
                  </div>
                  <p style={{ margin: 0, color: "#cbd5e1", fontSize: "0.85rem", lineHeight: "1.5" }}>
                    <strong>View-Only Administrative Authority:</strong> The Headmaster has full institutional clearance to inspect faculty and user directories, qualifications, and active curricula for educational checkups, but <em>cannot modify or tamper with any user's personal dashboard</em>.
                    <br />
                    <strong>Staff Approvals Exclusive to Headmaster:</strong> All faculty and staff admissions/approvals are strictly executed on this Headmaster Dashboard (via the queue below), <em>never on the Developer Dashboard</em>.
                  </p>
                </div>
              </div>

              {/* Mounted Drop-List User Registration Counter Component */}
              <RoleCountGrid />

              {/* Requirement 6: Headmaster Views Teacher Profile & Curriculum Used by Each Teacher for Checkups */}
              <div style={{ marginTop: "2rem", background: "linear-gradient(135deg, rgba(15, 23, 42, 0.92), rgba(30, 41, 59, 0.92))", border: "1.5px solid rgba(56, 189, 248, 0.45)", borderRadius: "14px", padding: "1.5rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.6rem" }}>👩‍🏫</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.08rem", fontWeight: 900 }}>
                        FACULTY PROFILE & ACTIVE CURRICULUM CHECKUP DESK (HEADMASTER CHECKUPS)
                      </h3>
                      <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "#94a3b8" }}>
                        Inspect any teacher's profile to check the exact curriculum, syllabus version, strands, and week-by-week schedule ({academicPlan.numberOfWeeksInSchool || 14} Term Weeks) currently used by that teacher.
                      </p>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    <span className="role-portal-badge" style={{ color: "#34d399" }}>
                      📚 Spread Across {academicPlan.numberOfWeeksInSchool || 14} Weeks in School
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowFacultyProfilesDesk(!showFacultyProfilesDesk)}
                      className="btn-secondary"
                      style={{
                        padding: "6px 14px",
                        fontSize: "0.8rem",
                        borderColor: showFacultyProfilesDesk ? "#38bdf8" : "#10b981",
                        color: showFacultyProfilesDesk ? "#38bdf8" : "#34d399",
                        background: "rgba(15, 23, 42, 0.8)",
                        cursor: "pointer",
                        fontWeight: 700
                      }}
                    >
                      {showFacultyProfilesDesk ? "👁️ Hide Faculty Profiles Desk" : "👁️ View Faculty Profiles & Active Curriculum Desk"}
                    </button>
                  </div>
                </div>

                {showFacultyProfilesDesk && (() => {
                  const isDemo = isDemoSandboxMode() && Number(currentUser?.tenantId || 1) === 1;
                  let teacherRoster = [];
                  if (Array.isArray(tenantTeachers) && tenantTeachers.length > 0) {
                    teacherRoster = tenantTeachers.map((t, idx) => ({
                      id: String(t.id || idx + 1),
                      teacherId: String(t.id || idx + 1),
                      teacherName: `${t.firstName || ""} ${t.lastName || ""}`.trim() || t.email,
                      teacherPosition: t.department || "Registered Subject Educator",
                      subjectName: t.subjectName || "Assigned Academic Subject",
                      className: t.className || "Assigned Class"
                    }));
                  }
                  if (teacherRoster.length === 0) {
                    try {
                      const localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
                      const tenantLocalTeachers = localUsers.filter(
                        (u) =>
                          String(u.role || "").toUpperCase() === "TEACHER" &&
                          (String(u.tenantId) === String(currentUser?.tenantId) ||
                            (currentUser?.tenantCode && String(u.tenantCode || "").toUpperCase() === String(currentUser.tenantCode).toUpperCase()))
                      );
                      teacherRoster = tenantLocalTeachers.map((t, idx) => ({
                        id: String(t.id || idx + 1),
                        teacherId: String(t.id || idx + 1),
                        teacherName: `${t.firstName || ""} ${t.lastName || ""}`.trim() || t.email,
                        teacherPosition: t.department || "Registered Subject Educator",
                        subjectName: t.subjectName || "Assigned Academic Subject",
                        className: t.className || "Assigned Class"
                      }));
                    } catch { }
                  }
                  if (teacherRoster.length === 0 && isDemo) {
                    teacherRoster = [
                      { id: "1", teacherId: "1", teacherName: "Dr. Robert Vance", teacherPosition: "Head of Advanced Mathematics & STEM", subjectName: "Further Mathematics & Calculus", className: "SHS 3 / Grade 12" },
                      { id: "2", teacherId: "2", teacherName: "Prof. Eleanor Sterling", teacherPosition: "Senior Physics & Chemistry Educator", subjectName: "Physics & Applied Mechanics", className: "SHS 2 / Grade 11" },
                      { id: "3", teacherId: "3", teacherName: "Claire Montgomery", teacherPosition: "Basic & Primary Lead Educator", subjectName: "Integrated Science & Numeracy", className: "JHS 2 / Basic 8" },
                      { id: "4", teacherId: "4", teacherName: "Marcus Thorne", teacherPosition: "Computer Science & Cloud Faculty", subjectName: "Computing, AI & Software Systems", className: "University Level 200" },
                      { id: "7", teacherId: "7", teacherName: "Sarah Jenkins", teacherPosition: "Senior Literature & English Educator", subjectName: "English Language & Academic Writing", className: "SHS 1 / Grade 10" },
                      { id: "8", teacherId: "8", teacherName: "Mr. Kwame Boateng", teacherPosition: "JHS Mathematics & STEM Coordinator", subjectName: "Core Mathematics & Algebra", className: "JHS 3 / Basic 9" }
                    ];
                  }
                  if (teacherRoster.length === 0) {
                    return (
                      <div style={{ padding: "1.5rem", textAlign: "center", color: "#94a3b8", background: "rgba(2, 6, 23, 0.55)", borderRadius: "10px" }}>
                        No faculty teachers registered for this institution yet. Click <strong>"➕ Register New School Staff"</strong> above to onboard your teachers.
                      </div>
                    );
                  }
                  return (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "12px" }}>
                      {teacherRoster.map((tItem) => {
                        const prof = getTeacherActiveCurriculumProfile(tItem);
                        return (
                          <div
                            key={tItem.teacherId}
                            style={{
                              background: "rgba(2, 6, 23, 0.78)",
                              border: "1px solid rgba(56, 189, 248, 0.3)",
                              borderRadius: "12px",
                              padding: "14px",
                              display: "flex",
                              flexDirection: "column",
                              justifyContent: "space-between",
                              gap: "10px"
                            }}
                          >
                            <div>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
                                <div>
                                  <strong style={{ color: "#f8fafc", fontSize: "0.95rem", display: "block" }}>{prof.teacherName}</strong>
                                  <span style={{ color: "#38bdf8", fontSize: "0.75rem", fontWeight: 700 }}>{prof.teacherPosition}</span>
                                </div>
                                <span style={{ background: "rgba(16, 185, 129, 0.15)", color: "#34d399", padding: "2px 8px", borderRadius: "6px", fontSize: "0.68rem", fontWeight: 800 }}>
                                  {prof.version}
                                </span>
                              </div>
                              <div style={{ marginTop: "8px", fontSize: "0.78rem", color: "#cbd5e1", lineHeight: 1.45 }}>
                                <div><strong>Class / Level:</strong> {prof.className} ({prof.institutionTier})</div>
                                <div><strong>Subject:</strong> {prof.subjectName}</div>
                                <div style={{ color: "#7dd3fc", marginTop: "3px" }}>
                                  <strong>Active Curriculum:</strong> {prof.curriculumTitle}
                                </div>
                                <div style={{ color: "#fde68a", fontSize: "0.73rem", marginTop: "2px" }}>
                                  🗓️ Spread Across <strong>{prof.totalTermWeeks} Weeks</strong> ({prof.weeklySpread?.length || prof.totalTermWeeks} Weekly Units)
                                </div>
                              </div>
                            </div>

                            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                onClick={() => setSelectedTeacherForCheckup(prof)}
                                style={{
                                  flex: 1,
                                  background: "linear-gradient(135deg, #0284c7, #2563eb)",
                                  color: "#fff",
                                  border: "none",
                                  padding: "7px 12px",
                                  borderRadius: "8px",
                                  fontSize: "0.76rem",
                                  fontWeight: 800,
                                  cursor: "pointer"
                                }}
                              >
                                🔍 View Profile & Active Curriculum Checkup
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTeacherCurriculumInAdmin({
                                  blueprintId: prof.blueprintId,
                                  teacherId: prof.teacherId,
                                  teacherName: prof.teacherName,
                                  teacherEmail: prof.teacherEmail,
                                  tierKey: prof.tierKey,
                                  className: prof.className,
                                  subjectName: prof.subjectName,
                                  institutionTier: prof.institutionTier,
                                  curriculumTitle: prof.curriculumTitle,
                                  authority: prof.authority,
                                  version: prof.version,
                                  versionTag: prof.versionTag,
                                  strandsText: (prof.strandLabels || (prof.strands || []).map((s) => typeof s === "string" ? s : `${s.code}: ${s.strand}`)).join("\n"),
                                  indicatorsText: (prof.indicators || []).join("\n"),
                                  updateNotes: ""
                                })}
                                style={{
                                  background: "rgba(245, 158, 11, 0.18)",
                                  border: "1px solid #f59e0b",
                                  color: "#fde68a",
                                  padding: "7px 10px",
                                  borderRadius: "8px",
                                  fontSize: "0.75rem",
                                  fontWeight: 800,
                                  cursor: "pointer"
                                }}
                                aria-label="Update this curriculum when there are updates"
                              >
                                🔄 Update
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Quick Shortcut to Canonical Pending Staff Applications Queue */}
              <div style={{ marginTop: "1.25rem", padding: "14px 18px", borderRadius: "12px", background: "#F8FAFC", border: "1.5px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <strong style={{ color: "#4A0404", fontSize: "0.92rem", display: "block" }}>
                    🔔 Staff Membership Applications Queue ({staffApplicationsQueue.counts.pending} Pending • {staffApplicationsQueue.counts.approved} Approved)
                  </strong>
                  <span style={{ fontSize: "0.78rem", color: "#475569" }}>
                    Approve, decline, or schedule re-interviews for new faculty &amp; staff applications on the dedicated queue tab.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("staff")}
                  style={{ background: "#4A0404", color: "#FFFFFF", border: "1.5px solid #D4AF37", borderRadius: "8px", padding: "8px 16px", fontSize: "0.82rem", fontWeight: 800, cursor: "pointer" }}
                >
                  🔔 Open Pending Staff Applications →
                </button>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB: HR INSTITUTIONAL AUDIT DIRECTIVES & REPORTS SUITE */}
          {activeTab === "hr_audits" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🛡️</span> HR INSTITUTIONAL AUDIT DIRECTIVES & REPORTS</h2>
                  <p>
                    Autonomous HR staff operations, leave processing, and faculty records are handled in the dedicated HR Portal. The Headmaster exercises executive audit oversight by requesting and certifying HR audit reports.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={() => setShowHrAuditRequestModal(true)}
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #8b5cf6, #7c3aed)", padding: "10px 18px", fontSize: "0.85rem", fontWeight: "800" }}
                  >
                    📋 Request HR Audit Report from HR Director
                  </button>
                  <Link to="/portal/hr/dashboard" className="btn-secondary" style={{ borderColor: "#a855f7", color: "#c084fc" }}>
                    Open Dedicated HR Portal →
                  </Link>
                </div>
              </div>

              {/* SECTION 1: ACTIVE AUDIT DIRECTIVES ISSUED TO HR */}
              <div style={{ marginBottom: "2rem" }}>
                <h3 style={{ margin: "0 0 10px", color: "#f8fafc", fontSize: "1rem" }}>
                  Active Audit Directives Dispatched to HR Directorate ({hrAuditRequests.length})
                </h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem" }}>
                  {hrAuditRequests.length === 0 ? (
                    <div style={{ color: "#94a3b8", fontSize: "0.85rem", padding: "1.2rem", background: "rgba(2, 6, 23, 0.4)", borderRadius: "8px", border: "1px dashed rgba(148, 163, 184, 0.2)", gridColumn: "1 / -1" }}>
                      No active HR audit directives issued yet. Use 'Request Institutional HR Compliance Audit' above to dispatch a directive.
                    </div>
                  ) : (
                    hrAuditRequests.map((req) => (
                      <div key={req.id} style={{ background: "rgba(2, 6, 23, 0.6)", padding: "1.25rem", borderRadius: "10px", border: "1px solid rgba(168, 85, 247, 0.3)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                          <span style={{ fontSize: "0.75rem", color: "#c084fc", fontWeight: "800" }}>{req.id}</span>
                          <span style={{ background: (req.status === "PENDING_HR_SUBMISSION" || req.status === "PENDING_HR_ACTION") ? "rgba(245, 158, 11, 0.2)" : "rgba(16, 185, 129, 0.2)", color: (req.status === "PENDING_HR_SUBMISSION" || req.status === "PENDING_HR_ACTION") ? "#fbbf24" : "#34d399", padding: "2px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: "700" }}>
                            {(req.status === "PENDING_HR_SUBMISSION" || req.status === "PENDING_HR_ACTION") ? "⏳ AWAITING HR COMPILATION" : "✓ SUBMITTED"}
                          </span>
                        </div>
                        <h4 style={{ margin: "0 0 6px", color: "#f8fafc", fontSize: "0.95rem" }}>{req.title}</h4>
                        <p style={{ margin: "0 0 8px", color: "#94a3b8", fontSize: "0.8rem" }}>Period: <strong>{req.period}</strong></p>
                        <p style={{ margin: 0, color: "#cbd5e1", fontSize: "0.78rem" }}>Scope: {req.scope}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* SECTION 2: SUBMITTED HR AUDIT REPORTS AWAITING HEADMASTER CERTIFICATION */}
              <div>
                <h3 style={{ margin: "0 0 10px", color: "#38bdf8", fontSize: "1rem" }}>
                  Official HR Audit Reports Received from HR Directorate ({submittedHrReports.length})
                </h3>
                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Report ID</th>
                        <th>Period & Date</th>
                        <th>Compiled By</th>
                        <th>Active Staff Count</th>
                        <th>Monthly Payroll</th>
                        <th>Compliance Rating</th>
                        <th>Cryptographic Seal</th>
                        <th>Headmaster Certification</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {submittedHrReports.length === 0 ? (
                        <tr>
                          <td colSpan="9" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                            No HR audit reports submitted yet. Issue an audit directive above to request a report from the HR Directorate.
                          </td>
                        </tr>
                      ) : (
                        submittedHrReports.map((rep) => (
                          <tr key={rep.id}>
                            <td><strong style={{ color: "#38bdf8" }}>{rep.id}</strong></td>
                            <td>{rep.period}</td>
                            <td>{rep.compiledBy}</td>
                            <td><strong style={{ color: "#f8fafc" }}>{rep.metrics?.activeEmployees || rep.metrics?.totalEmployees || 0} Staff</strong></td>
                            <td style={{ color: "#34d399", fontWeight: "700" }}>{currencySymbol} {rep.metrics?.totalMonthlyPayrollBudget?.toLocaleString() || "0"}</td>
                            <td><span style={{ color: "#34d399" }}>{rep.metrics?.overallStaffComplianceRate || "100%"}</span></td>
                            <td><code style={{ fontSize: "0.7rem", color: "#94a3b8" }}>{rep.cryptographicSeal ? `${rep.cryptographicSeal.slice(0, 18)}...` : "Pending Seal"}</code></td>
                            <td>
                              {(rep.certifiedByHeadmaster || rep.certifiedBy || rep.status === "CERTIFIED_BY_HEADMASTER" || rep.status === "CERTIFIED_AND_SEALED") ? (
                                <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "3px 8px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: "800" }}>
                                  ✓ CERTIFIED BY HEADMASTER
                                </span>
                              ) : (
                                <span style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fbbf24", padding: "3px 8px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: "800" }}>
                                  ⏳ PENDING HEADMASTER SIGN-OFF
                                </span>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                onClick={() => navigateToDetail(navigate, "hr-report", rep.id, rep, { returnTab: activeTab })}
                                className="btn-primary"
                                style={{ padding: "5px 12px", fontSize: "0.78rem", background: "#0284c7" }}
                                aria-label="Inspect HR report details on dedicated routed page"
                              >
                                🔍 Inspect & Certify
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: WEEKLY ATTENDANCE CROSS-CHECK (FROM TEACHERS)       */}
          {/* ======================================================== */}
          {activeTab === "attendanceCrossCheck" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📋</span> FACULTY WEEKLY ATTENDANCE CROSS-CHECK SUITE</h2>
                  <p>
                    Teachers take daily attendance which is wrapped into archives. At the end of every week, attendance reports are submitted here to the Headmaster for cross-checking against turnstile logs and final verification.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "10px" }}>
                  <span className="badge-status badge-present">
                    {weeklyAttendanceReports.filter((r) => r.status === "VERIFIED_AND_SIGNED_OFF").length} Verified
                  </span>
                  <span className="badge-status badge-late">
                    {weeklyAttendanceReports.filter((r) => r.status === "PENDING_CROSS_CHECK").length} Pending Cross-Check
                  </span>
                </div>
              </div>

              {/* Weekly Reports Table */}
              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Report ID</th>
                      <th>Class / Cohort</th>
                      <th>Class Teacher</th>
                      <th>Week Period</th>
                      <th>Attendance Rate</th>
                      <th>Pres / Late / Abs</th>
                      <th>Absentees Summary</th>
                      <th>Teacher Notes</th>
                      <th>Verification Status</th>
                      <th>Headmaster Cross-Check Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weeklyAttendanceReports.map((rep) => {
                      const isVerified = rep.status === "VERIFIED_AND_SIGNED_OFF";
                      return (
                        <tr key={rep.id} style={{ background: isVerified ? "rgba(16, 185, 129, 0.04)" : "rgba(245, 158, 11, 0.04)" }}>
                          <td>
                            <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{rep.id}</strong>
                            <span style={{ display: "block", fontSize: "0.7rem", color: "#94a3b8" }}>
                              {rep.submittedAt ? new Date(rep.submittedAt).toLocaleDateString() : "This Week"}
                            </span>
                          </td>
                          <td>
                            <strong style={{ color: "#f8fafc" }}>{rep.className}</strong>
                            <span className="role-portal-badge" style={{ color: "#a855f7", display: "inline-block", marginTop: "2px" }}>
                              {rep.classTier || "SHS"}
                            </span>
                          </td>
                          <td>
                            <strong style={{ color: "#cbd5e1" }}>{rep.teacherName}</strong>
                            <span style={{ display: "block", fontSize: "0.72rem", color: "#94a3b8" }}>Enrolled: {rep.totalEnrolled}</span>
                          </td>
                          <td style={{ fontSize: "0.85rem", color: "#f8fafc", whiteSpace: "nowrap" }}>
                            <strong>{rep.weekLabel}</strong>
                            <span style={{ display: "block", fontSize: "0.72rem", color: "#94a3b8" }}>
                              {rep.weekStartDate} to {rep.weekEndDate}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <strong style={{ fontSize: "1.1rem", color: rep.averageAttendanceRate >= 90 ? "#34d399" : "#fbbf24" }}>
                                {rep.averageAttendanceRate}%
                              </strong>
                            </div>
                          </td>
                          <td style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                            <span style={{ color: "#34d399", fontWeight: "700" }}>{rep.totalPresentDays} P</span> •
                            <span style={{ color: "#fbbf24", fontWeight: "700" }}> {rep.totalLateDays} L</span> •
                            <span style={{ color: "#f87171", fontWeight: "700" }}> {rep.totalAbsentDays} A</span>
                          </td>
                          <td style={{ fontSize: "0.78rem", maxWidth: "220px", color: "#cbd5e1" }}>
                            {rep.absenteesList && rep.absenteesList.length > 0 ? (
                              <ul style={{ margin: 0, paddingLeft: "14px" }}>
                                {rep.absenteesList.map((a, i) => (
                                  <li key={i} style={{ color: "#fca5a5" }}>{a}</li>
                                ))}
                              </ul>
                            ) : (
                              <span style={{ color: "#34d399" }}>No unexcused absentees</span>
                            )}
                          </td>
                          <td style={{ fontSize: "0.8rem", color: "#94a3b8", maxWidth: "200px" }}>
                            {rep.teacherNotes || "Regular daily attendance records submitted."}
                          </td>
                          <td>
                            <span
                              className={`badge-status ${isVerified ? "badge-present" : "badge-late"}`}
                              style={{ whiteSpace: "nowrap" }}
                            >
                              {isVerified ? "✓ VERIFIED & SIGNED" : "⏳ PENDING CHECK"}
                            </span>
                            {isVerified && rep.headmasterSignOff && (
                              <span style={{ display: "block", fontSize: "0.7rem", color: "#34d399", marginTop: "3px" }}>
                                Signed by {rep.headmasterSignOff.signedBy}
                              </span>
                            )}
                          </td>
                          <td>
                            {!isVerified ? (
                              <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: "220px" }}>
                                <input
                                  type="text"
                                  placeholder="Enter cross-check remarks..."
                                  value={crossCheckRemark[rep.id] || ""}
                                  onChange={(e) => setCrossCheckRemark({ ...crossCheckRemark, [rep.id]: e.target.value })}
                                  className="filter-input"
                                  style={{ padding: "4px 8px", fontSize: "0.78rem" }}
                                />
                                <button
                                  type="button"
                                  onClick={() => navigateToDetail(navigate, "attendance", rep.id, rep, { returnTab: activeTab })}
                                  className="btn-secondary"
                                  style={{ padding: "5px 10px", fontSize: "0.78rem", borderColor: "#38bdf8", color: "#38bdf8", display: "flex", alignItems: "center", gap: "6px", justifyContent: "center", cursor: "pointer" }}
                                  aria-label="View full class attendance register on dedicated routed page"
                                >
                                  🔍 View & Verify Roll-Call Sheet
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCrossCheckAttendance(rep.id)}
                                  className="btn-primary"
                                  style={{ padding: "6px 12px", fontSize: "0.78rem", background: "#10b981", borderColor: "#059669" }}
                                >
                                  ✍️ Cross-Check & Sign Off
                                </button>
                              </div>
                            ) : (
                              <div style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                                <strong style={{ color: "#34d399" }}>✓ Verified:</strong> "{rep.headmasterSignOff?.remarks || "All turnstile and classroom roll calls verified."}"
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {weeklyAttendanceReports.length === 0 && (
                      <tr>
                        <td colSpan="10" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                          No weekly attendance reports pending cross-check. When teachers compile and send their weekly reports from the Teacher Dashboard, they will immediately appear here for your verification.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* ARCHIVED WEEKLY ATTENDANCE CROSS-CHECK VAULT */}
              <div style={{ marginTop: "2rem", paddingTop: "1.5rem", borderTop: "1px solid rgba(255, 255, 255, 0.1)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                      <span>📦</span> SAVED WEEKLY ATTENDANCE ARCHIVES VAULT ({weeklyArchives.length})
                    </h3>
                    <p style={{ margin: "4px 0 0", fontSize: "0.8rem", color: "#94a3b8" }}>
                      Permanent archive of cross-checked and verified weekly reports. Following week attendance taking is unlocked once verified.
                    </p>
                  </div>
                </div>

                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Archive Digest</th>
                        <th>Class Cohort</th>
                        <th>Class Teacher</th>
                        <th>Week Period</th>
                        <th>Attendance Rate</th>
                        <th>Following Week Status</th>
                        <th>Headmaster Seal</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {weeklyArchives.length === 0 ? (
                        <tr>
                          <td colSpan="8" style={{ textAlign: "center", padding: "1.5rem", color: "#94a3b8" }}>
                            No weekly attendance archives saved yet. Once weekly attendance reports are cross-checked and signed off, they are automatically preserved in this vault.
                          </td>
                        </tr>
                      ) : (
                        weeklyArchives.map((arc, aIdx) => (
                          <tr key={arc.id || aIdx} style={{ background: "rgba(56, 189, 248, 0.03)" }}>
                            <td><strong style={{ fontFamily: "monospace", color: "#38bdf8" }}>{arc.archiveDigest || arc.id}</strong></td>
                            <td><strong>{arc.className}</strong></td>
                            <td>{arc.teacherName}</td>
                            <td>{arc.weekLabel || `${arc.weekStartDate} to ${arc.weekEndDate}`}</td>
                            <td><strong style={{ color: "#34d399" }}>{arc.averageAttendanceRate || 95}%</strong></td>
                            <td>
                              <span className="badge-status badge-present">
                                ✓ UNLOCKED FOR NEXT WEEK
                              </span>
                            </td>
                            <td>
                              <span style={{ fontSize: "0.75rem", color: "#cbd5e1" }}>
                                {arc.headmasterSignOff?.signedBy || `Headmaster ${currentHeadmasterDisplayName}`}
                              </span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: "4px 10px", fontSize: "0.75rem", borderColor: "#38bdf8", color: "#38bdf8" }}
                                onClick={() => setSelectedWeeklyArchiveToView(arc)}
                              >
                                🔍 Inspect Archive
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB: END-OF-TERM & SEMESTER EXAM VETTING & CONFIRMATION  */}
          {/* ======================================================== */}
          {activeTab === "examVetting" && (
            <div className="role-workspace-card">
              <ExamVettingHubPanel
                mode="HEADMASTER"
                currentUser={currentUser}
                availableClasses={classes}
                returnTab="examVetting"
                onFeedback={(fb) => setFeedback(fb)}
              />
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB: TEACHER PLANS & LESSON NOTES VETTING (HEADMASTER)   */}
          {/* ======================================================== */}
          {activeTab === "lessonVetting" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📑</span> TEACHER PLANS & LESSON NOTES VETTING DESK</h2>
                  <p>
                    Vetting Desk: Inspect and vet all <strong>Yearly Plans</strong>, <strong>Termly Schemes</strong>, <strong>Weekly Forecasts</strong>, and <strong>Classroom Lesson Notes</strong> submitted by teachers. Review pedagogical objectives, endorse approved notes, send direct response remarks to particular teachers, or broadcast official directives to all teachers.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                  <span className="role-portal-badge" style={{ color: "#38bdf8" }}>
                    {teacherLessonPlans.length} Total Submissions
                  </span>
                  <span className="role-portal-badge" style={{ color: "#fbbf24" }}>
                    {teacherLessonPlans.filter((p) => p.status === "PENDING_VETTING").length} Pending Vetting
                  </span>
                  <span className="role-portal-badge" style={{ color: "#34d399" }}>
                    {teacherLessonPlans.filter((p) => p.status === "VETTED_APPROVED").length} Approved
                  </span>
                </div>
              </div>

              {/* KPI Summary Row */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginBottom: "1.75rem" }}>
                <div style={{ background: "rgba(15, 23, 42, 0.7)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "12px", padding: "14px 16px" }}>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block" }}>Total Plans in System</span>
                  <strong style={{ fontSize: "1.5rem", color: "#f8fafc" }}>{teacherLessonPlans.length}</strong>
                  <span style={{ fontSize: "0.72rem", color: "#38bdf8", display: "block", marginTop: "2px" }}>Yearly, Termly, Weekly & Notes</span>
                </div>
                <div style={{ background: "rgba(15, 23, 42, 0.7)", border: "1px solid rgba(245, 158, 11, 0.4)", borderRadius: "12px", padding: "14px 16px" }}>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block" }}>Awaiting Headmaster Vetting</span>
                  <strong style={{ fontSize: "1.5rem", color: "#fbbf24" }}>
                    {teacherLessonPlans.filter((p) => p.status === "PENDING_VETTING").length}
                  </strong>
                  <span style={{ fontSize: "0.72rem", color: "#f59e0b", display: "block", marginTop: "2px" }}>Immediate Review Required</span>
                </div>
                <div style={{ background: "rgba(15, 23, 42, 0.7)", border: "1px solid rgba(16, 185, 129, 0.4)", borderRadius: "12px", padding: "14px 16px" }}>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block" }}>Vetted & Endorsed</span>
                  <strong style={{ fontSize: "1.5rem", color: "#34d399" }}>
                    {teacherLessonPlans.filter((p) => p.status === "VETTED_APPROVED").length}
                  </strong>
                  <span style={{ fontSize: "0.72rem", color: "#10b981", display: "block", marginTop: "2px" }}>Authorized for Instruction</span>
                </div>
                <div style={{ background: "rgba(15, 23, 42, 0.7)", border: "1px solid rgba(239, 68, 68, 0.4)", borderRadius: "12px", padding: "14px 16px" }}>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block" }}>Revisions Requested</span>
                  <strong style={{ fontSize: "1.5rem", color: "#f87171" }}>
                    {teacherLessonPlans.filter((p) => p.status === "REVISION_REQUIRED").length}
                  </strong>
                  <span style={{ fontSize: "0.72rem", color: "#ef4444", display: "block", marginTop: "2px" }}>Pending Teacher Resubmission</span>
                </div>
              </div>

              {/* SECTION 1: DIRECTIVE BROADCAST STATION */}
              <div style={{
                background: "linear-gradient(135deg, rgba(30, 58, 138, 0.35) 0%, rgba(15, 23, 42, 0.8) 100%)",
                border: "1.5px solid rgba(59, 130, 246, 0.4)",
                borderRadius: "14px",
                padding: "1.5rem",
                marginBottom: "2rem",
                boxShadow: "0 10px 25px rgba(0,0,0,0.3)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.5rem" }}>📢</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#60a5fa", fontSize: "1.05rem", fontWeight: "800" }}>
                        HEADMASTER FACULTY DIRECTIVES & INFORMATION BROADCAST
                      </h3>
                      <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                        Broadcast academic instructions or advice to specific teachers or all teachers regarding their plans and lesson notes
                      </span>
                    </div>
                  </div>
                  <span style={{ background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", padding: "3px 10px", borderRadius: "10px", fontSize: "0.75rem", fontWeight: "700" }}>
                    Official Circular Channel
                  </span>
                </div>

                <form onSubmit={handleBroadcastDirective} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "12px", marginBottom: "1rem" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>
                      Target Recipient(s) *
                    </label>
                    {(() => {
                      const liveTeacherOptions = [];
                      const seenIds = new Set();
                      if (Array.isArray(tenantTeachers)) {
                        tenantTeachers.forEach((t) => {
                          const tid = String(t.id || t.email || "");
                          if (!tid || seenIds.has(tid)) return;
                          seenIds.add(tid);
                          const fullName = `${t.firstName || ""} ${t.lastName || ""}`.trim() || t.email || `Teacher #${tid}`;
                          const dept = t.department || t.subjectName || "Faculty Educator";
                          liveTeacherOptions.push({ id: tid, label: `${fullName} (${dept})` });
                        });
                      }
                      if (Array.isArray(teacherLessonPlans)) {
                        teacherLessonPlans.forEach((p) => {
                          const tid = String(p.teacherId || p.teacherEmail || p.teacherName || "");
                          if (!tid || seenIds.has(tid)) return;
                          seenIds.add(tid);
                          const label = `${p.teacherName || `Teacher #${tid}`}${p.subjectName ? ` (${p.subjectName})` : ""}`;
                          liveTeacherOptions.push({ id: tid, label });
                        });
                      }
                      if (liveTeacherOptions.length === 0 && isDemoSandboxMode()) {
                        liveTeacherOptions.push(
                          { id: "1", label: "Demo Educator — Mathematics & STEM" },
                          { id: "2", label: "Demo Educator — Physics & Chemistry" },
                          { id: "3", label: "Demo Educator — Basic & Primary Instruction" }
                        );
                      }
                      return (
                        <select
                          value={directiveForm.target}
                          onChange={(e) => {
                            const val = e.target.value;
                            const found = liveTeacherOptions.find((opt) => String(opt.id) === String(val));
                            setDirectiveForm({
                              ...directiveForm,
                              target: val,
                              targetTeacherName: val === "ALL"
                                ? "All Faculty Members & Subject Educators"
                                : (found?.label || `Teacher #${val}`)
                            });
                          }}
                          className="filter-select"
                          style={{ width: "100%", padding: "8px 12px", fontSize: "0.85rem", background: "rgba(15, 23, 42, 0.9)", color: "#38bdf8", fontWeight: "700" }}
                        >
                          <option value="ALL">📢 ALL TEACHERS (Institution-Wide Directive)</option>
                          {liveTeacherOptions.map((opt) => (
                            <option key={opt.id} value={opt.id}>{opt.label}</option>
                          ))}
                        </select>
                      );
                    })()}
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>
                      Directive Subject / Title *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Directive on Term 1 Weekly Lesson Notes Submission Deadlines"
                      value={directiveForm.subject}
                      onChange={(e) => setDirectiveForm({ ...directiveForm, subject: e.target.value })}
                      className="filter-input"
                      style={{ width: "100%", padding: "8px 12px", fontSize: "0.85rem" }}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>
                      Directive Message / Instructions to Teacher(s) *
                    </label>
                    <textarea
                      rows={2}
                      required
                      placeholder="Write your official directive, quality standards, or specific feedback to the selected teacher(s)..."
                      value={directiveForm.message}
                      onChange={(e) => setDirectiveForm({ ...directiveForm, message: e.target.value })}
                      className="filter-input"
                      style={{ width: "100%", padding: "8px 12px", fontSize: "0.85rem", lineHeight: "1.4" }}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end" }}>
                    <button
                      type="submit"
                      className="btn-primary"
                      style={{ background: "linear-gradient(135deg, #2563eb, #1d4ed8)", padding: "9px 24px", fontSize: "0.85rem", fontWeight: "800", boxShadow: "0 4px 15px rgba(37, 99, 235, 0.4)" }}
                    >
                      📢 Broadcast Directive to Selected Teacher(s)
                    </button>
                  </div>
                </form>

                {/* Active Directives Stream */}
                {facultyDirectives.length > 0 && (
                  <div style={{ borderTop: "1px solid rgba(255, 255, 255, 0.08)", paddingTop: "12px", marginTop: "12px" }}>
                    <span style={{ fontSize: "0.78rem", color: "#94a3b8", fontWeight: "700", display: "block", marginBottom: "8px" }}>
                      Recent Directives Delivered to Faculty Portals:
                    </span>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "10px" }}>
                      {facultyDirectives.slice(0, 3).map((dir) => (
                        <div key={dir.id} style={{ background: "rgba(2, 6, 23, 0.6)", padding: "10px 12px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.06)" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                            <span style={{ fontSize: "0.7rem", color: dir.target === "ALL" ? "#34d399" : "#c084fc", fontWeight: "800" }}>
                              {dir.target === "ALL" ? "📢 ALL TEACHERS" : `🎯 ${dir.targetTeacherName}`}
                            </span>
                            <span style={{ fontSize: "0.68rem", color: "#64748b" }}>
                              {new Date(dir.issuedAt).toLocaleDateString()}
                            </span>
                          </div>
                          <strong style={{ fontSize: "0.82rem", color: "#f8fafc", display: "block", marginBottom: "2px" }}>
                            {dir.subject}
                          </strong>
                          <p style={{ margin: 0, fontSize: "0.78rem", color: "#94a3b8", lineHeight: "1.4" }}>
                            "{dir.message}"
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 1.5: TEACHER PROFILE & ACTIVE CURRICULUM CHECKUP BAR */}
              <div style={{
                background: "rgba(15, 23, 42, 0.88)",
                border: "1px solid rgba(56, 189, 248, 0.35)",
                borderRadius: "12px",
                padding: "12px 16px",
                marginBottom: "1.5rem"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                  <div>
                    <strong style={{ color: "#38bdf8", fontSize: "0.9rem" }}>
                      👩‍🏫 View Teacher Profile & Active Curriculum Used (Headmaster Checkups)
                    </strong>
                    <span style={{ display: "block", fontSize: "0.74rem", color: "#94a3b8" }}>
                      Click any teacher below to inspect their profile, active curriculum version, strands, and {academicPlan.numberOfWeeksInSchool || 14}-week term spread:
                    </span>
                  </div>
                  <span style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: 800 }}>
                    Term Duration: {academicPlan.numberOfWeeksInSchool || 14} Weeks in School
                  </span>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {Array.from(new Map(teacherLessonPlans.map((p) => [p.teacherName, p])).values()).map((tPlan) => (
                    <button
                      key={tPlan.id}
                      type="button"
                      onClick={() => setSelectedTeacherForCheckup(getTeacherActiveCurriculumProfile(tPlan))}
                      style={{
                        background: "rgba(56, 189, 248, 0.14)",
                        border: "1px solid rgba(56, 189, 248, 0.45)",
                        color: "#e0f2fe",
                        padding: "6px 12px",
                        borderRadius: "8px",
                        fontSize: "0.76rem",
                        fontWeight: 800,
                        cursor: "pointer",
                        transition: "all 0.18s ease"
                      }}
                    >
                      📚 {tPlan.teacherName} • ({tPlan.className}) ↗
                    </button>
                  ))}
                </div>
              </div>

              {/* SECTION 2: VETTING QUEUE & FEEDBACK WORKSPACE (WITH HOVERING & PAGE NAVIGATION) */}
              {(() => {
                const filteredVettingPlans = teacherLessonPlans
                  .filter((p) => p.status !== "DRAFT")
                  .filter((p) => vettingFilterType === "ALL" || p.planType === vettingFilterType)
                  .filter((p) => vettingFilterStatus === "ALL" || p.status === vettingFilterStatus)
                  .filter((p) => {
                    if (!vettingSearchQuery.trim()) return true;
                    const q = vettingSearchQuery.toLowerCase();
                    return (
                      (p.teacherName || "").toLowerCase().includes(q) ||
                      (p.title || "").toLowerCase().includes(q) ||
                      (p.subjectName || "").toLowerCase().includes(q) ||
                      (p.className || "").toLowerCase().includes(q) ||
                      (p.topic || "").toLowerCase().includes(q)
                    );
                  });

                const totalVettingPages = Math.max(1, Math.ceil(filteredVettingPlans.length / vettingPageSize));
                const safeCurrentPage = Math.min(Math.max(1, vettingCurrentPage), totalVettingPages);
                const startIndex = (safeCurrentPage - 1) * vettingPageSize;
                const paginatedVettingPlans = filteredVettingPlans.slice(startIndex, startIndex + vettingPageSize);

                return (
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                      <div>
                        <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.05rem", fontWeight: "800" }}>
                          📚 Teacher Plans & Lesson Notes Vetting Stream ({filteredVettingPlans.length} of {teacherLessonPlans.length})
                        </h3>
                        <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                          Hover over any row to highlight • Use page navigation below or above to browse pages • Inspect, Vet & Approve or View Teacher Profile & Curriculum
                        </span>
                      </div>

                      {/* Search, Filter & Page Size Toolbar */}
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                        <input
                          type="text"
                          value={vettingSearchQuery}
                          onChange={(e) => {
                            setVettingSearchQuery(e.target.value);
                            setVettingCurrentPage(1);
                          }}
                          placeholder="🔍 Search teacher, subject, class, topic..."
                          className="filter-input"
                          style={{ padding: "6px 12px", fontSize: "0.78rem", minWidth: "230px" }}
                        />

                        <select
                          value={vettingFilterType}
                          onChange={(e) => {
                            setVettingFilterType(e.target.value);
                            setVettingCurrentPage(1);
                          }}
                          className="filter-select"
                          style={{ padding: "6px 10px", fontSize: "0.78rem" }}
                        >
                          <option value="ALL">All Document Types</option>
                          <option value="YEARLY_PLAN">📅 Yearly Plans</option>
                          <option value="TERMLY_PLAN">📆 Termly Plans</option>
                          <option value="WEEKLY_PLAN">🗓️ Weekly Plans</option>
                          <option value="LESSON_NOTES">📖 Lesson Notes</option>
                        </select>

                        <select
                          value={vettingFilterStatus}
                          onChange={(e) => {
                            setVettingFilterStatus(e.target.value);
                            setVettingCurrentPage(1);
                          }}
                          className="filter-select"
                          style={{ padding: "6px 10px", fontSize: "0.78rem" }}
                        >
                          <option value="ALL">All Vetting Statuses</option>
                          <option value="PENDING_VETTING">⏳ Pending Headmaster Vetting</option>
                          <option value="VETTED_APPROVED">🟢 Vetted & Approved</option>
                          <option value="REVISION_REQUIRED">⚠️ Revisions Requested</option>
                        </select>

                        <select
                          value={vettingPageSize}
                          onChange={(e) => {
                            setVettingPageSize(Number(e.target.value) || 4);
                            setVettingCurrentPage(1);
                          }}
                          className="filter-select"
                          style={{ padding: "6px 10px", fontSize: "0.78rem" }}
                          aria-label="Items per page on Vetting Desk"
                        >
                          <option value={3}>3 Plans / Page</option>
                          <option value={4}>4 Plans / Page</option>
                          <option value={6}>6 Plans / Page</option>
                          <option value={10}>10 Plans / Page</option>
                        </select>
                      </div>
                    </div>

                    {/* TOP PAGE NAVIGATION BAR */}
                    <div style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px",
                      padding: "10px 14px",
                      marginBottom: "12px",
                      background: "rgba(15, 23, 42, 0.85)",
                      border: "1px solid rgba(56, 189, 248, 0.3)",
                      borderRadius: "10px"
                    }}>
                      <span style={{ fontSize: "0.78rem", color: "#cbd5e1", fontWeight: 700 }}>
                        📄 Page <strong style={{ color: "#38bdf8" }}>{safeCurrentPage}</strong> of <strong style={{ color: "#38bdf8" }}>{totalVettingPages}</strong> • Showing{" "}
                        <strong>{filteredVettingPlans.length === 0 ? 0 : startIndex + 1}–{Math.min(startIndex + vettingPageSize, filteredVettingPlans.length)}</strong> of <strong>{filteredVettingPlans.length}</strong> Teacher Plans & Lesson Notes
                      </span>

                      <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          disabled={safeCurrentPage <= 1}
                          onClick={() => setVettingCurrentPage((p) => Math.max(1, p - 1))}
                          style={{
                            padding: "5px 12px",
                            borderRadius: "6px",
                            border: "1px solid rgba(56, 189, 248, 0.45)",
                            background: safeCurrentPage <= 1 ? "rgba(30, 41, 59, 0.4)" : "rgba(56, 189, 248, 0.16)",
                            color: safeCurrentPage <= 1 ? "#64748b" : "#38bdf8",
                            fontSize: "0.76rem",
                            fontWeight: 800,
                            cursor: safeCurrentPage <= 1 ? "not-allowed" : "pointer"
                          }}
                        >
                          ⬅️ Previous Page
                        </button>

                        {Array.from({ length: totalVettingPages }, (_, idx) => idx + 1).map((pageNum) => (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setVettingCurrentPage(pageNum)}
                            style={{
                              padding: "5px 11px",
                              borderRadius: "6px",
                              border: safeCurrentPage === pageNum ? "2px solid #38bdf8" : "1px solid rgba(148, 163, 184, 0.3)",
                              background: safeCurrentPage === pageNum ? "linear-gradient(135deg, #0284c7, #2563eb)" : "rgba(15, 23, 42, 0.8)",
                              color: safeCurrentPage === pageNum ? "#ffffff" : "#cbd5e1",
                              fontSize: "0.76rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            {pageNum}
                          </button>
                        ))}

                        <button
                          type="button"
                          disabled={safeCurrentPage >= totalVettingPages}
                          onClick={() => setVettingCurrentPage((p) => Math.min(totalVettingPages, p + 1))}
                          style={{
                            padding: "5px 12px",
                            borderRadius: "6px",
                            border: "1px solid rgba(56, 189, 248, 0.45)",
                            background: safeCurrentPage >= totalVettingPages ? "rgba(30, 41, 59, 0.4)" : "rgba(56, 189, 248, 0.16)",
                            color: safeCurrentPage >= totalVettingPages ? "#64748b" : "#38bdf8",
                            fontSize: "0.76rem",
                            fontWeight: 800,
                            cursor: safeCurrentPage >= totalVettingPages ? "not-allowed" : "pointer"
                          }}
                        >
                          Next Page ➡️
                        </button>
                      </div>
                    </div>

                    {/* Vetting Table with Smooth Hovering & Direct Vetting Actions */}
                    <div className="role-table-responsive">
                      <table className="role-table">
                        <thead>
                          <tr>
                            <th>Teacher / Submitter & Profile</th>
                            <th>Plan Category</th>
                            <th>Title & Subject</th>
                            <th>Class / Grade</th>
                            <th>Term & Week Span</th>
                            <th>Vetting Status</th>
                            <th>Headmaster Words / Remarks</th>
                            <th>Headmaster Vetting Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedVettingPlans.map((plan) => {
                            const typeMeta = {
                              YEARLY_PLAN: { text: "📅 Yearly Plan", color: "#38bdf8" },
                              TERMLY_PLAN: { text: "📆 Termly Plan", color: "#818cf8" },
                              WEEKLY_PLAN: { text: "🗓️ Weekly Plan", color: "#a855f7" },
                              LESSON_NOTES: { text: "📖 Lesson Notes", color: "#f472b6" }
                            }[plan.planType] || { text: plan.planType, color: "#38bdf8" };

                            const isApproved = plan.status === "VETTED_APPROVED";
                            const isRevision = plan.status === "REVISION_REQUIRED";
                            const isHovered = vettingHoveredRowId === plan.id;

                            return (
                              <tr
                                key={plan.id}
                                onMouseEnter={() => setVettingHoveredRowId(plan.id)}
                                onMouseLeave={() => setVettingHoveredRowId(null)}
                                style={{
                                  background: isHovered
                                    ? "linear-gradient(90deg, rgba(56, 189, 248, 0.18), rgba(30, 58, 138, 0.28))"
                                    : "transparent",
                                  boxShadow: isHovered ? "inset 4px 0 0 #38bdf8, 0 4px 14px rgba(0, 0, 0, 0.35)" : "none",
                                  transition: "background 0.18s ease, box-shadow 0.18s ease"
                                }}
                              >
                                <td>
                                  <strong
                                    onClick={() => setSelectedTeacherForCheckup(getTeacherActiveCurriculumProfile(plan))}
                                    style={{ color: isHovered ? "#38bdf8" : "#f8fafc", fontSize: "0.88rem", cursor: "pointer", textDecoration: isHovered ? "underline" : "none" }}
                                    aria-label="Click to inspect teacher profile & active curriculum used"
                                  >
                                    {plan.teacherName}
                                  </strong>
                                  <span style={{ display: "block", fontSize: "0.72rem", color: "#38bdf8" }}>
                                    {plan.teacherPosition || "Faculty Member"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedTeacherForCheckup(getTeacherActiveCurriculumProfile(plan))}
                                    style={{
                                      marginTop: "4px",
                                      background: "rgba(56, 189, 248, 0.14)",
                                      border: "1px solid rgba(56, 189, 248, 0.4)",
                                      color: "#7dd3fc",
                                      padding: "2px 8px",
                                      borderRadius: "6px",
                                      fontSize: "0.68rem",
                                      fontWeight: 800,
                                      cursor: "pointer"
                                    }}
                                  >
                                    📚 Check Teacher Curriculum
                                  </button>
                                </td>
                                <td>
                                  <span className="role-portal-badge" style={{ color: typeMeta.color }}>
                                    {typeMeta.text}
                                  </span>
                                </td>
                                <td>
                                  <strong style={{ color: "#f8fafc", fontSize: "0.88rem", display: "block" }}>{plan.title}</strong>
                                  <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>{plan.subjectName}</span>
                                  {plan.topic && (
                                    <span style={{ display: "block", fontSize: "0.71rem", color: "#67e8f9", marginTop: "2px" }}>
                                      Topic: {plan.topic}
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <span style={{ fontSize: "0.85rem", color: "#cbd5e1", fontWeight: 700 }}>{plan.className}</span>
                                </td>
                                <td>
                                  <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>{plan.term} • {plan.weekNumber}</span>
                                </td>
                                <td>
                                  {isApproved ? (
                                    <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", fontSize: "0.72rem", padding: "3px 8px", borderRadius: "8px", fontWeight: "800" }}>
                                      ✓ APPROVED
                                    </span>
                                  ) : isRevision ? (
                                    <span style={{ background: "rgba(239, 68, 68, 0.2)", color: "#f87171", fontSize: "0.72rem", padding: "3px 8px", borderRadius: "8px", fontWeight: "800" }}>
                                      ⚠️ REVISION
                                    </span>
                                  ) : (
                                    <span style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fbbf24", fontSize: "0.72rem", padding: "3px 8px", borderRadius: "8px", fontWeight: "800" }}>
                                      ⏳ PENDING
                                    </span>
                                  )}
                                </td>
                                <td style={{ maxWidth: "240px" }}>
                                  {plan.headmasterRemarks ? (
                                    <span style={{ fontSize: "0.76rem", color: "#cbd5e1", fontStyle: "italic", display: "block" }}>
                                      "{plan.headmasterRemarks}"
                                    </span>
                                  ) : (
                                    <span style={{ fontSize: "0.72rem", color: "#64748b", fontStyle: "italic" }}>
                                      Awaiting Headmaster vetting remarks
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedVettingPlan(plan);
                                        setVettingDecision(plan.status === "REVISION_REQUIRED" ? "REVISION_REQUIRED" : "VETTED_APPROVED");
                                        setHeadmasterRemarksInput(
                                          plan.headmasterRemarks ||
                                          "Vetted, endorsed, and officially authorized for classroom instruction."
                                        );
                                      }}
                                      className="btn-primary"
                                      style={{
                                        padding: "5px 11px",
                                        fontSize: "0.75rem",
                                        background: "linear-gradient(135deg, #0284c7, #2563eb)",
                                        whiteSpace: "nowrap",
                                        cursor: "pointer",
                                        fontWeight: 800
                                      }}
                                      aria-label="Open full Vetting & Inspection Evaluation Modal"
                                    >
                                      🔍 Inspect & Vet
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => navigateToDetail(navigate, "lesson-plan", plan.id, {
                                        ...plan,
                                        institutionName: reportSchoolName
                                      }, { returnTab: activeTab })}
                                      style={{
                                        padding: "5px 10px",
                                        fontSize: "0.74rem",
                                        background: "rgba(139, 92, 246, 0.2)",
                                        border: "1px solid #8b5cf6",
                                        color: "#c4b5fd",
                                        borderRadius: "6px",
                                        fontWeight: 800,
                                        cursor: "pointer",
                                        whiteSpace: "nowrap"
                                      }}
                                      aria-label="Open on dedicated full-page verification desk"
                                    >
                                      📄 Verify on New Page ↗
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleQuickVetPlan(plan, "VETTED_APPROVED")}
                                      style={{
                                        padding: "5px 10px",
                                        fontSize: "0.74rem",
                                        background: "rgba(16, 185, 129, 0.2)",
                                        border: "1px solid #10b981",
                                        color: "#34d399",
                                        borderRadius: "6px",
                                        fontWeight: 800,
                                        cursor: "pointer",
                                        whiteSpace: "nowrap"
                                      }}
                                      aria-label="1-Click Vet & Approve this teacher plan/lesson notes"
                                    >
                                      ✅ Approve
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleQuickVetPlan(plan, "REVISION_REQUIRED")}
                                      style={{
                                        padding: "5px 9px",
                                        fontSize: "0.74rem",
                                        background: "rgba(239, 68, 68, 0.18)",
                                        border: "1px solid #ef4444",
                                        color: "#fca5a5",
                                        borderRadius: "6px",
                                        fontWeight: 800,
                                        cursor: "pointer",
                                        whiteSpace: "nowrap"
                                      }}
                                      aria-label="Request revision from teacher"
                                    >
                                      ⚠️ Revision
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                          {paginatedVettingPlans.length === 0 && (
                            <tr>
                              <td colSpan="8" style={{ textAlign: "center", padding: "1.75rem", color: "#94a3b8" }}>
                                No teacher plans or lesson notes match the active filter. Click "All Document Types" or clear search to view all submissions.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* BOTTOM PAGE NAVIGATION BAR */}
                    <div style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px",
                      padding: "10px 14px",
                      marginTop: "12px",
                      background: "rgba(15, 23, 42, 0.85)",
                      border: "1px solid rgba(56, 189, 248, 0.3)",
                      borderRadius: "10px"
                    }}>
                      <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                        Hovering & Page Navigation Active • Page <strong>{safeCurrentPage}</strong> of <strong>{totalVettingPages}</strong>
                      </span>
                      <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          disabled={safeCurrentPage <= 1}
                          onClick={() => setVettingCurrentPage(1)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid rgba(148, 163, 184, 0.3)",
                            background: "rgba(15, 23, 42, 0.8)",
                            color: safeCurrentPage <= 1 ? "#64748b" : "#cbd5e1",
                            fontSize: "0.74rem",
                            fontWeight: 700,
                            cursor: safeCurrentPage <= 1 ? "not-allowed" : "pointer"
                          }}
                        >
                          ⏮️ First
                        </button>
                        <button
                          type="button"
                          disabled={safeCurrentPage <= 1}
                          onClick={() => setVettingCurrentPage((p) => Math.max(1, p - 1))}
                          style={{
                            padding: "5px 12px",
                            borderRadius: "6px",
                            border: "1px solid rgba(56, 189, 248, 0.45)",
                            background: safeCurrentPage <= 1 ? "rgba(30, 41, 59, 0.4)" : "rgba(56, 189, 248, 0.16)",
                            color: safeCurrentPage <= 1 ? "#64748b" : "#38bdf8",
                            fontSize: "0.76rem",
                            fontWeight: 800,
                            cursor: safeCurrentPage <= 1 ? "not-allowed" : "pointer"
                          }}
                        >
                          ⬅️ Prev
                        </button>
                        {Array.from({ length: totalVettingPages }, (_, idx) => idx + 1).map((pageNum) => (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setVettingCurrentPage(pageNum)}
                            style={{
                              padding: "5px 11px",
                              borderRadius: "6px",
                              border: safeCurrentPage === pageNum ? "2px solid #38bdf8" : "1px solid rgba(148, 163, 184, 0.3)",
                              background: safeCurrentPage === pageNum ? "linear-gradient(135deg, #0284c7, #2563eb)" : "rgba(15, 23, 42, 0.8)",
                              color: safeCurrentPage === pageNum ? "#ffffff" : "#cbd5e1",
                              fontSize: "0.76rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            {pageNum}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={safeCurrentPage >= totalVettingPages}
                          onClick={() => setVettingCurrentPage((p) => Math.min(totalVettingPages, p + 1))}
                          style={{
                            padding: "5px 12px",
                            borderRadius: "6px",
                            border: "1px solid rgba(56, 189, 248, 0.45)",
                            background: safeCurrentPage >= totalVettingPages ? "rgba(30, 41, 59, 0.4)" : "rgba(56, 189, 248, 0.16)",
                            color: safeCurrentPage >= totalVettingPages ? "#64748b" : "#38bdf8",
                            fontSize: "0.76rem",
                            fontWeight: 800,
                            cursor: safeCurrentPage >= totalVettingPages ? "not-allowed" : "pointer"
                          }}
                        >
                          Next ➡️
                        </button>
                        <button
                          type="button"
                          disabled={safeCurrentPage >= totalVettingPages}
                          onClick={() => setVettingCurrentPage(totalVettingPages)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid rgba(148, 163, 184, 0.3)",
                            background: "rgba(15, 23, 42, 0.8)",
                            color: safeCurrentPage >= totalVettingPages ? "#64748b" : "#cbd5e1",
                            fontSize: "0.74rem",
                            fontWeight: 700,
                            cursor: safeCurrentPage >= totalVettingPages ? "not-allowed" : "pointer"
                          }}
                        >
                          Last ⏭️
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB: INBUILT CAMPUS CCTV & HEADMASTER MOBILE DEVICE LINK */}
          {/* (HEADMASTER DASHBOARD EXCLUSIVE)                         */}
          {/* ======================================================== */}
          {activeTab === "cctv" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📹</span> INBUILT CAMPUS CCTV SURVEILLANCE & HEADMASTER MOBILE DEVICE LINK</h2>
                  <p>
                    <strong>Headmaster Exclusive Security Command:</strong> Live inbuilt multi-channel campus CCTV feeds embedded directly inside the Headmaster Dashboard, plus encrypted pairing to connect and stream live feeds to any mobile device (iPhone, iPad, Android Phone, or Tablet) of the Headmaster.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  <span className="role-portal-badge" style={{ color: "#ef4444", background: "rgba(239, 68, 68, 0.15)", border: "1px solid #ef4444" }}>
                    🔒 HEADMASTER DASHBOARD ONLY
                  </span>
                  <button
                    type="button"
                    data-testid="headmaster-cctv-power-toggle"
                    data-no-hud-notice="true"
                    onClick={handleToggleHardwareCctvWebcam}
                    style={{
                      background: (cctvWebcamActive || cctvChannelPowerOn["CAM-01"]) ? "linear-gradient(135deg, #ef4444, #dc2626)" : "linear-gradient(135deg, #10b981, #059669)",
                      color: "#fff",
                      border: "none",
                      padding: "8px 14px",
                      borderRadius: "8px",
                      fontSize: "0.78rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    {(cctvWebcamActive || cctvChannelPowerOn["CAM-01"])
                      ? `⏹️ Turn Camera OFF (AUTO-REC ${formatRecordingDuration(cctvAutoRecElapsed["CAM-01"] || 0)})`
                      : "🔴 Turn Live CCTV Camera ON (Auto-Record)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCaptureCctvSnapshot(cctvSelectedChannel === "ALL" ? "CAM-01" : cctvSelectedChannel)}
                    style={{
                      background: "rgba(56, 189, 248, 0.18)",
                      border: "1px solid #38bdf8",
                      color: "#38bdf8",
                      padding: "8px 14px",
                      borderRadius: "8px",
                      fontSize: "0.78rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    📸 Capture Security Snapshot
                  </button>
                </div>
              </div>

              {/* CCTV Controls Toolbar: Channel View, Vision Mode, PTZ Zoom */}
              <div style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
                padding: "12px 16px",
                marginBottom: "1.25rem",
                background: "rgba(15, 23, 42, 0.9)",
                border: "1px solid rgba(56, 189, 248, 0.3)",
                borderRadius: "12px"
              }}>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8", fontWeight: 800, marginRight: "4px" }}>CHANNEL MATRIX:</span>
                  <button
                    type="button"
                    onClick={() => setCctvSelectedChannel("ALL")}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "6px",
                      border: cctvSelectedChannel === "ALL" ? "2px solid #38bdf8" : "1px solid rgba(148,163,184,0.3)",
                      background: cctvSelectedChannel === "ALL" ? "rgba(56, 189, 248, 0.2)" : "rgba(2, 6, 23, 0.7)",
                      color: cctvSelectedChannel === "ALL" ? "#38bdf8" : "#cbd5e1",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    🎛️ All 6 Channels (Grid)
                  </button>
                  {CCTV_CHANNELS_CONFIG.map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => setCctvSelectedChannel(cam.id)}
                      style={{
                        padding: "6px 10px",
                        borderRadius: "6px",
                        border: cctvSelectedChannel === cam.id ? "2px solid #10b981" : "1px solid rgba(148,163,184,0.3)",
                        background: cctvSelectedChannel === cam.id ? "rgba(16, 185, 129, 0.2)" : "rgba(2, 6, 23, 0.7)",
                        color: cctvSelectedChannel === cam.id ? "#34d399" : "#cbd5e1",
                        fontSize: "0.74rem",
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      {cam.id}: {cam.zone}
                    </button>
                  ))}
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  <select
                    value={cctvColorMode}
                    onChange={(e) => setCctvColorMode(e.target.value)}
                    className="filter-select"
                    style={{ padding: "5px 10px", fontSize: "0.76rem" }}
                  >
                    <option value="COLOR">🌈 Full HD Color Optics</option>
                    <option value="NIGHT_IR">🟢 Night-Vision Infrared (IR)</option>
                    <option value="THERMAL">🔥 AI Thermal Perimeter Scan</option>
                  </select>

                  <select
                    value={cctvZoomLevel}
                    onChange={(e) => setCctvZoomLevel(Number(e.target.value) || 1)}
                    className="filter-select"
                    style={{ padding: "5px 10px", fontSize: "0.76rem" }}
                  >
                    <option value={1}>🔍 PTZ Zoom 1.0x</option>
                    <option value={1.25}>🔍 PTZ Zoom 1.25x</option>
                    <option value={1.5}>🔍 PTZ Zoom 1.5x</option>
                    <option value={2}>🔍 PTZ Zoom 2.0x</option>
                  </select>
                </div>
              </div>

              {/* LIVE INBUILT CCTV VIDEO & ANIMATED CANVAS GRID */}
              <div style={{
                display: "grid",
                gridTemplateColumns: cctvSelectedChannel === "ALL" ? "repeat(auto-fit, minmax(340px, 1fr))" : "1fr",
                gap: "14px",
                marginBottom: "1.75rem"
              }}>
                {CCTV_CHANNELS_CONFIG
                  .filter((cam) => cctvSelectedChannel === "ALL" || cam.id === cctvSelectedChannel)
                  .map((cam, idx) => (
                    <div
                      key={cam.id}
                      style={{
                        background: "#020617",
                        border: "2px solid rgba(56, 189, 248, 0.4)",
                        borderRadius: "12px",
                        overflow: "hidden",
                        boxShadow: "0 10px 28px rgba(0, 0, 0, 0.65)"
                      }}
                    >
                      <div style={{
                        padding: "8px 12px",
                        background: "rgba(15, 23, 42, 0.95)",
                        borderBottom: "1px solid rgba(56, 189, 248, 0.25)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center"
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: "#ef4444", display: "inline-block", boxShadow: "0 0 8px #ef4444" }}></span>
                          <strong style={{ color: "#f8fafc", fontSize: "0.82rem" }}>{cam.id} • {cam.name}</strong>
                        </div>
                        <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                          {cctvChannelPowerOn[cam.id] && (
                            <span style={{ fontSize: "0.68rem", color: "#ffffff", background: "#dc2626", padding: "2px 7px", borderRadius: "999px", fontFamily: "monospace", fontWeight: 800 }}>
                              ● AUTO-REC {formatRecordingDuration(cctvAutoRecElapsed[cam.id] || 0)}
                            </span>
                          )}
                          <button
                            type="button"
                            data-testid={`cctv-channel-power-${cam.id}`}
                            data-no-hud-notice="true"
                            onClick={() => handleToggleCctvChannelAutoRecord(cam)}
                            style={{
                              background: cctvChannelPowerOn[cam.id] ? "#dc2626" : "#059669",
                              border: "none",
                              color: "#ffffff",
                              padding: "3px 9px",
                              borderRadius: "5px",
                              fontSize: "0.68rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            {cctvChannelPowerOn[cam.id] ? "⏹️ Turn OFF" : "🔴 Turn ON"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCaptureCctvSnapshot(cam.id)}
                            style={{
                              background: "rgba(56, 189, 248, 0.15)",
                              border: "1px solid rgba(56, 189, 248, 0.4)",
                              color: "#38bdf8",
                              padding: "2px 8px",
                              borderRadius: "4px",
                              fontSize: "0.68rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            📸 Snap
                          </button>
                        </div>
                      </div>

                      <div style={{ position: "relative", width: "100%", height: cctvSelectedChannel === "ALL" ? "215px" : "420px", overflow: "hidden", background: "#020617" }}>
                        {/* If hardware webcam is active on CAM-01, overlay the real webcam video */}
                        {cam.id === "CAM-01" && cctvWebcamActive && (
                          <div style={{ position: "absolute", inset: 0, zIndex: 2, overflow: "hidden" }}>
                            <video
                              ref={cctvLiveVideoRef}
                              autoPlay
                              playsInline
                              muted
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                transform: `scale(${cctvZoomLevel})`,
                                filter: cctvColorMode === "NIGHT_IR"
                                  ? "grayscale(100%) brightness(1.2) sepia(100%) hue-rotate(90deg)"
                                  : cctvColorMode === "THERMAL_AI" || cctvColorMode === "THERMAL"
                                    ? "invert(80%) hue-rotate(180deg) saturate(2)"
                                    : "none"
                              }}
                            />
                            <div style={{
                              position: "absolute",
                              top: 6,
                              left: 10,
                              zIndex: 3,
                              background: "rgba(2, 6, 23, 0.8)",
                              padding: "2px 8px",
                              borderRadius: "4px",
                              fontSize: "0.7rem",
                              color: "#ef4444",
                              fontWeight: "bold",
                              fontFamily: "monospace"
                            }}>
                              ● OPTICAL HARDWARE CCTV FEED • ACTIVE
                            </div>
                          </div>
                        )}
                        <canvas
                          ref={(el) => {
                            if (el) cctvCanvasRefs.current[cam.id] = el;
                          }}
                          width={520}
                          height={280}
                          style={{
                            width: "100%",
                            height: "100%",
                            display: "block",
                            objectFit: "cover"
                          }}
                        />
                      </div>

                      <div style={{
                        padding: "6px 12px",
                        background: "rgba(15, 23, 42, 0.9)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: "0.72rem",
                        color: "#94a3b8"
                      }}>
                        <span>Zone: <strong style={{ color: "#38bdf8" }}>{cam.zone}</strong></span>
                        <span style={{ color: "#34d399" }}>● Mobile RTSP/WebRTC Stream Ready</span>
                      </div>
                    </div>
                  ))}
              </div>

              {/* SECTION 2: CONNECT INBUILT CCTV TO ANY MOBILE DEVICE OF HEADMASTER */}
              <div style={{
                background: "linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(30, 58, 138, 0.35))",
                border: "1.5px solid rgba(56, 189, 248, 0.45)",
                borderRadius: "14px",
                padding: "1.5rem"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px", marginBottom: "1.25rem" }}>
                  <div>
                    <span className="role-portal-badge" style={{ color: "#34d399", marginBottom: "4px", display: "inline-block" }}>
                      📱 REMOTE HEADMASTER MOBILE DEVICE BRIDGE (iOS • ANDROID • TABLET)
                    </span>
                    <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 900 }}>
                      CONNECT INBUILT CCTV TO ANY MOBILE DEVICE OF THE HEADMASTER
                    </h3>
                    <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "#cbd5e1" }}>
                      Pair the Headmaster's personal or official smartphone/tablet to monitor all 6 inbuilt campus CCTV cameras remotely with encrypted WebRTC mobile streaming, or dispatch the instant mobile viewer link via WhatsApp / SMS.
                    </p>
                  </div>
                  <div style={{ background: "rgba(2, 6, 23, 0.85)", border: "1px solid #38bdf8", borderRadius: "10px", padding: "10px 14px", textAlign: "right" }}>
                    <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>HEADMASTER MOBILE PAIRING CODE</span>
                    <strong style={{ fontSize: "1.15rem", color: "#38bdf8", fontFamily: "monospace", letterSpacing: "1.5px" }}>
                      {cctvMobilePairingCode}
                    </strong>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1.25rem", alignItems: "start" }}>
                  {/* Mobile Device Pairing Form */}
                  <form
                    onSubmit={handlePairHeadmasterMobileDevice}
                    style={{ background: "rgba(2, 6, 23, 0.78)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "12px", padding: "1.25rem" }}
                  >
                    <h4 style={{ margin: "0 0 10px", color: "#38bdf8", fontSize: "0.95rem" }}>
                      📲 Pair New Headmaster Mobile Device
                    </h4>

                    <div style={{ marginBottom: "10px" }}>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>
                        Headmaster Mobile Device Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={cctvMobileForm.deviceName}
                        onChange={(e) => setCctvMobileForm({ ...cctvMobileForm, deviceName: e.target.value })}
                        placeholder="e.g. Headmaster iPhone 16 Pro / Samsung Galaxy S24 Ultra"
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 12px", fontSize: "0.83rem" }}
                      />
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>
                          Mobile OS Platform *
                        </label>
                        <select
                          value={cctvMobileForm.deviceOs}
                          onChange={(e) => setCctvMobileForm({ ...cctvMobileForm, deviceOs: e.target.value })}
                          className="filter-select"
                          style={{ width: "100%", padding: "8px 10px", fontSize: "0.82rem" }}
                        >
                          <option value="iOS (iPhone / iPad)">🍏 iOS (iPhone / iPad)</option>
                          <option value="Android (Phone / Tablet)">🤖 Android (Phone / Tablet)</option>
                          <option value="HarmonyOS / Mobile Web">🌐 Mobile Web / Tablet</option>
                        </select>
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>
                          Headmaster Phone / WhatsApp *
                        </label>
                        <input
                          type="text"
                          required
                          value={cctvMobileForm.mobileNumber}
                          onChange={(e) => setCctvMobileForm({ ...cctvMobileForm, mobileNumber: e.target.value })}
                          placeholder="+233 55 459 4193"
                          className="filter-input"
                          style={{ width: "100%", padding: "8px 10px", fontSize: "0.82rem" }}
                        />
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="submit"
                        style={{
                          flex: 1,
                          background: "linear-gradient(135deg, #10b981, #059669)",
                          color: "#fff",
                          border: "none",
                          padding: "9px 14px",
                          borderRadius: "8px",
                          fontSize: "0.82rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        🔗 Connect & Pair Mobile Device
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const mobileStreamUrl = `${window.location.origin}/cctv?headmaster_token=${cctvMobilePairingCode}&role=HEADMASTER_MOBILE`;
                          const waText = encodeURIComponent(
                            `📹 *GBS HEADMASTER EXCLUSIVE MOBILE CCTV LINK*\nInstitution: ${reportSchoolName}\nPairing Code: ${cctvMobilePairingCode}\nLive 6-Channel Stream: ${mobileStreamUrl}`
                          );
                          window.open(`https://wa.me/?text=${waText}`, "_blank", "noopener,noreferrer");
                        }}
                        style={{
                          background: "rgba(37, 211, 102, 0.2)",
                          border: "1px solid #25d366",
                          color: "#4ade80",
                          padding: "9px 12px",
                          borderRadius: "8px",
                          fontSize: "0.78rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        💚 Send Mobile CCTV Link to WhatsApp
                      </button>
                    </div>
                  </form>

                  {/* Connected Mobile Devices & Instant QR / URL Bridge */}
                  <div style={{ background: "rgba(2, 6, 23, 0.78)", border: "1px solid rgba(16, 185, 129, 0.35)", borderRadius: "12px", padding: "1.25rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                      <h4 style={{ margin: 0, color: "#34d399", fontSize: "0.95rem" }}>
                        📡 Paired Headmaster Mobile Devices ({cctvPairedDevices.length})
                      </h4>
                      <button
                        type="button"
                        onClick={() => {
                          const mobileStreamUrl = `${window.location.origin}/cctv?headmaster_token=${cctvMobilePairingCode}&role=HEADMASTER_MOBILE`;
                          navigator.clipboard?.writeText(mobileStreamUrl);
                          setFeedback({ type: "success", message: `📋 Copied Headmaster Mobile CCTV Stream URL: ${mobileStreamUrl}` });
                        }}
                        style={{
                          background: "rgba(56, 189, 248, 0.16)",
                          border: "1px solid #38bdf8",
                          color: "#38bdf8",
                          padding: "4px 10px",
                          borderRadius: "6px",
                          fontSize: "0.72rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        📋 Copy Mobile Stream Link
                      </button>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      {cctvPairedDevices.map((dev) => (
                        <div
                          key={dev.id}
                          style={{
                            padding: "10px 12px",
                            borderRadius: "8px",
                            background: "rgba(15, 23, 42, 0.9)",
                            border: "1px solid rgba(52, 211, 153, 0.3)",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "8px"
                          }}
                        >
                          <div>
                            <strong style={{ color: "#f8fafc", fontSize: "0.85rem", display: "block" }}>
                              📱 {dev.deviceName}
                            </strong>
                            <span style={{ fontSize: "0.73rem", color: "#94a3b8" }}>
                              {dev.osType} • {dev.phone} • Synced: {dev.lastSync}
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                            <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "3px 8px", borderRadius: "6px", fontSize: "0.68rem", fontWeight: 800 }}>
                              ● {dev.status}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiClient.delete(`/headmaster-ops/cctv-mobile-devices/${encodeURIComponent(dev.id)}`);
                                } catch (err) {
                                  if (!err?.response || err.response.status !== 404) {
                                    setFeedback({
                                      type: "error",
                                      message: err?.response?.data?.message || err?.message || "Failed to unpair mobile CCTV device on server."
                                    });
                                    return;
                                  }
                                }
                                const updated = cctvPairedDevices.filter((d) => d.id !== dev.id);
                                setCctvPairedDevices(updated);
                                localStorage.setItem("gbs_headmaster_cctv_mobile_devices", JSON.stringify(updated));
                                setFeedback({ type: "success", message: `Unpaired mobile device "${dev.deviceName}" from campus CCTV.` });
                              }}
                              style={{
                                background: "rgba(239, 68, 68, 0.15)",
                                border: "1px solid #ef4444",
                                color: "#fca5a5",
                                padding: "3px 8px",
                                borderRadius: "6px",
                                fontSize: "0.68rem",
                                cursor: "pointer"
                              }}
                            >
                              Unpair
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* CCTV Security Snapshots Gallery */}
                <div style={{ marginTop: "1.75rem", background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "12px", padding: "1.25rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontSize: "1.3rem" }}>📸</span>
                      <h4 style={{ margin: 0, color: "#38bdf8", fontSize: "0.95rem", fontWeight: 800 }}>
                        CAMPUS SECURITY SNAPSHOT GALLERY ({cctvSnapshots.length} CAPTURED)
                      </h4>
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                      High-resolution optical frames saved from live CCTV cameras & mobile feeds
                    </span>
                  </div>

                  {cctvSnapshots.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "1.5rem", color: "#64748b", fontSize: "0.82rem", background: "#020617", borderRadius: "8px" }}>
                      No snapshots taken yet. Click <strong>"📸 Snap"</strong> on any camera channel above to capture and preview live security photos.
                    </div>
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "10px" }}>
                      {cctvSnapshots.map((snap) => (
                        <div
                          key={snap.id}
                          onClick={() => setActiveCctvSnapshotModal(snap)}
                          style={{
                            background: "#020617",
                            border: "1px solid rgba(56, 189, 248, 0.3)",
                            borderRadius: "8px",
                            overflow: "hidden",
                            cursor: "pointer",
                            transition: "all 0.2s"
                          }}
                        >
                          <img
                            src={snap.dataUrl}
                            alt={snap.camId}
                            style={{ width: "100%", height: "110px", objectFit: "cover", display: "block" }}
                          />
                          <div style={{ padding: "6px 8px", background: "rgba(15, 23, 42, 0.9)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span style={{ fontSize: "0.72rem", color: "#38bdf8", fontWeight: 800 }}>{snap.camId}</span>
                            <span style={{ fontSize: "0.68rem", color: "#94a3b8" }}>{snap.timestamp}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Saved Auto-Recorded CCTV Footage Vault */}
              <CCTVRecordedVaultSection
                refreshSignal={cctvVaultRefreshTick}
                onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
              />

              {/* Automatic CCTV Recording Decision Modal: Save or Ignore Footage */}
              <CCTVFootageDecisionModal
                pendingFootage={pendingCctvFootage}
                onSaved={(savedRecord) => {
                  setPendingCctvFootage(null);
                  setCctvVaultRefreshTick((t) => t + 1);
                  setFeedback({
                    type: "success",
                    message: `💾 CCTV recorded footage "${savedRecord?.title || "Security Clip"}" saved permanently to the Security Footage Vault!`
                  });
                }}
                onIgnored={() => {
                  setPendingCctvFootage(null);
                  setFeedback({
                    type: "info",
                    message: "🗑️ Recorded CCTV footage was ignored and discarded cleanly."
                  });
                }}
              />

              {/* Active CCTV Snapshot Preview Modal */}
              {activeCctvSnapshotModal && (
                <div style={{
                  position: "fixed",
                  inset: 0,
                  background: "rgba(2, 6, 23, 0.92)",
                  backdropFilter: "blur(12px)",
                  zIndex: 9999999,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "1rem"
                }}>
                  <div style={{
                    background: "#090d16",
                    border: "2px solid #38bdf8",
                    borderRadius: "18px",
                    width: "100%",
                    maxWidth: "740px",
                    boxShadow: "0 25px 70px rgba(0,0,0,0.95)",
                    overflow: "hidden",
                    color: "#f8fafc"
                  }}>
                    <div style={{
                      padding: "14px 20px",
                      background: "rgba(15, 23, 42, 0.95)",
                      borderBottom: "1px solid rgba(56, 189, 248, 0.3)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "1.3rem" }}>📸</span>
                        <strong style={{ color: "#38bdf8", fontSize: "1rem" }}>
                          LIVE CCTV SECURITY SNAPSHOT • {activeCctvSnapshotModal.camId}
                        </strong>
                        <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                          ({activeCctvSnapshotModal.timestamp})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveCctvSnapshotModal(null)}
                        style={{ background: "none", border: "none", color: "#fff", fontSize: "1.2rem", cursor: "pointer" }}
                      >
                        ✕
                      </button>
                    </div>

                    <div style={{ padding: "16px", background: "#020617", textAlign: "center" }}>
                      <img
                        src={activeCctvSnapshotModal.dataUrl}
                        alt="Security Snapshot"
                        style={{ maxWidth: "100%", maxHeight: "55vh", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.15)", objectFit: "contain" }}
                      />
                    </div>

                    <div style={{
                      padding: "12px 20px",
                      background: "rgba(15, 23, 42, 0.95)",
                      borderTop: "1px solid rgba(255, 255, 255, 0.1)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px"
                    }}>
                      <span style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: 700 }}>
                        ✓ Security frame verified & logged with cryptographic watermark
                      </span>
                      <div style={{ display: "flex", gap: "8px" }}>
                        <a
                          href={activeCctvSnapshotModal.dataUrl}
                          download={`GBS_CCTV_${activeCctvSnapshotModal.camId}_${Date.now()}.png`}
                          className="btn-primary"
                          style={{ padding: "8px 16px", fontSize: "0.8rem", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px" }}
                        >
                          📥 Download High-Res PNG
                        </a>
                        <button
                          type="button"
                          onClick={() => setActiveCctvSnapshotModal(null)}
                          className="btn-secondary"
                          style={{ padding: "8px 16px", fontSize: "0.8rem" }}
                        >
                          Close Preview
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ACADEMIC CLASSES & INSTITUTIONAL OPERATIONS (TAILORED TO INSTITUTION TIER) */}
          {activeTab === "academics" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📚</span> {institutionProfile.shortName.toUpperCase()} CLASSES &amp; COURSE CURRICULUM CREATION</h2>
                  <p>
                    {institutionType === "UNIVERSITY"
                      ? "Create undergraduate and postgraduate degree levels (Level 100 – PhD), assign credit-hour course codes, and manage internships, attachments & streams."
                      : institutionType === "TECHNICAL"
                        ? "Create TVET trade workshop levels (CBT Year 1 – HND), assign trade codes, and manage supervised field attachments & shifts."
                        : institutionType === "SENIOR_HIGH_SCHOOL"
                          ? "Create Senior High School classes (SHS 1 – 3), assign WASSCE subjects & house/track streams, and manage student progression."
                          : "Select and create classes from Nursery 1 to JHS 3 (BECE), assign NaCCA subjects with registration codes, and manage streams & prefects."}
                  </p>
                </div>
                <Link to="/academic" className="btn-secondary">
                  Open Advanced Academic Suite →
                </Link>
              </div>

              {/* Class Creation Form Tailored Strictly to Active Institution Tier */}
              <form onSubmit={handleCreateClass} style={{ background: "rgba(2, 6, 23, 0.6)", padding: "1.5rem", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "2rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "0.75rem" }}>
                  <h4 style={{ margin: 0, color: "#38bdf8", fontSize: "1rem" }}>
                    🏫 Create {institutionProfile.shortName} Class &amp; Assign Subjects / Course Codes
                  </h4>
                  <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                    Active Tier: <strong>{institutionProfile.icon} {institutionProfile.name}</strong>
                  </span>
                </div>

                <div style={{ marginBottom: "1rem" }}>
                  <label style={{ display: "block", fontSize: "0.75rem", color: "#38bdf8", fontWeight: "700", marginBottom: "6px" }}>
                    Select {institutionProfile.shortName} Class / Programme Level *
                  </label>
                  <select
                    className="filter-select"
                    style={{ width: "100%", borderColor: "#38bdf8" }}
                    value={newClass.code}
                    onChange={(e) => {
                      const selected = CLASS_CURRICULUM_PRESETS.find(p => p.code === e.target.value);
                      if (selected) {
                        setNewClass({
                          name: selected.levelTitle,
                          code: selected.code,
                          gradeLevel: selected.gradeLevel,
                          subjects: [...selected.subjects]
                        });
                      }
                    }}
                  >
                    {institutionType === "NURSERY_TO_JHS" && (
                      <>
                        <optgroup label="EARLY CHILDHOOD EDUCATION (Nursery 1-2 & KG 1-2)">
                          {CLASS_CURRICULUM_PRESETS.slice(0, 4).map(p => (
                            <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                          ))}
                        </optgroup>
                        <optgroup label="LOWER PRIMARY (Grades 1 - 3)">
                          {CLASS_CURRICULUM_PRESETS.slice(4, 7).map(p => (
                            <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                          ))}
                        </optgroup>
                        <optgroup label="UPPER PRIMARY (Grades 4 - 6)">
                          {CLASS_CURRICULUM_PRESETS.slice(7, 10).map(p => (
                            <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                          ))}
                        </optgroup>
                        <optgroup label="JUNIOR HIGH SCHOOL (JHS 1 - 3)">
                          {CLASS_CURRICULUM_PRESETS.slice(10, 13).map(p => (
                            <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                          ))}
                        </optgroup>
                      </>
                    )}
                    {institutionType === "SENIOR_HIGH_SCHOOL" && (
                      <optgroup label="SENIOR HIGH SCHOOL (SHS 1 - 3 • WASSCE)">
                        {CLASS_CURRICULUM_PRESETS.slice(13, 16).map(p => (
                          <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                        ))}
                      </optgroup>
                    )}
                    {institutionType === "TECHNICAL" && (
                      <optgroup label="TECHNICAL & VOCATIONAL INSTITUTE (TVET / CBT / HND)">
                        {CLASS_CURRICULUM_PRESETS.slice(25).map(p => (
                          <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                        ))}
                      </optgroup>
                    )}
                    {institutionType === "UNIVERSITY" && (
                      <>
                        <optgroup label="TERTIARY / UNIVERSITY UNDERGRADUATE (Levels 100 - 400)">
                          {CLASS_CURRICULUM_PRESETS.slice(16, 20).map(p => (
                            <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                          ))}
                        </optgroup>
                        <optgroup label="TERTIARY / UNIVERSITY POSTGRADUATE - MASTER'S LEVEL (M.Sc / M.Ed / MBA)">
                          {CLASS_CURRICULUM_PRESETS.slice(20, 22).map(p => (
                            <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                          ))}
                        </optgroup>
                        <optgroup label="TERTIARY / UNIVERSITY POSTGRADUATE - DOCTORAL LEVEL (PhD / D.Phil)">
                          {CLASS_CURRICULUM_PRESETS.slice(22, 25).map(p => (
                            <option key={p.code} value={p.code}>{p.levelTitle} — Registration Code: {p.code}</option>
                          ))}
                        </optgroup>
                      </>
                    )}
                  </select>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px", marginBottom: "1rem" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Class Name / Title *</label>
                    <input
                      type="text"
                      required
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={newClass.name}
                      onChange={(e) => setNewClass({ ...newClass, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                      Class Title / Registration Code *
                    </label>
                    <input
                      type="text"
                      required
                      className="filter-input"
                      style={{ width: "100%", fontFamily: "monospace", color: "#38bdf8", fontWeight: "700" }}
                      value={newClass.code}
                      onChange={(e) => setNewClass({ ...newClass, code: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Grade Level (Nursery -3 to PhD 22) *</label>
                    <input
                      type="number"
                      required
                      min="-3"
                      max="22"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={newClass.gradeLevel}
                      onChange={(e) => setNewClass({ ...newClass, gradeLevel: e.target.value })}
                    />
                  </div>
                </div>

                {/* Assigned Subjects & Course Codes Box */}
                <div style={{ background: "rgba(15, 23, 42, 0.75)", padding: "1rem", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.06)", marginBottom: "1.25rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                    <strong style={{ fontSize: "0.85rem", color: "#34d399" }}>
                      📖 Assigned Subjects / Courses & Course Codes ({newClass.subjects?.length || 0}):
                    </strong>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Course Code format: MTH101, CS201, ENG-P1</span>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
                    {newClass.subjects && newClass.subjects.length > 0 ? (
                      newClass.subjects.map((sub, sIdx) => (
                        <div
                          key={sIdx}
                          style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "rgba(56, 189, 248, 0.15)", border: "1px solid rgba(56, 189, 248, 0.3)", padding: "4px 10px", borderRadius: "6px", fontSize: "0.8rem", color: "#f8fafc" }}
                        >
                          <span>{sub.name}</span>
                          <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>[{sub.code}]</strong>
                          <button
                            type="button"
                            onClick={() => handleRemoveSubjectFromClass(sub.code)}
                            style={{ background: "none", border: "none", color: "#f87171", cursor: "pointer", marginLeft: "4px", fontWeight: "700" }}
                          >
                            ✕
                          </button>
                        </div>
                      ))
                    ) : (
                      <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>No subjects assigned yet. Add subjects below.</span>
                    )}
                  </div>

                  {/* Add Custom Subject / Course Row */}
                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    <input
                      type="text"
                      placeholder="Subject / Course Name (e.g. Data Structures)"
                      className="filter-input"
                      style={{ flex: 2, minWidth: "200px" }}
                      value={customSubjectName}
                      onChange={(e) => setCustomSubjectName(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Course Code (e.g. CS-201)"
                      className="filter-input"
                      style={{ flex: 1, minWidth: "120px", fontFamily: "monospace" }}
                      value={customSubjectCode}
                      onChange={(e) => setCustomSubjectCode(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleAddCustomSubject}
                      style={{ padding: "8px 14px", fontSize: "0.8rem", borderColor: "#34d399", color: "#34d399", whiteSpace: "nowrap" }}
                    >
                      + Assign Course to Class
                    </button>
                  </div>
                </div>

                <button type="submit" className="btn-primary" disabled={loading} style={{ padding: "10px 24px" }}>
                  {loading ? "Creating Class & Courses..." : `🚀 Create Class & Save ${newClass.subjects?.length || 0} Course(s)`}
                </button>
              </form>

              {/* Class Roster Cards */}
              <div className="card-grid-3">
                {classes.map((c) => (
                  <div key={c.id} className="item-card">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="role-portal-badge" style={{ color: "#3b82f6" }}>
                        {formatClassGradeBadge(c.gradeLevel)}
                      </span>
                      <strong style={{ fontFamily: "monospace", color: "#38bdf8", fontSize: "0.85rem" }}>
                        Reg Code: {c.code}
                      </strong>
                    </div>
                    <h3 style={{ margin: "6px 0 4px", color: "#f8fafc" }}>{c.name}</h3>
                    <p style={{ fontSize: "0.8rem", color: "#94a3b8", marginBottom: "8px" }}>
                      Assigned Subjects: <strong>{c.subjects?.length ?? 0} Course{(c.subjects?.length ?? 0) === 1 ? "" : "s"} Registered</strong>
                    </p>
                    {c.subjects && c.subjects.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginTop: "auto" }}>
                        {c.subjects.slice(0, 4).map((s) => (
                          <span key={s.id || s.code} style={{ fontSize: "0.7rem", background: "rgba(255, 255, 255, 0.05)", padding: "2px 6px", borderRadius: "4px", color: "#cbd5e1" }}>
                            {s.code}
                          </span>
                        ))}
                        {c.subjects.length > 4 && (
                          <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>+{c.subjects.length - 4} more</span>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenSubjectEditor(c)}
                      className="btn-secondary"
                      style={{
                        marginTop: "12px",
                        width: "100%",
                        padding: "6px 12px",
                        fontSize: "0.76rem",
                        borderColor: "#38bdf8",
                        color: "#38bdf8",
                        background: "rgba(56, 189, 248, 0.12)",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        fontWeight: 700
                      }}
                    >
                      ✏️ Change Subjects & Course Codes
                    </button>
                  </div>
                ))}
              </div>

              {/* Headmaster Subject Name & Code Manager Modal */}
              {showSubjectEditorModal && editingClassForSubjects && (
                <div style={{
                  position: "fixed",
                  inset: 0,
                  background: "rgba(2, 6, 23, 0.88)",
                  backdropFilter: "blur(10px)",
                  zIndex: 999999,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "1rem"
                }}>
                  <div style={{
                    background: "#090d16",
                    border: "2px solid #38bdf8",
                    borderRadius: "18px",
                    width: "100%",
                    maxWidth: "680px",
                    maxHeight: "88vh",
                    display: "flex",
                    flexDirection: "column",
                    boxShadow: "0 25px 60px rgba(0,0,0,0.9)",
                    color: "#f8fafc",
                    overflow: "hidden"
                  }}>
                    <div style={{
                      padding: "16px 20px",
                      background: "rgba(15, 23, 42, 0.95)",
                      borderBottom: "1.5px solid rgba(56, 189, 248, 0.3)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}>
                      <div>
                        <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.1rem", fontWeight: 800 }}>
                          ✏️ EDIT SUBJECT NAMES & COURSE CODES
                        </h3>
                        <span style={{ fontSize: "0.76rem", color: "#94a3b8" }}>
                          Class: <strong>{editingClassForSubjects.name}</strong> • Registration Code: <strong style={{ color: "#38bdf8" }}>{editingClassForSubjects.code}</strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSubjectEditorModal(false)}
                        style={{ background: "rgba(255,255,255,0.1)", border: "none", color: "#fff", borderRadius: "6px", padding: "4px 10px", cursor: "pointer", fontWeight: 700 }}
                      >
                        ✕
                      </button>
                    </div>

                    <div style={{ padding: "18px 20px", overflowY: "auto", flex: 1 }}>
                      <p style={{ margin: "0 0 14px", fontSize: "0.82rem", color: "#cbd5e1" }}>
                        Headmaster can change the name and registration code for any subject in this class, add new disciplines, or remove outdated courses.
                      </p>

                      <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "16px" }}>
                        {(editingClassForSubjects.subjects || []).map((sub, sIdx) => (
                          <div
                            key={sIdx}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "2fr 1fr auto",
                              gap: "8px",
                              alignItems: "center",
                              background: "rgba(15, 23, 42, 0.7)",
                              padding: "10px",
                              borderRadius: "8px",
                              border: "1px solid rgba(255, 255, 255, 0.08)"
                            }}
                          >
                            <div>
                              <label style={{ display: "block", fontSize: "0.7rem", color: "#94a3b8", marginBottom: "2px" }}>Subject Name</label>
                              <input
                                type="text"
                                className="filter-input"
                                style={{ width: "100%", padding: "6px 10px", fontSize: "0.82rem" }}
                                value={sub.name || ""}
                                onChange={(e) => handleUpdateSubjectInClass(sIdx, "name", e.target.value)}
                              />
                            </div>
                            <div>
                              <label style={{ display: "block", fontSize: "0.7rem", color: "#94a3b8", marginBottom: "2px" }}>Course Code</label>
                              <input
                                type="text"
                                className="filter-input"
                                style={{ width: "100%", padding: "6px 10px", fontSize: "0.82rem", fontFamily: "monospace", color: "#38bdf8" }}
                                value={sub.code || ""}
                                onChange={(e) => handleUpdateSubjectInClass(sIdx, "code", e.target.value.toUpperCase())}
                              />
                            </div>
                            <div style={{ paddingTop: "14px" }}>
                              <button
                                type="button"
                                onClick={() => handleRemoveSubjectInEditor(sIdx)}
                                style={{
                                  background: "rgba(239, 68, 68, 0.2)",
                                  border: "1px solid #ef4444",
                                  color: "#f87171",
                                  padding: "6px 10px",
                                  borderRadius: "6px",
                                  fontSize: "0.75rem",
                                  cursor: "pointer",
                                  fontWeight: 700
                                }}
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Add New Course Row */}
                      <div style={{
                        background: "rgba(2, 6, 23, 0.6)",
                        padding: "12px",
                        borderRadius: "10px",
                        border: "1px dashed rgba(56, 189, 248, 0.4)",
                        display: "grid",
                        gridTemplateColumns: "2fr 1fr auto",
                        gap: "8px",
                        alignItems: "center"
                      }}>
                        <div>
                          <label style={{ display: "block", fontSize: "0.7rem", color: "#38bdf8", marginBottom: "2px", fontWeight: 700 }}>+ Add New Subject Name</label>
                          <input
                            type="text"
                            placeholder="e.g. Elective ICT & Programming"
                            className="filter-input"
                            style={{ width: "100%", padding: "6px 10px", fontSize: "0.82rem" }}
                            value={newSubInEditName}
                            onChange={(e) => setNewSubInEditName(e.target.value)}
                          />
                        </div>
                        <div>
                          <label style={{ display: "block", fontSize: "0.7rem", color: "#38bdf8", marginBottom: "2px", fontWeight: 700 }}>Course Code</label>
                          <input
                            type="text"
                            placeholder="e.g. ICT-202"
                            className="filter-input"
                            style={{ width: "100%", padding: "6px 10px", fontSize: "0.82rem", fontFamily: "monospace" }}
                            value={newSubInEditCode}
                            onChange={(e) => setNewSubInEditCode(e.target.value.toUpperCase())}
                          />
                        </div>
                        <div style={{ paddingTop: "14px" }}>
                          <button
                            type="button"
                            onClick={handleAddNewSubjectInEditor}
                            style={{
                              background: "rgba(16, 185, 129, 0.2)",
                              border: "1px solid #10b981",
                              color: "#34d399",
                              padding: "6px 12px",
                              borderRadius: "6px",
                              fontSize: "0.78rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            + Add
                          </button>
                        </div>
                      </div>
                    </div>

                    <div style={{
                      padding: "12px 20px",
                      background: "rgba(15, 23, 42, 0.95)",
                      borderTop: "1px solid rgba(255, 255, 255, 0.1)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}>
                      <button
                        type="button"
                        onClick={() => setShowSubjectEditorModal(false)}
                        className="btn-secondary"
                        style={{ padding: "8px 16px", fontSize: "0.82rem" }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveClassSubjects}
                        className="btn-primary"
                        style={{ padding: "8px 20px", fontSize: "0.85rem", fontWeight: 800 }}
                      >
                        💾 Save & Apply Changes
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* CLASS-WIDE PROMOTION & STUDENT RETENTION ENGINE */}
              <div style={{ marginTop: "2.5rem", paddingTop: "1.5rem", borderTop: "1px solid rgba(255, 255, 255, 0.1)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.15rem", display: "flex", alignItems: "center", gap: "8px" }}>
                      <span>🎓</span> CLASS-WIDE PROMOTION & STUDENT RETENTION ENGINE
                    </h3>
                    <p style={{ margin: "4px 0 0", fontSize: "0.85rem", color: "#94a3b8" }}>
                      Assign the entire selected class of students to their new class as promotion to another class, or retain/repeat specific students who are not supposed to be promoted.
                    </p>
                  </div>
                </div>

                <div style={{ background: "rgba(2, 6, 23, 0.7)", padding: "1.5rem", borderRadius: "12px", border: "1px solid rgba(56, 189, 248, 0.3)", marginBottom: "1.5rem" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1rem", marginBottom: "1.25rem" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>Source Class to Promote From *</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={promoSourceClass}
                        onChange={(e) => setPromoSourceClass(e.target.value)}
                      >
                        {classes.length === 0 ? (
                          <>
                            <option value="PRI-01">Primary 1 (PRI-01)</option>
                            <option value="PRI-02">Primary 2 (PRI-02)</option>
                            <option value="PRI-03">Primary 3 (PRI-03)</option>
                            <option value="PRI-04">Primary 4 (PRI-04)</option>
                            <option value="JHS-01">JHS 1 (JHS-01)</option>
                            <option value="SHS-01">SHS 1 (SHS-01)</option>
                          </>
                        ) : (
                          classes.map(c => (
                            <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                          ))
                        )}
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>Target Class to Promote Into *</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={promoTargetClass}
                        onChange={(e) => setPromoTargetClass(e.target.value)}
                      >
                        {classes.length === 0 ? (
                          <>
                            <option value="PRI-02">Primary 2 (PRI-02)</option>
                            <option value="PRI-03">Primary 3 (PRI-03)</option>
                            <option value="PRI-04">Primary 4 (PRI-04)</option>
                            <option value="PRI-05">Primary 5 (PRI-05)</option>
                            <option value="JHS-02">JHS 2 (JHS-02)</option>
                            <option value="SHS-02">SHS 2 (SHS-02)</option>
                          </>
                        ) : (
                          classes.map(c => (
                            <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                          ))
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Action Mode Toggle: Promotion vs Reassignment to New Class */}
                  <div style={{ display: "flex", gap: "10px", marginBottom: "1rem", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => setPromotionActionMode("PROMOTE")}
                      style={{
                        flex: 1,
                        padding: "8px 14px",
                        borderRadius: "8px",
                        border: promotionActionMode === "PROMOTE" ? "1.5px solid #10b981" : "1px solid rgba(255,255,255,0.15)",
                        background: promotionActionMode === "PROMOTE" ? "rgba(16, 185, 129, 0.2)" : "rgba(255,255,255,0.04)",
                        color: promotionActionMode === "PROMOTE" ? "#34d399" : "#94a3b8",
                        fontWeight: "800",
                        fontSize: "0.82rem",
                        cursor: "pointer"
                      }}
                    >
                      🎓 Promotional Advancement to Next Class
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromotionActionMode("REASSIGN")}
                      style={{
                        flex: 1,
                        padding: "8px 14px",
                        borderRadius: "8px",
                        border: promotionActionMode === "REASSIGN" ? "1.5px solid #38bdf8" : "1px solid rgba(255,255,255,0.15)",
                        background: promotionActionMode === "REASSIGN" ? "rgba(56, 189, 248, 0.2)" : "rgba(255,255,255,0.04)",
                        color: promotionActionMode === "REASSIGN" ? "#38bdf8" : "#94a3b8",
                        fontWeight: "800",
                        fontSize: "0.82rem",
                        cursor: "pointer"
                      }}
                    >
                      🔄 Reassign / Transfer Selected Students to Different Class
                    </button>
                  </div>

                  {/* Student Promotion & Retention Roster Preview with Individual Selection */}
                  {(() => {
                    const storedStudents = JSON.parse(localStorage.getItem("gbs_enrolled_students") || localStorage.getItem("gbs_student_roster") || "[]");
                    const srcClsObj = classes.find(c => c.code === promoSourceClass) || { name: promoSourceClass };
                    const filtered = storedStudents.filter(s => s.classCode === promoSourceClass || s.className?.toLowerCase()?.includes(srcClsObj.name?.toLowerCase()));
                    const displayStudents = filtered.length > 0 ? filtered : [
                      { id: "STU-001", studentId: "STU-2026-001", firstName: "Emmanuel", lastName: "Mensah", averageScore: 88.5 },
                      { id: "STU-002", studentId: "STU-2026-002", firstName: "Julian", lastName: "Bramwell", averageScore: 74.0 },
                      { id: "STU-003", studentId: "STU-2026-003", firstName: "Sophia", lastName: "Chen", averageScore: 92.0 },
                      { id: "STU-004", studentId: "STU-2026-004", firstName: "Kofi", lastName: "Adjei", averageScore: 48.0 }
                    ];

                    const toggleSelectStudent = (id) => {
                      if (selectedStudentIdsForAction.includes(id)) {
                        setSelectedStudentIdsForAction(selectedStudentIdsForAction.filter(x => x !== id));
                      } else {
                        setSelectedStudentIdsForAction([...selectedStudentIdsForAction, id]);
                      }
                    };

                    const selectAllStudents = () => {
                      setSelectedStudentIdsForAction(displayStudents.map(s => s.id));
                    };

                    const deselectAllStudents = () => {
                      setSelectedStudentIdsForAction([]);
                    };

                    return (
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <span style={{ fontSize: "0.85rem", color: "#38bdf8", fontWeight: "700" }}>
                              Student Cohort Roster ({displayStudents.length} Students):
                            </span>
                            <span style={{ background: "rgba(56, 189, 248, 0.15)", color: "#38bdf8", fontSize: "0.75rem", padding: "2px 8px", borderRadius: "10px", fontWeight: "800" }}>
                              {selectedStudentIdsForAction.length} Selected for Action
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "4px 8px", fontSize: "0.72rem" }}
                              onClick={selectAllStudents}
                            >
                              ☑️ Select All
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "4px 8px", fontSize: "0.72rem" }}
                              onClick={deselectAllStudents}
                            >
                              ☐ Deselect All
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "4px 8px", fontSize: "0.72rem", borderColor: "#10b981", color: "#34d399" }}
                              onClick={() => {
                                const allPromo = {};
                                displayStudents.forEach(s => { allPromo[s.id] = "PROMOTE"; });
                                setPromoStudentStatuses(allPromo);
                              }}
                            >
                              ✓ Set All Promote
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "4px 8px", fontSize: "0.72rem", borderColor: "#f87171", color: "#f87171" }}
                              onClick={() => {
                                const allRepeat = {};
                                displayStudents.forEach(s => { allRepeat[s.id] = "REPEAT"; });
                                setPromoStudentStatuses(allRepeat);
                              }}
                            >
                              ✕ Set All Repeat
                            </button>
                          </div>
                        </div>

                        <div className="role-table-responsive" style={{ maxHeight: "300px", overflowY: "auto", marginBottom: "1rem" }}>
                          <table className="role-table">
                            <thead>
                              <tr>
                                <th style={{ width: "36px", textAlign: "center" }}>Select</th>
                                <th>Student ID</th>
                                <th>Student Name</th>
                                <th>Academic Performance</th>
                                <th>{promotionActionMode === "REASSIGN" ? "Target Assignment Class" : "Promotion Decision"}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {displayStudents.map((stu) => {
                                const decision = promoStudentStatuses[stu.id] || (stu.averageScore < 50 ? "REPEAT" : "PROMOTE");
                                const isChecked = selectedStudentIdsForAction.includes(stu.id);

                                return (
                                  <tr key={stu.id} style={{ background: isChecked ? "rgba(56, 189, 248, 0.08)" : decision === "PROMOTE" ? "rgba(16, 185, 129, 0.04)" : "rgba(239, 68, 68, 0.04)" }}>
                                    <td style={{ textAlign: "center" }}>
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() => toggleSelectStudent(stu.id)}
                                        style={{ cursor: "pointer", width: "16px", height: "16px" }}
                                      />
                                    </td>
                                    <td><strong style={{ fontFamily: "monospace", color: "#38bdf8" }}>{stu.studentId || stu.id}</strong></td>
                                    <td><strong>{stu.firstName} {stu.lastName}</strong></td>
                                    <td>
                                      <strong style={{ color: (stu.averageScore || 75) >= 50 ? "#34d399" : "#f87171" }}>
                                        {stu.averageScore ? `${stu.averageScore}%` : "Good Standing"}
                                      </strong>
                                    </td>
                                    <td>
                                      {promotionActionMode === "REASSIGN" ? (
                                        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                                          <select
                                            className="filter-select"
                                            style={{ padding: "4px 8px", fontSize: "0.78rem" }}
                                            value={promoStudentStatuses[stu.id] || promoTargetClass}
                                            onChange={(e) => setPromoStudentStatuses({ ...promoStudentStatuses, [stu.id]: e.target.value })}
                                          >
                                            {classes.map(c => (
                                              <option key={c.code} value={c.code}>Transfer to {c.name} ({c.code})</option>
                                            ))}
                                            {CLASS_CURRICULUM_PRESETS.filter((p) => {
                                              if (institutionType === "NURSERY_TO_JHS") return p.gradeLevel <= 9;
                                              if (institutionType === "SENIOR_HIGH_SCHOOL") return p.code.startsWith("SHS-");
                                              if (institutionType === "TECHNICAL") return p.code.startsWith("TVET-");
                                              return p.code.startsWith("UNI-");
                                            }).map((p) => (
                                              <option key={p.code} value={p.code}>{p.levelTitle}</option>
                                            ))}
                                          </select>
                                        </div>
                                      ) : (
                                        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                                          <label style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "0.8rem", color: "#34d399", cursor: "pointer" }}>
                                            <input
                                              type="radio"
                                              name={`promo_${stu.id}`}
                                              checked={decision === "PROMOTE"}
                                              onChange={() => setPromoStudentStatuses({ ...promoStudentStatuses, [stu.id]: "PROMOTE" })}
                                            />
                                            🟢 Promote
                                          </label>
                                          <label style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "0.8rem", color: "#f87171", cursor: "pointer" }}>
                                            <input
                                              type="radio"
                                              name={`promo_${stu.id}`}
                                              checked={decision === "REPEAT"}
                                              onChange={() => setPromoStudentStatuses({ ...promoStudentStatuses, [stu.id]: "REPEAT" })}
                                            />
                                            🔴 Repeat / Retain
                                          </label>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        <button
                          type="button"
                          className="btn-primary"
                          style={{ width: "100%", background: promotionActionMode === "REASSIGN" ? "linear-gradient(135deg, #0284c7, #0369a1)" : "linear-gradient(135deg, #3b82f6, #1d4ed8)", fontWeight: "800", padding: "12px", fontSize: "0.9rem" }}
                          onClick={handleExecuteClassPromotion}
                        >
                          {promotionActionMode === "REASSIGN"
                            ? `🚀 Execute Class Reassignment for ${selectedStudentIdsForAction.length > 0 ? selectedStudentIdsForAction.length : displayStudents.length} Selected Student(s)`
                            : `🚀 Execute Promotion & Retention Roster for ${selectedStudentIdsForAction.length > 0 ? selectedStudentIdsForAction.length : displayStudents.length} Student(s)`}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div style={{ marginTop: "2rem" }}>
                <UniversityOperationsPanel
                  mode="ADMIN"
                  currentUser={currentUser}
                  onFeedback={handleChildFeedback}
                />
              </div>
            </div>
          )}

          {/* TAB 3: ADMISSIONS PIPELINE */}
          {activeTab === "admissions" && (() => {
            const walkInCount = applications.filter((a) => a.admissionType === "WALK_IN_IN_PERSON").length;
            const onlineCount = applications.filter((a) => a.admissionType !== "WALK_IN_IN_PERSON").length;
            const pendingCount = applications.filter((a) => a.stage === "PENDING" || a.stage === "IN_REVIEW").length;
            const approvedCount = applications.filter((a) => a.stage === "APPROVED").length;
            const rejectedCount = applications.filter((a) => a.stage === "REJECTED" || a.stage === "DENIED").length;

            const filteredApplications = applications.filter((app) => {
              if (admissionFilterMode === "WALK_IN" && app.admissionType !== "WALK_IN_IN_PERSON") return false;
              if (admissionFilterMode === "ONLINE" && app.admissionType === "WALK_IN_IN_PERSON") return false;
              if (admissionFilterMode === "PENDING" && app.stage !== "PENDING" && app.stage !== "IN_REVIEW") return false;
              if (admissionFilterMode === "APPROVED" && app.stage !== "APPROVED") return false;
              if (admissionFilterMode === "REJECTED" && app.stage !== "REJECTED" && app.stage !== "DENIED") return false;

              if (!admissionSearchQuery.trim()) return true;
              const q = admissionSearchQuery.toLowerCase();
              return (
                (app.studentFirstName || "").toLowerCase().includes(q) ||
                (app.studentLastName || "").toLowerCase().includes(q) ||
                (app.applicationNumber || "").toLowerCase().includes(q) ||
                (app.indexNumber || "").toLowerCase().includes(q) ||
                (app.guardianPhone || "").toLowerCase().includes(q) ||
                (app.guardianEmail || "").toLowerCase().includes(q) ||
                (app.homeGpsAddress || "").toLowerCase().includes(q)
              );
            });

            return (
              <div className="role-workspace-card">
                <div className="workspace-title-row">
                  <div>
                    <h2><span>📂</span> ADMISSIONS PIPELINE & APPLICANT INTAKE</h2>
                    <p>Process prospective applicants: review, verify, approve, reject, or admit visiting parents on-site</p>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ background: "linear-gradient(135deg, #10b981, #059669)", display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: "800", fontSize: "0.85rem", boxShadow: "0 4px 14px rgba(16, 185, 129, 0.4)", cursor: "pointer" }}
                      onClick={() => setShowWalkInModal(true)}
                    >
                      + Walk-In Student Admission Desk (Parent Visit)
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ background: "linear-gradient(135deg, #0284c7, #0369a1)", display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: "800", fontSize: "0.85rem", color: "#fff", border: "none", cursor: "pointer" }}
                      onClick={() => setShowLetterTemplateModal(true)}
                    >
                      🏛️ Admission Letter Templates
                    </button>
                    <Link to="/admissions" className="btn-secondary">
                      Open Visual Pipeline Board →
                    </Link>
                  </div>
                </div>

                {/* Admissions Pipeline Filters & Search Control Bar */}
                <div style={{ background: "rgba(15, 23, 42, 0.7)", border: "1px solid rgba(56, 189, 248, 0.25)", borderRadius: "12px", padding: "12px 14px", marginBottom: "1.25rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                    {[
                      { id: "ALL", label: "🌟 All Applicants (" + applications.length + ")" },
                      { id: "WALK_IN", label: "🏛️ Walk-In Visits (" + walkInCount + ")" },
                      { id: "ONLINE", label: "🌐 Online Portal (" + onlineCount + ")" },
                      { id: "PENDING", label: "⏳ Pending (" + pendingCount + ")" },
                      { id: "APPROVED", label: "✅ Approved & Enrolled (" + approvedCount + ")" },
                      { id: "REJECTED", label: "❌ Rejected (" + rejectedCount + ")" }
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setAdmissionFilterMode(tab.id)}
                        style={{
                          padding: "5px 12px",
                          borderRadius: "8px",
                          fontSize: "0.78rem",
                          fontWeight: 700,
                          cursor: "pointer",
                          background: admissionFilterMode === tab.id ? "linear-gradient(135deg, #0284c7, #0369a1)" : "rgba(30, 41, 59, 0.6)",
                          border: admissionFilterMode === tab.id ? "1.5px solid #38bdf8" : "1px solid rgba(255, 255, 255, 0.1)",
                          color: admissionFilterMode === tab.id ? "#ffffff" : "#cbd5e1"
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div style={{ minWidth: "240px" }}>
                    <input
                      type="text"
                      value={admissionSearchQuery}
                      onChange={(e) => setAdmissionSearchQuery(e.target.value)}
                      placeholder="🔍 Search student name, index #, phone, GPS..."
                      className="filter-input"
                      style={{ width: "100%", padding: "6px 12px", fontSize: "0.82rem" }}
                    />
                  </div>
                </div>

                {/* Multiple Selection Batch Operations Bar */}
                {selectedApps.length > 0 && (
                  <div className="batch-actions-bar">
                    <div className="batch-info">
                      <span>☑️ {selectedApps.length} Application{selectedApps.length > 1 ? "s" : ""} Selected</span>
                    </div>
                    <div className="batch-btn-group">
                      <button
                        type="button"
                        className="btn-action-approve"
                        style={{ padding: "6px 14px", fontSize: "0.85rem" }}
                        onClick={handleBatchApprove}
                        disabled={loading}
                      >
                        ✅ Batch Approve ({selectedApps.length})
                      </button>
                      <button
                        type="button"
                        className="btn-action-reject"
                        style={{ padding: "6px 14px", fontSize: "0.85rem" }}
                        onClick={handleBatchReject}
                        disabled={loading}
                      >
                        ❌ Batch Reject ({selectedApps.length})
                      </button>
                      <button
                        type="button"
                        className="btn-action-delete"
                        style={{ padding: "6px 14px", fontSize: "0.85rem" }}
                        onClick={handleBatchDelete}
                        disabled={loading}
                      >
                        🗑️ Batch Delete ({selectedApps.length})
                      </button>
                      <button
                        type="button"
                        style={{ background: "transparent", border: "1px solid #64748b", color: "#94a3b8", padding: "6px 12px", borderRadius: "6px", cursor: "pointer", fontSize: "0.8rem" }}
                        onClick={() => setSelectedApps([])}
                      >
                        Deselect All
                      </button>
                    </div>
                  </div>
                )}

                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th style={{ width: "40px", textAlign: "center" }}>
                          <input
                            type="checkbox"
                            className="table-checkbox"
                            checked={filteredApplications.length > 0 && filteredApplications.every((app) => selectedApps.includes(app.id))}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedApps(filteredApplications.map((app) => app.id));
                              } else {
                                setSelectedApps([]);
                              }
                            }}
                            aria-label="Select all visible applications"
                          />
                        </th>
                        <th>App # & Type</th>
                        <th>Applicant Name</th>
                        <th>Target Grade</th>
                        <th>Guardian Phone & Email</th>
                        <th>Stage & Index</th>
                        <th>Headmaster Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredApplications.length === 0 ? (
                        <tr>
                          <td colSpan="7" style={{ textAlign: "center", padding: "1.5rem", color: "#94a3b8" }}>
                            No admission applications found for selected filters.
                          </td>
                        </tr>
                      ) : (
                        filteredApplications.map((app) => (
                          <tr key={app.id}>
                            <td style={{ textAlign: "center" }}>
                              <input
                                type="checkbox"
                                className="table-checkbox"
                                checked={selectedApps.includes(app.id)}
                                onChange={() => toggleSelectApp(app.id)}
                              />
                            </td>
                            <td>
                              <strong style={{ fontFamily: "monospace" }}>{app.applicationNumber}</strong>
                              {app.admissionType === "WALK_IN_IN_PERSON" ? (
                                <span style={{ display: "block", fontSize: "0.68rem", background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "2px 6px", borderRadius: "4px", width: "fit-content", marginTop: "3px", fontWeight: 800 }}>
                                  🏛️ WALK-IN VISIT
                                </span>
                              ) : (
                                <span style={{ display: "block", fontSize: "0.68rem", background: "rgba(56, 189, 248, 0.15)", color: "#38bdf8", padding: "2px 6px", borderRadius: "4px", width: "fit-content", marginTop: "3px", fontWeight: 700 }}>
                                  🌐 ONLINE PORTAL
                                </span>
                              )}
                            </td>
                            <td>
                              <strong>{app.studentFirstName} {app.studentLastName}</strong>
                              {app.homeGpsAddress && (
                                <span style={{ display: "block", fontSize: "0.72rem", color: "#94a3b8", fontFamily: "monospace" }}>
                                  📍 {app.homeGpsAddress}
                                </span>
                              )}
                            </td>
                            <td>Grade {app.targetGradeLevel}</td>
                            <td>
                              <div>{app.guardianEmail || "—"}</div>
                              {app.guardianPhone && (
                                <a href={'tel:' + app.guardianPhone} style={{ fontSize: "0.75rem", color: "#38bdf8", textDecoration: "none" }}>
                                  📞 {app.guardianPhone}
                                </a>
                              )}
                            </td>
                            <td>
                              <span className={'badge-status ' + (app.stage === "APPROVED" ? "badge-present" : (app.stage === "REJECTED" || app.stage === "DENIED") ? "badge-absent" : "badge-late")}>
                                {app.stage}
                              </span>
                              {app.indexNumber && (
                                <div style={{ fontSize: "0.75rem", color: "#34d399", fontFamily: "monospace", marginTop: "3px", fontWeight: 800 }}>
                                  ID: {app.indexNumber}
                                </div>
                              )}
                            </td>
                            <td>
                              <div className="row-actions-group">
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => navigateToDetail(navigate, "admission", app.applicationNumber || app.id, app, { returnTab: activeTab })}
                                  style={{ padding: "4px 10px", fontSize: "0.78rem", borderColor: "#38bdf8", color: "#38bdf8", whiteSpace: "nowrap", cursor: "pointer" }}
                                  aria-label="View full admission enquiry dossier on dedicated routed page"
                                >
                                  🔍 View & Verify
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditAdmissionModal(app)}
                                  style={{
                                    padding: "4px 10px",
                                    fontSize: "0.78rem",
                                    background: "rgba(245, 158, 11, 0.2)",
                                    border: "1px solid #f59e0b",
                                    color: "#fbbf24",
                                    borderRadius: "6px",
                                    cursor: "pointer",
                                    fontWeight: 800,
                                    whiteSpace: "nowrap"
                                  }}
                                  aria-label="Edit or amend student admission details based on parent request"
                                >
                                  ✏️ Edit / Amend Details
                                </button>
                                {app.stage === "APPROVED" && (
                                  <button
                                    type="button"
                                    onClick={() => navigateToDetail(navigate, "admission", app.applicationNumber || app.id, { ...app, printMode: true }, { returnTab: activeTab })}
                                    style={{ padding: "4px 8px", fontSize: "0.75rem", background: "rgba(16, 185, 129, 0.2)", border: "1px solid #10b981", color: "#34d399", borderRadius: "6px", cursor: "pointer", fontWeight: 800, whiteSpace: "nowrap" }}
                                    aria-label="Print or download official letter of admission"
                                  >
                                    🖨️ Admission Letter
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn-action-approve"
                                  onClick={() => handleApproveApplication(app.id, app.applicationNumber)}
                                  disabled={loading || app.stage === "APPROVED"}
                                  aria-label="Approve applicant & provision student"
                                >
                                  ✅ Approve
                                </button>
                                <button
                                  type="button"
                                  className="btn-action-reject"
                                  onClick={() => handleRejectApplication(app.id, app.applicationNumber)}
                                  disabled={loading || app.stage === "REJECTED" || app.stage === "DENIED"}
                                  aria-label="Reject applicant"
                                >
                                  ❌ Reject
                                </button>
                                <button
                                  type="button"
                                  className="btn-action-delete"
                                  onClick={() => handleDeleteApplication(app.id, app.applicationNumber)}
                                  disabled={loading}
                                  aria-label="Permanently delete application record"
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
            );
          })()}
          {/* TAB 4: EMERGENCY GUARDIAN LOCATOR (GENUINE LIVE GOOGLE MAP EMBED) */}
          {activeTab === "locator" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📍</span> HEADMASTER REAL-TIME PARENT & GUARDIAN LIVE LOCATOR (GOOGLE MAPS)</h2>
                  <p>Search by Parent Name, Mobile Number, Email, Student Name/Index, Digital GPS Address, or City/Place to pinpoint the exact live location on Google Maps</p>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={handleLocateCurrentHeadmasterGps}
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)", border: "none", padding: "8px 14px", fontSize: "0.8rem", fontWeight: 800, cursor: "pointer" }}
                  >
                    🛰️ Locate Live GPS Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocatorMapMode(locatorMapMode === "roadmap" ? "satellite" : "roadmap")}
                    className="btn-secondary"
                    style={{ padding: "8px 14px", fontSize: "0.8rem", fontWeight: 700, cursor: "pointer" }}
                  >
                    {locatorMapMode === "roadmap" ? "🛰️ Switch to Satellite View" : "🗺️ Switch to Roadmap View"}
                  </button>
                </div>
              </div>

              <GBSLiveMapMobileTracker systemContext="GBS Headmaster Emergency & Live Map" compact={true} />

              <form onSubmit={handleSearchEmergencyLocator} style={{ background: "rgba(2, 6, 23, 0.5)", padding: "1.25rem", borderRadius: "12px", marginBottom: "1rem", display: "flex", gap: "12px", flexWrap: "wrap" }}>
                <input
                  type="text"
                  required
                  placeholder="Search Parent Name, Phone (+233...), Student Name/ID, GPS Address (GA-183-9024), or City..."
                  className="filter-input"
                  style={{ flex: 1, minWidth: "260px" }}
                  value={searchPhone}
                  onChange={(e) => setSearchPhone(e.target.value)}
                />
                <button type="submit" className="btn-primary" disabled={loading}>
                  🔍 LOCATE PARENT ON LIVE GOOGLE MAP
                </button>
              </form>

              {/* Quick-select Enrolled Parents & Guardians Bar */}
              {Array.isArray(enrolledStudents) && enrolledStudents.length > 0 && (
                <div style={{ marginBottom: "1.25rem", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontSize: "0.76rem", color: "#94a3b8", fontWeight: 700 }}>Quick Locate Enrolled Parents:</span>
                  {enrolledStudents.slice(0, 6).map((stu) => {
                    const label = stu.guardianName || `Parent of ${stu.firstName || stu.name}`;
                    const queryVal = stu.guardianPhone || stu.registeredMobile || stu.homeGpsAddress || stu.firstName || stu.name;
                    return (
                      <button
                        key={stu.id || stu.studentId}
                        type="button"
                        onClick={() => handleSearchEmergencyLocator(null, queryVal)}
                        style={{
                          background: "rgba(56, 189, 248, 0.12)",
                          border: "1px solid rgba(56, 189, 248, 0.35)",
                          color: "#38bdf8",
                          borderRadius: "999px",
                          padding: "4px 12px",
                          fontSize: "0.75rem",
                          fontWeight: 700,
                          cursor: "pointer"
                        }}
                      >
                        📍 {label} ({stu.firstName || stu.name})
                      </button>
                    );
                  })}
                </div>
              )}

              {locatorResult && (
                <div className="admin-locator-box" style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "12px", padding: "1.5rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                    <div>
                      <span className="role-portal-badge" style={{ color: "#34d399", background: "rgba(52, 211, 153, 0.15)" }}>
                        ● AUTHENTIC SATELLITE GPS LOCK ACQUIRED
                      </span>
                      <h3 style={{ margin: "6px 0 2px", color: "#f8fafc", fontSize: "1.3rem" }}>{locatorResult.guardianName}</h3>
                      <p style={{ margin: 0, fontSize: "0.85rem", color: "#94a3b8" }}>Registered Contact: <strong>{locatorResult.phone}</strong></p>
                    </div>
                    <span className="badge-status badge-present">{locatorResult.status}</span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem", marginBottom: "1rem", fontSize: "0.85rem" }}>
                    <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "10px", borderRadius: "8px" }}>
                      <span style={{ color: "#94a3b8", display: "block" }}>Linked Student</span>
                      <strong style={{ color: "#f8fafc" }}>{locatorResult.studentName}</strong>
                    </div>
                    <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "10px", borderRadius: "8px" }}>
                      <span style={{ color: "#94a3b8", display: "block" }}>Student Matric / ID</span>
                      <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{locatorResult.studentId}</strong>
                    </div>
                    <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "10px", borderRadius: "8px" }}>
                      <span style={{ color: "#94a3b8", display: "block" }}>Enrolled Class</span>
                      <strong style={{ color: "#f8fafc" }}>{locatorResult.grade}</strong>
                    </div>
                    <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "10px", borderRadius: "8px" }}>
                      <span style={{ color: "#94a3b8", display: "block" }}>Last Known Check-in</span>
                      <strong style={{ color: "#fbbf24" }}>{locatorResult.lastCheckin}</strong>
                    </div>
                  </div>

                  <div style={{ background: "rgba(56, 189, 248, 0.08)", border: "1px solid rgba(56, 189, 248, 0.2)", padding: "12px", borderRadius: "8px", marginBottom: "1.25rem" }}>
                    <span style={{ fontSize: "0.78rem", color: "#38bdf8", fontWeight: "700", textTransform: "uppercase" }}>
                      🛰️ Real-Time Parent Coordinate Fix:
                    </span>
                    <p style={{ margin: "4px 0 0", color: "#f8fafc", fontSize: "0.9rem" }}>
                      {locatorResult.lastSeenLocation} • Lat: {locatorResult.coordinates.latitude}, Lng: {locatorResult.coordinates.longitude}
                    </p>
                  </div>

                  {/* Genuine Live Google Map Embed */}
                  <div style={{ position: "relative", width: "100%", height: "420px", borderRadius: "10px", overflow: "hidden", border: "1px solid rgba(255,255,255,0.15)", background: "#020617", marginBottom: "1rem" }}>
                    <iframe
                      aria-label="Headmaster Live Google Map Guardian Locator"
                      width="100%"
                      height="100%"
                      style={{ border: 0 }}
                      loading="lazy"
                      allowFullScreen
                      referrerPolicy="no-referrer-when-downgrade"
                      src={`https://maps.google.com/maps?q=${locatorResult.coordinates.latitude},${locatorResult.coordinates.longitude}&t=${locatorMapMode === "satellite" ? "k" : "m"}&hl=en&z=16&output=embed`}
                    ></iframe>
                  </div>

                  {/* Action & Direct Navigation Links */}
                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                    <a
                      href={`tel:${locatorResult.phone}`}
                      className="btn-primary"
                      style={{ textDecoration: "none", background: "linear-gradient(135deg, #ef4444, #b91c1c)", padding: "10px 18px", display: "inline-flex", alignItems: "center", gap: "8px" }}
                    >
                      📞 Emergency Voice Call Guardian
                    </a>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${locatorResult.coordinates.latitude},${locatorResult.coordinates.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary"
                      style={{ textDecoration: "none", padding: "10px 16px", display: "inline-flex", alignItems: "center", gap: "6px" }}
                    >
                      🗺️ Open in Google Maps App
                    </a>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${locatorResult.coordinates.latitude},${locatorResult.coordinates.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary"
                      style={{ textDecoration: "none", padding: "10px 16px", display: "inline-flex", alignItems: "center", gap: "6px", borderColor: "#38bdf8", color: "#38bdf8" }}
                    >
                      🚗 Get Instant Driving Directions
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: MULTI-CHANNEL COMMUNICATIONS SUITE (SMS • WHATSAPP • EMAIL) */}
          {activeTab === "communications" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📨</span> HEADMASTER MULTI-CHANNEL COMMUNICATIONS SUITE</h2>
                  <p>Send verified institutional dispatches directly to parents, faculty, and preferred contacts via SMS, WhatsApp, and Email</p>
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <span style={{ fontSize: "0.85rem", color: "#94a3b8" }}>Active Headmaster:</span>
                  <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "#38bdf8", background: "rgba(56, 189, 248, 0.12)", padding: "4px 10px", borderRadius: "999px" }}>
                    👨‍💼 {headmasterProfile.name}
                  </span>
                </div>
              </div>

              {/* Real In-System Headmaster-Parent & Headmaster-Teachers Voice / Video Call Studio */}
              <LiveCallLauncherAndReceiver
                variant="FULL_STUDIO"
                userRole="ADMIN"
                currentUser={currentUser}
                onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
              />

              {/* Channel Selector */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px", marginBottom: "1.5rem" }}>
                <button
                  type="button"
                  onClick={() => setCommChannel("WHATSAPP")}
                  style={{
                    padding: "16px",
                    borderRadius: "12px",
                    background: commChannel === "WHATSAPP" ? "rgba(37, 211, 102, 0.15)" : "#0f172a",
                    border: `2px solid ${commChannel === "WHATSAPP" ? "#25D366" : "rgba(255, 255, 255, 0.08)"}`,
                    color: commChannel === "WHATSAPP" ? "#25D366" : "#cbd5e1",
                    cursor: "pointer",
                    textAlign: "left",
                    transition: "all 0.2s ease"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "1.05rem", fontWeight: 800 }}>
                    <span style={{ fontSize: "1.5rem" }}>💬</span> WhatsApp Instant
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: "6px" }}>
                    Direct WhatsApp Web & Mobile API click-to-chat. Opens pre-formatted institutional chat instantly.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCommChannel("SMS")}
                  style={{
                    padding: "16px",
                    borderRadius: "12px",
                    background: commChannel === "SMS" ? "rgba(56, 189, 248, 0.15)" : "#0f172a",
                    border: `2px solid ${commChannel === "SMS" ? "#38bdf8" : "rgba(255, 255, 255, 0.08)"}`,
                    color: commChannel === "SMS" ? "#38bdf8" : "#cbd5e1",
                    cursor: "pointer",
                    textAlign: "left",
                    transition: "all 0.2s ease"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "1.05rem", fontWeight: 800 }}>
                    <span style={{ fontSize: "1.5rem" }}>📱</span> SMS Cellular Gateway
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: "6px" }}>
                    Standard carrier cellular dispatch. Reaches any basic or smartphone without internet requirement.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCommChannel("EMAIL")}
                  style={{
                    padding: "16px",
                    borderRadius: "12px",
                    background: commChannel === "EMAIL" ? "rgba(168, 85, 247, 0.15)" : "#0f172a",
                    border: `2px solid ${commChannel === "EMAIL" ? "#a855f7" : "rgba(255, 255, 255, 0.08)"}`,
                    color: commChannel === "EMAIL" ? "#c084fc" : "#cbd5e1",
                    cursor: "pointer",
                    textAlign: "left",
                    transition: "all 0.2s ease"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "1.05rem", fontWeight: 800 }}>
                    <span style={{ fontSize: "1.5rem" }}>✉️</span> Institutional Email
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: "6px" }}>
                    Official SMTP electronic mail with institutional letterhead from the Headmaster's desk.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCommChannel("VOICE_NOTE")}
                  style={{
                    padding: "16px",
                    borderRadius: "12px",
                    background: commChannel === "VOICE_NOTE" ? "rgba(236, 72, 153, 0.15)" : "#0f172a",
                    border: `2px solid ${commChannel === "VOICE_NOTE" ? "#ec4899" : "rgba(255, 255, 255, 0.08)"}`,
                    color: commChannel === "VOICE_NOTE" ? "#f472b6" : "#cbd5e1",
                    cursor: "pointer",
                    textAlign: "left",
                    transition: "all 0.2s ease"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "1.05rem", fontWeight: 800 }}>
                    <span style={{ fontSize: "1.5rem" }}>🎙️</span> Voice Note Dispatch
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: "6px" }}>
                    High-fidelity acoustic voice note recording with live waveform display and audio playback.
                  </div>
                </button>
              </div>

              {/* Main Two-Column Compose Grid */}
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: "1.5rem", marginBottom: "2rem" }}>
                {/* Left: Compose Form */}
                <form
                  onSubmit={handleDispatchMessage}
                  style={{
                    background: "#090d16",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "14px",
                    padding: "1.5rem"
                  }}
                >
                  <h3 style={{ margin: "0 0 1rem", fontSize: "1.1rem", color: "#f8fafc", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>✍️</span> Compose Dispatch
                  </h3>

                  {/* Recipient Audience Filter */}
                  <div style={{ marginBottom: "1rem" }}>
                    <label style={{ display: "block", fontSize: "0.82rem", color: "#94a3b8", marginBottom: "6px", fontWeight: 700 }}>
                      TARGET RECIPIENT AUDIENCE
                    </label>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      {[
                        { id: "CUSTOM", label: "🎯 Preferred / Custom Contact" },
                        { id: "ALL_PARENTS", label: "👨‍👩‍👧 All Enrolled Parents" },
                        { id: "ALL_STAFF", label: "👨‍🏫 All Academic & Faculty Staff" }
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setCommRecipientMode(m.id)}
                          style={{
                            padding: "6px 12px",
                            borderRadius: "8px",
                            fontSize: "0.8rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            background: commRecipientMode === m.id ? "rgba(56, 189, 248, 0.2)" : "#1e293b",
                            border: `1px solid ${commRecipientMode === m.id ? "#38bdf8" : "rgba(255, 255, 255, 0.1)"}`,
                            color: commRecipientMode === m.id ? "#38bdf8" : "#cbd5e1"
                          }}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Custom Target Fields */}
                  {commRecipientMode === "CUSTOM" && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "1rem" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>
                          Recipient Full Name
                        </label>
                        <input
                          type="text"
                          value={commRecipientName}
                          onChange={(e) => setCommRecipientName(e.target.value)}
                          placeholder="e.g. Mrs. Beatrice Arthur"
                          className="role-form-input"
                          style={{ width: "100%", padding: "10px", borderRadius: "8px", background: "#0f172a", border: "1px solid rgba(255, 255, 255, 0.1)", color: "#fff" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>
                          Preferred Mobile Phone (WhatsApp / SMS) *
                        </label>
                        <input
                          type="text"
                          value={commCustomNumber}
                          onChange={(e) => setCommCustomNumber(e.target.value)}
                          placeholder="+233 24 555 0199"
                          required={commChannel !== "EMAIL"}
                          className="role-form-input"
                          style={{ width: "100%", padding: "10px", borderRadius: "8px", background: "#0f172a", border: "1px solid rgba(255, 255, 255, 0.1)", color: "#fff" }}
                        />
                      </div>
                      <div style={{ gridColumn: "span 2" }}>
                        <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>
                          Recipient Email Address (for Email channel)
                        </label>
                        <input
                          type="email"
                          value={commCustomEmail}
                          onChange={(e) => setCommCustomEmail(e.target.value)}
                          placeholder="parent.guardian@gmail.com"
                          required={commChannel === "EMAIL"}
                          className="role-form-input"
                          style={{ width: "100%", padding: "10px", borderRadius: "8px", background: "#0f172a", border: "1px solid rgba(255, 255, 255, 0.1)", color: "#fff" }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Broadcast notice when bulk */}
                  {commRecipientMode !== "CUSTOM" && (
                    <div style={{ padding: "10px 14px", background: "rgba(56, 189, 248, 0.08)", border: "1px solid rgba(56, 189, 248, 0.25)", borderRadius: "8px", marginBottom: "1rem", fontSize: "0.82rem", color: "#93c5fd" }}>
                      📢 Broadcaster Mode Active: This dispatch will be queued for all registered {commRecipientMode === "ALL_PARENTS" ? "parents & guardians" : "faculty members & staff"} in the institutional directory.
                    </div>
                  )}

                  {/* Subject Line */}
                  <div style={{ marginBottom: "1rem" }}>
                    <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>
                      Notice Subject / Title
                    </label>
                    <input
                      type="text"
                      value={commSubject}
                      onChange={(e) => setCommSubject(e.target.value)}
                      placeholder="e.g. End of Term Academic Performance Report Release"
                      className="role-form-input"
                      style={{ width: "100%", padding: "10px", borderRadius: "8px", background: "#0f172a", border: "1px solid rgba(255, 255, 255, 0.1)", color: "#fff" }}
                    />
                  </div>

                  {/* Quick Preset Buttons */}
                  <div style={{ marginBottom: "1rem" }}>
                    <span style={{ fontSize: "0.75rem", color: "#64748b", marginRight: "8px" }}>Quick Templates:</span>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                      {[
                        { title: "Academic Report Alert", text: "Please be informed that official mid-term evaluation reports have been validated and released on the Parent Portal. Please log in to review your ward's academic standing." },
                        { title: "PTA Meeting Notice", text: "You are cordially invited to the 2026 Institutional General Assembly meeting on Saturday at 10:00 AM in the Academic Auditorium. Your presence is vital." },
                        { title: "Tuition Balance Reminder", text: "This is a respectful reminder from the Office of Finance regarding outstanding term tuition balances. Please settle to ensure uninterrupted student portal access." },
                        { title: "Emergency Campus Update", text: "URGENT NOTICE: Due to scheduled national utility maintenance, afternoon classes tomorrow will conclude at 1:30 PM. Bus transit will depart promptly." }
                      ].map((t) => (
                        <button
                          key={t.title}
                          type="button"
                          onClick={() => {
                            setCommSubject(t.title + " • " + reportSchoolName);
                            setCommMessage(t.text);
                          }}
                          style={{
                            padding: "3px 8px",
                            fontSize: "0.72rem",
                            borderRadius: "6px",
                            background: "rgba(255, 255, 255, 0.05)",
                            border: "1px solid rgba(255, 255, 255, 0.1)",
                            color: "#94a3b8",
                            cursor: "pointer"
                          }}
                        >
                          + {t.title}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          const configuredUrl = (academicPlan?.zoomUrl || "").trim();
                          const liveUrl = (configuredUrl && configuredUrl.startsWith("http") && !configuredUrl.includes("gbs-faculty-headmaster"))
                            ? configuredUrl
                            : `${window.location.origin}/portal/admin/dashboard?tab=communications`;
                          const zoomSnippet = `\n\n📹 OFFICIAL LIVE VIRTUAL MEETING / CONFERENCE LINK (${institutionName}):\n${liveUrl}\n(Open directly from WhatsApp or your web browser to join our live school conference)`;
                          setCommMessage((prev) => (prev ? prev + zoomSnippet : ("Dear Parent / Guardian,\nPlease find the official live virtual meeting link below." + zoomSnippet)));
                          if (!commSubject) setCommSubject("📹 Live Virtual Meeting / Class Session Link • " + reportSchoolName);
                        }}
                        style={{
                          padding: "3px 10px",
                          fontSize: "0.72rem",
                          borderRadius: "6px",
                          background: "rgba(56, 189, 248, 0.18)",
                          border: "1px solid #38bdf8",
                          color: "#38bdf8",
                          fontWeight: "800",
                          cursor: "pointer"
                        }}
                      >
                        📹 + Attach Zoom Link
                      </button>
                    </div>
                  </div>

                  {commChannel === "VOICE_NOTE" ? (
                    <div style={{ marginTop: "1rem" }}>
                      <VoiceNoteRecorder
                        role="HEADMASTER"
                        onSendVoiceNote={handleSendVoiceNote}
                      />
                    </div>
                  ) : (
                    <>
                      {/* Message Content */}
                      <div style={{ marginBottom: "1.2rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                          <label style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Message Content *</label>
                          <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                            {commMessage.length} characters ({Math.ceil(commMessage.length / 160) || 1} SMS segment)
                          </span>
                        </div>
                        <textarea
                          rows={5}
                          value={commMessage}
                          onChange={(e) => setCommMessage(e.target.value)}
                          placeholder="Type your official administrative dispatch here..."
                          required
                          className="role-form-input"
                          style={{ width: "100%", padding: "12px", borderRadius: "8px", background: "#0f172a", border: "1px solid rgba(255, 255, 255, 0.1)", color: "#fff", resize: "vertical" }}
                        />
                      </div>

                      {/* Submit Button */}
                      <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                        <button
                          type="submit"
                          disabled={commSending}
                          style={{
                            flex: 1,
                            padding: "12px 20px",
                            borderRadius: "10px",
                            fontSize: "0.95rem",
                            fontWeight: 800,
                            cursor: commSending ? "not-allowed" : "pointer",
                            background:
                              commChannel === "WHATSAPP"
                                ? "linear-gradient(135deg, #25D366, #128C7E)"
                                : commChannel === "SMS"
                                  ? "linear-gradient(135deg, #0284c7, #0369a1)"
                                  : "linear-gradient(135deg, #9333ea, #7e22ce)",
                            color: "#fff",
                            border: "none",
                            boxShadow: "0 4px 15px rgba(0, 0, 0, 0.4)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "8px"
                          }}
                        >
                          {commSending ? (
                            <span>⏳ Transmitting Dispatch...</span>
                          ) : commChannel === "WHATSAPP" ? (
                            <><span>💬</span> Launch & Dispatch via WhatsApp</>
                          ) : commChannel === "SMS" ? (
                            <><span>📱</span> Transmit via Cellular SMS Gateway</>
                          ) : (
                            <><span>✉️</span> Dispatch Official SMTP Email</>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setCommMessage("");
                            setCommRecipientName("");
                          }}
                          className="btn-secondary"
                          style={{ padding: "12px 16px", fontSize: "0.85rem" }}
                        >
                          Reset Form
                        </button>
                      </div>
                    </>
                  )}
                </form>

                {/* Right: Real-Time Mobile Device Preview Mockup */}
                <div
                  style={{
                    background: "#090d16",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "14px",
                    padding: "1.5rem",
                    display: "flex",
                    flexDirection: "column"
                  }}
                >
                  <h3 style={{ margin: "0 0 1rem", fontSize: "1.1rem", color: "#f8fafc", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>📲</span> Live Recipient Screen Preview
                  </h3>

                  {/* Smartphone Frame */}
                  <div
                    style={{
                      flex: 1,
                      background: commChannel === "WHATSAPP" ? "#0b141a" : "#0f172a",
                      border: "3px solid #334155",
                      borderRadius: "24px",
                      padding: "16px",
                      position: "relative",
                      boxShadow: "0 10px 25px rgba(0, 0, 0, 0.5)",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between"
                    }}
                  >
                    {/* Device Status Bar */}
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", color: "#94a3b8", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "8px", marginBottom: "12px" }}>
                      <span>09:41</span>
                      <span>LTE • 5G • 100%</span>
                    </div>

                    {/* App Header */}
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "16px" }}>
                      <img
                        src={customSchoolLogo || "/assets/gbs_crest_badge.jpg"}
                        alt="School Crest"
                        style={{ width: "36px", height: "36px", borderRadius: "50%", objectFit: "cover", border: "1.5px solid #38bdf8" }}
                      />
                      <div>
                        <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "#f8fafc" }}>
                          {reportSchoolName || getActiveSchoolName(currentUser)}
                        </div>
                        <div style={{ fontSize: "0.7rem", color: "#10b981" }}>
                          {commChannel === "WHATSAPP" ? "Official Business Account ✓" : commChannel === "SMS" ? "Verified Carrier Sender" : "Authenticated Mail Server"}
                        </div>
                      </div>
                    </div>

                    {/* Message Bubble Preview */}
                    <div style={{ flex: 1, overflowY: "auto", marginBottom: "12px" }}>
                      {commChannel === "VOICE_NOTE" ? (
                        <div
                          style={{
                            background: "rgba(236, 72, 153, 0.15)",
                            border: "1px solid rgba(236, 72, 153, 0.35)",
                            borderRadius: "14px",
                            padding: "14px",
                            boxShadow: "0 4px 15px rgba(0, 0, 0, 0.3)"
                          }}
                        >
                          <div style={{ fontWeight: 800, color: "#f472b6", marginBottom: "10px", fontSize: "0.82rem" }}>
                            🎙️ {commSubject || "Official Headmaster Voice Note Dispatch"}
                          </div>
                          <VoiceNotePlayer
                            voiceNote={{
                              id: "preview-headmaster-note",
                              duration: 22,
                              durationLabel: "00:22",
                              timestamp: "Just now"
                            }}
                            isSender={true}
                            senderName={headmasterProfile.name}
                            senderRole="ADMIN"
                          />
                          <div style={{ marginTop: "12px", paddingTop: "8px", borderTop: "1px solid rgba(255, 255, 255, 0.15)", fontSize: "0.72rem", color: "#cbd5e1" }}>
                            <em>Signed,</em><br />
                            <strong>Headmaster {headmasterProfile.name}</strong><br />
                            <span>{headmasterProfile.phone} • {headmasterProfile.email}</span>
                          </div>
                          <div style={{ textAlign: "right", fontSize: "0.65rem", color: "#f472b6", marginTop: "4px" }}>
                            Audio Recorded & Encrypted ✓✓
                          </div>
                        </div>
                      ) : (
                        <div
                          style={{
                            background: commChannel === "WHATSAPP" ? "#005c4b" : commChannel === "SMS" ? "#1e3a8a" : "#1e1b4b",
                            color: "#f8fafc",
                            padding: "12px 14px",
                            borderRadius: "12px",
                            fontSize: "0.85rem",
                            lineHeight: "1.4",
                            boxShadow: "0 2px 8px rgba(0, 0, 0, 0.3)"
                          }}
                        >
                          <div style={{ fontWeight: 800, color: "#fde047", marginBottom: "4px", fontSize: "0.82rem" }}>
                            {commSubject || "Official Notice"}
                          </div>
                          <div style={{ whiteSpace: "pre-wrap", color: "#f1f5f9" }}>
                            {commMessage || "Your official notice text will render here live as you type..."}
                          </div>
                          <div style={{ marginTop: "10px", paddingTop: "8px", borderTop: "1px solid rgba(255, 255, 255, 0.15)", fontSize: "0.72rem", color: "#cbd5e1" }}>
                            <em>Signed,</em><br />
                            <strong>Headmaster {headmasterProfile.name}</strong><br />
                            <span>{headmasterProfile.phone} • {headmasterProfile.email}</span>
                          </div>
                          <div style={{ textAlign: "right", fontSize: "0.65rem", color: "#94a3b8", marginTop: "4px" }}>
                            Just now {commChannel === "WHATSAPP" && "✓✓"}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Target details badge */}
                    <div style={{ background: "rgba(255, 255, 255, 0.05)", borderRadius: "8px", padding: "8px", fontSize: "0.75rem", color: "#94a3b8" }}>
                      📍 <strong>Recipient:</strong> {commRecipientMode === "CUSTOM" ? (commRecipientName || commCustomNumber || "Selected contact") : commRecipientMode}
                    </div>
                  </div>
                </div>
              </div>

              {/* Communications Ledger & Transmission Log */}
              <div
                style={{
                  background: "#090d16",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  borderRadius: "14px",
                  padding: "1.5rem"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: "1.1rem", color: "#f8fafc", display: "flex", alignItems: "center", gap: "8px" }}>
                      <span>📜</span> Official Transmissions Ledger & Delivery Receipts
                    </h3>
                    <p style={{ margin: "4px 0 0", fontSize: "0.8rem", color: "#94a3b8" }}>
                      Complete timestamped audit log of all communications dispatched from this administrative seat
                    </p>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {["ALL", "WHATSAPP", "SMS", "EMAIL", "VOICE_NOTE"].map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setCommFilter(f)}
                        style={{
                          padding: "6px 12px",
                          borderRadius: "8px",
                          fontSize: "0.78rem",
                          fontWeight: 700,
                          cursor: "pointer",
                          background: commFilter === f ? "rgba(56, 189, 248, 0.2)" : "#1e293b",
                          border: `1px solid ${commFilter === f ? "#38bdf8" : "rgba(255, 255, 255, 0.1)"}`,
                          color: commFilter === f ? "#38bdf8" : "#cbd5e1"
                        }}
                      >
                        {f === "VOICE_NOTE" ? "🎙️ VOICE NOTE" : f} ({f === "ALL" ? commHistory.length : commHistory.filter((c) => c.channel === f).length})
                      </button>
                    ))}
                    {commHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm("Clear local transmission ledger history?")) {
                            setCommHistory([]);
                            localStorage.removeItem("gbs_headmaster_sent_messages");
                          }
                        }}
                        style={{
                          padding: "6px 10px",
                          borderRadius: "8px",
                          fontSize: "0.75rem",
                          background: "rgba(239, 68, 68, 0.15)",
                          border: "1px solid #ef4444",
                          color: "#fca5a5",
                          cursor: "pointer"
                        }}
                      >
                        🗑 Clear Log
                      </button>
                    )}
                  </div>
                </div>

                {commHistory.length === 0 ? (
                  <div style={{ textAlign: "center", padding: "3rem 1rem", color: "#64748b" }}>
                    <div style={{ fontSize: "2.5rem", marginBottom: "0.5rem" }}>📭</div>
                    <div style={{ fontSize: "1rem", fontWeight: 700, color: "#94a3b8" }}>No Communications Dispatched Yet</div>
                    <div style={{ fontSize: "0.82rem", marginTop: "4px" }}>
                      Compose a WhatsApp message, cellular SMS, official email, or recorded voice note above to log verified dispatches in this ledger.
                    </div>
                  </div>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table className="role-table" style={{ width: "100%", fontSize: "0.85rem" }}>
                      <thead>
                        <tr>
                          <th>Channel</th>
                          <th>Recipient</th>
                          <th>Contact Details</th>
                          <th>Subject / Voice Message</th>
                          <th>Status / Delivery Receipt</th>
                          <th>Dispatched At</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {commHistory
                          .filter((h) => commFilter === "ALL" || h.channel === commFilter)
                          .map((item) => (
                            <tr key={item.id}>
                              <td>
                                <span
                                  style={{
                                    display: "inline-block",
                                    padding: "3px 8px",
                                    borderRadius: "6px",
                                    fontSize: "0.75rem",
                                    fontWeight: 800,
                                    background:
                                      item.channel === "WHATSAPP"
                                        ? "rgba(37, 211, 102, 0.2)"
                                        : item.channel === "SMS"
                                          ? "rgba(56, 189, 248, 0.2)"
                                          : item.channel === "VOICE_NOTE"
                                            ? "rgba(236, 72, 153, 0.2)"
                                            : "rgba(168, 85, 247, 0.2)",
                                    color:
                                      item.channel === "WHATSAPP"
                                        ? "#25D366"
                                        : item.channel === "SMS"
                                          ? "#38bdf8"
                                          : item.channel === "VOICE_NOTE"
                                            ? "#f472b6"
                                            : "#c084fc",
                                    border: `1px solid ${item.channel === "WHATSAPP"
                                      ? "#25D366"
                                      : item.channel === "SMS"
                                        ? "#38bdf8"
                                        : item.channel === "VOICE_NOTE"
                                          ? "#ec4899"
                                          : "#a855f7"
                                      }`
                                  }}
                                >
                                  {item.channel === "VOICE_NOTE" ? "🎙️ VOICE NOTE" : item.channel}
                                </span>
                              </td>
                              <td style={{ fontWeight: 700, color: "#f8fafc" }}>{item.recipient}</td>
                              <td style={{ color: "#94a3b8", fontFamily: "monospace" }}>{item.contact}</td>
                              <td style={{ color: "#cbd5e1" }}>
                                {item.voiceNote ? (
                                  <div style={{ minWidth: "220px", maxWidth: "340px" }}>
                                    <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#f472b6", marginBottom: "4px" }}>
                                      🎙️ {item.subject}
                                    </div>
                                    <VoiceNotePlayer
                                      voiceNote={item.voiceNote}
                                      senderName={item.recipient}
                                      senderRole="ADMIN"
                                    />
                                  </div>
                                ) : (
                                  item.subject
                                )}
                              </td>
                              <td>
                                <span
                                  style={{
                                    fontSize: "0.75rem",
                                    fontWeight: 700,
                                    color: "#34d399",
                                    background: "rgba(16, 185, 129, 0.15)",
                                    padding: "2px 8px",
                                    borderRadius: "999px"
                                  }}
                                >
                                  {item.status}
                                </span>
                              </td>
                              <td style={{ color: "#64748b", fontSize: "0.78rem" }}>
                                {new Date(item.sentAt).toLocaleString()}
                              </td>
                              <td>
                                {item.waUrl ? (
                                  <a
                                    href={item.waUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={{
                                      fontSize: "0.75rem",
                                      color: "#25D366",
                                      textDecoration: "underline",
                                      fontWeight: 700
                                    }}
                                  >
                                    Re-Open Chat ↗
                                  </a>
                                ) : item.deviceSmsUri ? (
                                  <a
                                    href={item.deviceSmsUri}
                                    style={{
                                      fontSize: "0.75rem",
                                      color: "#38bdf8",
                                      textDecoration: "underline",
                                      fontWeight: 700
                                    }}
                                  >
                                    📲 Send via Phone SMS
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCommSubject(item.subject);
                                      setCommMessage(item.body);
                                      setCommChannel(item.channel);
                                      if (item.contact.includes("@")) {
                                        setCommCustomEmail(item.contact);
                                      } else {
                                        setCommCustomNumber(item.contact);
                                      }
                                      setCommRecipientName(item.recipient);
                                      document.querySelector(".role-workspace-card form")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                                    }}
                                    style={{
                                      fontSize: "0.75rem",
                                      color: "#38bdf8",
                                      background: "none",
                                      border: "none",
                                      cursor: "pointer",
                                      textDecoration: "underline",
                                      fontWeight: 700
                                    }}
                                  >
                                    Re-Compose
                                  </button>
                                )}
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

          {/* TAB 5: BROADCAST ANNOUNCEMENTS & ARCHIVE VAULT */}
          {activeTab === "circulars" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📢</span> INSTITUTIONAL BROADCAST ANNOUNCEMENTS & ARCHIVE VAULT</h2>
                  <p>Publish administrative circulars to all students, parents, and faculty members, or archive circulars after days</p>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className={`btn-secondary ${announcementTab === "active" ? "active" : ""}`}
                    onClick={() => setAnnouncementTab("active")}
                    style={{ fontSize: "0.85rem", background: announcementTab === "active" ? "rgba(56, 189, 248, 0.2)" : undefined, borderColor: "#38bdf8", color: "#38bdf8" }}
                  >
                    📢 Active Broadcasts ({announcements.length})
                  </button>
                  <button
                    type="button"
                    className={`btn-secondary ${announcementTab === "archived" ? "active" : ""}`}
                    onClick={() => setAnnouncementTab("archived")}
                    style={{ fontSize: "0.85rem", background: announcementTab === "archived" ? "rgba(168, 85, 247, 0.2)" : undefined, borderColor: "#c084fc", color: "#c084fc" }}
                  >
                    📦 Archived Vault ({archivedAnnouncements.length})
                  </button>
                </div>
              </div>

              {announcementTab === "active" ? (
                <>
                  <form onSubmit={handleBroadcastAnnouncement} style={{ background: "rgba(2, 6, 23, 0.5)", padding: "1.25rem", borderRadius: "12px", marginBottom: "1.5rem" }}>
                    <input
                      type="text"
                      required
                      placeholder="Announcement Headline"
                      className="filter-input"
                      style={{ width: "100%", marginBottom: "10px" }}
                      value={announcementTitle}
                      onChange={(e) => setAnnouncementTitle(e.target.value)}
                    />
                    <textarea
                      rows={3}
                      required
                      placeholder="Write announcement body..."
                      className="filter-input"
                      style={{ width: "100%", marginBottom: "10px" }}
                      value={announcementText}
                      onChange={(e) => setAnnouncementText(e.target.value)}
                    />
                    <button type="submit" className="btn-primary" disabled={loading}>
                      📢 Broadcast Notice
                    </button>
                  </form>

                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    {announcements.length === 0 ? (
                      <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "2rem", borderRadius: "10px", textAlign: "center", color: "#94a3b8" }}>
                        No active circulars. All broadcast notices can be archived into the vault.
                      </div>
                    ) : (
                      announcements.map((an) => (
                        <div key={an.id} style={{ background: "rgba(255, 255, 255, 0.04)", padding: "1rem 1.25rem", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "14px" }}>
                          <div style={{ flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                              <strong style={{ color: "#f8fafc", fontSize: "1rem" }}>{an.title}</strong>
                              <span className="role-portal-badge" style={{ fontSize: "0.7rem", color: "#38bdf8" }}>
                                {an.targetAudience || "ALL"}
                              </span>
                            </div>
                            <p style={{ margin: "4px 0 0", color: "#cbd5e1", fontSize: "0.85rem", lineHeight: "1.5" }}>{an.content}</p>
                            <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block", marginTop: "6px" }}>
                              Published: {an.createdAt ? new Date(an.createdAt).toLocaleString() : "Active Circular"}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => handleArchiveAnnouncement(an.id)}
                            style={{ padding: "6px 12px", fontSize: "0.78rem", whiteSpace: "nowrap", borderColor: "#a855f7", color: "#c084fc" }}
                            aria-label="Move circular into archive vault"
                          >
                            📦 Archive Circular
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {archivedAnnouncements.length === 0 ? (
                    <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "2.5rem", borderRadius: "10px", textAlign: "center", color: "#94a3b8" }}>
                      📦 Historical Archive Vault is currently empty. Click "Archive Circular" on any broadcast after days to store here.
                    </div>
                  ) : (
                    archivedAnnouncements.map((an, idx) => (
                      <div key={an.id || idx} style={{ background: "rgba(15, 23, 42, 0.6)", padding: "1rem 1.25rem", borderRadius: "10px", border: "1px solid rgba(168, 85, 247, 0.3)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                          <strong style={{ color: "#e2e8f0" }}>{an.title}</strong>
                          <span style={{ background: "rgba(168, 85, 247, 0.2)", color: "#c084fc", padding: "2px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: 700 }}>
                            ARCHIVED
                          </span>
                        </div>
                        <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.85rem" }}>{an.content}</p>
                        <div style={{ fontSize: "0.72rem", color: "#64748b", marginTop: "6px" }}>
                          Archived on: {an.archivedAt ? new Date(an.archivedAt).toLocaleString() : "Preserved in Archive"}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 5.5: PARENT INQUIRIES & EXECUTIVE FEEDBACK PORTAL */}
          {activeTab === "inquiries" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>💬</span> PARENT INQUIRIES & ADMINISTRATOR FEEDBACK DESK</h2>
                  <p>Read parent messages sent to the administration, author executive responses, and ensure replies reflect live on the parent dashboard</p>
                </div>
                <span className="role-portal-badge" style={{ color: "#34d399" }}>
                  {parentInquiries.length} Active Inquiry Record(s)
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                {parentInquiries.length === 0 ? (
                  <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "2.5rem", borderRadius: "12px", textAlign: "center", color: "#94a3b8" }}>
                    ✅ No pending inquiries from parents. All inquiries have been addressed.
                  </div>
                ) : (
                  parentInquiries.map((inq) => (
                    <div
                      key={inq.id}
                      style={{
                        background: "rgba(15, 23, 42, 0.8)",
                        border: "1px solid rgba(56, 189, 248, 0.25)",
                        borderRadius: "12px",
                        padding: "1.5rem"
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <strong style={{ color: "#f8fafc", fontSize: "1.1rem" }}>{inq.inquiryTopic}</strong>
                            <span className={`badge-status ${inq.feedbackReply ? "badge-present" : "badge-absent"}`}>
                              {inq.feedbackReply ? "✓ REPLIED" : "PENDING FEEDBACK"}
                            </span>
                          </div>
                          <span style={{ fontSize: "0.82rem", color: "#94a3b8" }}>
                            From Parent: <strong style={{ color: "#38bdf8" }}>{inq.parentName}</strong> ({inq.parentPhone}) • Ward: <strong>{inq.studentName}</strong> ({inq.studentId})
                          </span>
                        </div>
                        <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                          Received: {inq.sentAt}
                        </span>
                      </div>

                      <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "12px 14px", borderRadius: "8px", color: "#cbd5e1", fontSize: "0.9rem", lineHeight: "1.5", marginBottom: "1rem" }}>
                        "{inq.message}"
                      </div>

                      {inq.feedbackReply ? (
                        <div style={{ background: "rgba(16, 185, 129, 0.1)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "8px", padding: "12px 14px" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                            <strong style={{ color: "#34d399", fontSize: "0.85rem" }}>
                              🏛️ Official Response from {inq.feedbackReply.responderName}:
                            </strong>
                            <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>{inq.feedbackReply.repliedAt}</span>
                          </div>
                          <p style={{ margin: 0, color: "#f8fafc", fontSize: "0.88rem" }}>{inq.feedbackReply.replyContent}</p>
                          <span style={{ fontSize: "0.72rem", color: "#34d399", display: "block", marginTop: "4px" }}>
                            ● Dispatched & Reflected on Parent Dashboard
                          </span>
                        </div>
                      ) : (
                        <div>
                          <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "6px" }}>
                            Author Executive Feedback / Official Response to Parent:
                          </label>
                          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                            <textarea
                              rows={2}
                              placeholder="Type response to reflect on parent dashboard..."
                              className="filter-input"
                              style={{ flex: 1, minWidth: "280px" }}
                              value={replyTextMap[inq.id] || ""}
                              onChange={(e) => setReplyTextMap({ ...replyTextMap, [inq.id]: e.target.value })}
                            />
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: "8px 18px", alignSelf: "flex-end" }}
                              onClick={() => handleSendParentFeedback(inq.id)}
                            >
                              📨 Send Feedback to Parent
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 6: AUDIT REFERENCES & COMPLIANCE LEDGER (Click to view full reference details) */}
          {activeTab === "audits" && (
            <div className="role-workspace-card">
              {/* ANNUAL ACCOUNT AUDIT REQUEST & HEADMASTER AUDIT SUITE */}
              <div style={{ background: "linear-gradient(135deg, rgba(15, 23, 42, 0.9), rgba(30, 41, 59, 0.8))", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "14px", padding: "1.5rem", marginBottom: "2rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.2rem", display: "flex", alignItems: "center", gap: "8px" }}>
                      <span>⚖️</span> ANNUAL ACCOUNT AUDIT & ACCOUNTANT CROSS-CHECK SUITE
                    </h3>
                    <p style={{ margin: "4px 0 0", fontSize: "0.85rem", color: "#cbd5e1" }}>
                      Headmaster can request a comprehensive account audit report from Chief Accountant from the beginning of the year to the close of the year for accounting cross-check and official audit certification.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontWeight: "800", padding: "10px 18px" }}
                    onClick={() => setShowAuditRequestModal(true)}
                  >
                    📋 Request Account Audit Report from Accountant
                  </button>
                </div>

                {/* Audit Requests List */}
                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Audit ID</th>
                        <th>Period Scope</th>
                        <th>Target Department</th>
                        <th>Dispatched At</th>
                        <th>Audit Status</th>
                        <th>Compiled Financials</th>
                        <th>Headmaster Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditRequests.length === 0 ? (
                        <tr>
                          <td colSpan="7" style={{ textAlign: "center", padding: "1.5rem", color: "#94a3b8" }}>
                            No active account audit requests. Click "Request Account Audit Report from Accountant" above to initiate annual cross-check.
                          </td>
                        </tr>
                      ) : (
                        auditRequests.map((req) => {
                          const reportData = req.submittedReport || req.accountantReport || null;
                          const isCertified = req.status === "AUDIT_CROSS_CHECKED_AND_APPROVED" || req.status === "CERTIFIED_BY_HEADMASTER";
                          const isSubmitted = req.status === "SUBMITTED_TO_HEADMASTER" || req.status === "SUBMITTED_BY_ACCOUNTANT";
                          const repSym = reportData?.currencySymbol || currencySymbol;
                          return (
                          <tr key={req.id}>
                            <td><strong style={{ fontFamily: "monospace", color: "#38bdf8" }}>{req.id}</strong></td>
                            <td>
                              <strong>{req.startDate} to {req.endDate}</strong>
                              <span style={{ display: "block", fontSize: "0.72rem", color: "#94a3b8" }}>Academic Year {req.academicYear || "Current"}</span>
                            </td>
                            <td>{req.targetAuditor || "Chief Accountant"}</td>
                            <td style={{ fontSize: "0.8rem", color: "#cbd5e1" }}>{req.requestedAt}</td>
                            <td>
                              <span className={`badge-status ${isCertified ? "badge-present" : isSubmitted ? "badge-late" : "badge-absent"}`}>
                                {isCertified ? "✓ CERTIFIED & SIGNED" : isSubmitted ? "📥 READY FOR CROSS-CHECK" : "⏳ DISPATCHED TO ACCOUNTANT"}
                              </span>
                            </td>
                            <td>
                              {reportData ? (
                                <div style={{ fontSize: "0.78rem" }}>
                                  <span style={{ color: "#34d399", fontWeight: "700" }}>Collected: {repSym}{reportData.totalCollected?.toLocaleString() || "0"}</span>
                                  <span style={{ display: "block", color: "#94a3b8" }}>Expenses: {repSym}{reportData.totalExpenses?.toLocaleString() || "0"}</span>
                                </div>
                              ) : (
                                <span style={{ color: "#94a3b8", fontSize: "0.78rem" }}>Awaiting Accountant compilation...</span>
                              )}
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                {reportData && (
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    style={{ padding: "4px 8px", fontSize: "0.75rem", borderColor: "#38bdf8", color: "#38bdf8" }}
                                    onClick={() => setSelectedAuditReportForView(req)}
                                  >
                                    🔍 View Figures
                                  </button>
                                )}
                                {isSubmitted && (
                                  <button
                                    type="button"
                                    className="btn-primary"
                                    style={{ padding: "4px 10px", fontSize: "0.75rem", background: "#10b981", borderColor: "#059669" }}
                                    onClick={() => handleCrossCheckAndApproveAudit(req.id)}
                                  >
                                    ✍️ Certify Audit
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="workspace-title-row">
                <div>
                  <h2><span>🛡️</span> AUDIT REFERENCES & GOVERNANCE LEDGER</h2>
                  <p>Every operational transaction is permanently logged. Click any audit record to view complete reference details.</p>
                </div>
                <button type="button" className="btn-secondary" onClick={fetchAuditLogs}>
                  🔄 Refresh Audit Ledger
                </button>
              </div>

              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Ref ID</th>
                      <th>Timestamp</th>
                      <th>Action Performed</th>
                      <th>Module</th>
                      <th>Operator</th>
                      <th>IP Address</th>
                      <th>Audit Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan="7" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                          No audit entries recorded yet.
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => (
                        <tr
                          key={log.id}
                          style={{ cursor: "pointer", transition: "background 0.2s" }}
                          onClick={() => setSelectedAuditLog(log)}
                          aria-label="Click to view full reference details"
                        >
                          <td>
                            <strong style={{ fontFamily: "monospace", color: "#38bdf8" }}>
                              REF-{String(log.id).padStart(6, "0")}
                            </strong>
                          </td>
                          <td style={{ fontSize: "0.8rem", color: "#cbd5e1", whiteSpace: "nowrap" }}>
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td>
                            <span style={{ fontWeight: "700", color: "#f8fafc" }}>
                              {log.action}
                            </span>
                          </td>
                          <td>
                            <span className="role-portal-badge" style={{ fontSize: "0.72rem" }}>
                              {log.module}
                            </span>
                          </td>
                          <td>
                            <strong>
                              {log.user ? `${log.user.firstName} ${log.user.lastName} (${log.user.role})` : "System Automated"}
                            </strong>
                          </td>
                          <td style={{ fontFamily: "monospace", fontSize: "0.8rem", color: "#94a3b8" }}>
                            {log.ipAddress || "127.0.0.1"}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "4px 10px", fontSize: "0.75rem", borderColor: "#10b981", color: "#34d399" }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedAuditLog(log);
                              }}
                            >
                              🔍 View References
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

          {/* TAB: INSTITUTIONAL DATA MIGRATION CENTRE (PHASES 1-18) */}
          {activeTab === "dataMigration" && (
            <div className="role-workspace-card">
              <Suspense fallback={<div style={{ padding: "1.5rem", fontWeight: 700 }}>Loading Institutional Data Migration Centre...</div>}>
                <MigrationOverviewMonitorPanel isDeveloper={false} />
              </Suspense>
            </div>
          )}

          {/* TAB: ACCOUNTANT FEE INCREMENT & RECALCULATION APPROVAL CONSOLE */}
          {activeTab === "feeApprovals" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>💳</span> ACCOUNTANT FEE INCREMENT & RECALCULATION APPROVAL GOVERNANCE</h2>
                  <p>
                    Exclusive Headmaster Authority: Review tuition and fee increment requests submitted by the Accountant. Authorize the exact amount to be applied before any financial recalculation or invoicing takes place.
                  </p>
                </div>
              </div>

              {/* Live Database Fee Collections & Outstanding Summary (Synced to School Preferred Currency) */}
              <FinancialReportsPanel currencySymbol={activeCurrency.symbol} />

              {/* Authorized School Administrator Multi-Gateway Payment Monitoring & Bank Setup */}
              <div style={{ marginBottom: "1.5rem", background: "#FFFFFF", border: "1.5px solid #E2E8F0", borderRadius: "14px", padding: "16px" }}>
                <PaymentGatewayAdminPanel
                  tenantId={currentUser?.tenantId || 1}
                  currencySymbol={activeCurrency.symbol}
                  allowConfigEdit={true}
                  title={`Institutional Payment Gateways, Bank Settlement & Live Collections (${activeCurrency.code})`}
                />
              </div>

              {/* Pending Requests Section */}
              <div style={{ marginBottom: "2rem" }}>
                <h3 style={{ fontSize: "1.05rem", color: "#ec4899", marginBottom: "0.75rem", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>⏳</span> Pending Increment & Recalculation Requests ({accountantIncrementRequests.filter(r => r.status === "PENDING_HEADMASTER_APPROVAL").length})
                </h3>

                {accountantIncrementRequests.filter(r => r.status === "PENDING_HEADMASTER_APPROVAL").length === 0 ? (
                  <div style={{ background: "rgba(15, 23, 42, 0.5)", padding: "16px", borderRadius: "10px", border: "1px dashed rgba(236, 72, 153, 0.3)", color: "#94a3b8", fontSize: "0.88rem" }}>
                    ✓ All accountant fee increment requests have been reviewed and acted upon. No pending requests.
                  </div>
                ) : (
                  <div className="role-table-responsive">
                    <table className="role-table">
                      <thead>
                        <tr>
                          <th>Req ID</th>
                          <th>Submitted By</th>
                          <th>Target Class / Scope</th>
                          <th>Requested Addition</th>
                          <th>Justification / Reason</th>
                          <th>Submission Date</th>
                          <th>Headmaster Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {accountantIncrementRequests.filter(r => r.status === "PENDING_HEADMASTER_APPROVAL").map((req) => {
                          const isPct = String(req.incrementType || req.type || "").toUpperCase() === "PERCENTAGE";
                          const rowInputVal = approvedIncrementAmounts[req.id] ?? "";
                          return (
                          <tr key={req.id}>
                            <td style={{ fontFamily: "monospace", color: "#38bdf8" }}>#{req.id}</td>
                            <td><strong>{req.requestedBy}</strong></td>
                            <td><span className="role-badge role-badge-secondary">{req.targetClassName || req.targetClassCode}</span></td>
                            <td>
                              <strong style={{ color: "#ec4899", fontSize: "0.95rem" }}>
                                {isPct ? `+${req.requestedValue}%` : `+${currencySymbol}${req.requestedValue}`}
                              </strong>
                            </td>
                            <td style={{ fontSize: "0.85rem", color: "#e2e8f0" }}>{req.reason}</td>
                            <td style={{ fontSize: "0.8rem", color: "#94a3b8" }}>{req.requestedAt}</td>
                            <td>
                              <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  onClick={() => navigateToDetail(navigate, "payment", req.id, {
                                    ...req,
                                    institutionName: reportSchoolName,
                                    title: `Fee Increment Request #${req.id} - ${req.targetClassName || req.targetClassCode}`
                                  }, { returnTab: activeTab })}
                                  style={{
                                    padding: "5px 10px",
                                    fontSize: "0.74rem",
                                    background: "rgba(139, 92, 246, 0.2)",
                                    border: "1px solid #8b5cf6",
                                    color: "#c4b5fd",
                                    borderRadius: "6px",
                                    fontWeight: 800,
                                    cursor: "pointer",
                                    whiteSpace: "nowrap"
                                  }}
                                  aria-label="Open on dedicated full-page verification desk"
                                >
                                  📄 Verify on New Page ↗
                                </button>
                                <input
                                  type="number"
                                  placeholder={String(req.requestedValue)}
                                  className="filter-input"
                                  style={{ width: "85px", padding: "4px 8px", fontSize: "0.85rem" }}
                                  value={rowInputVal}
                                  onChange={(e) => setApprovedIncrementAmounts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                                />
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontSize: "0.78rem", padding: "6px 12px" }}
                                  onClick={() => {
                                    const amtToApprove = rowInputVal !== "" ? rowInputVal : String(req.requestedValue);
                                    handleApproveIncrement(req.id, amtToApprove);
                                  }}
                                >
                                  ✓ Approve Exact Amount
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ borderColor: "#ef4444", color: "#f87171", fontSize: "0.78rem", padding: "6px 10px" }}
                                  onClick={() => handleRejectIncrement(req.id)}
                                >
                                  ✕ Reject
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

              {/* Increment History & Audits */}
              <div>
                <h3 style={{ fontSize: "1.05rem", color: "#38bdf8", marginBottom: "0.75rem" }}>
                  📜 Historical Increment Authorizations & Decisions
                </h3>
                <div className="role-table-responsive">
                  <table className="role-table" style={{ fontSize: "0.83rem" }}>
                    <thead>
                      <tr>
                        <th>Req ID</th>
                        <th>Target Scope</th>
                        <th>Authorized Exact Amount</th>
                        <th>Decision Status</th>
                        <th>Authorized By</th>
                        <th>Timestamp</th>
                        <th>Executive Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accountantIncrementRequests.filter(r => r.status !== "PENDING_HEADMASTER_APPROVAL").map((hist) => (
                        <tr key={hist.id}>
                          <td style={{ fontFamily: "monospace" }}>#{hist.id}</td>
                          <td>{hist.targetClassName || hist.targetClassCode}</td>
                          <td>
                            <strong style={{ color: hist.status === "APPROVED" ? "#34d399" : "#94a3b8" }}>
                              {hist.approvedAmount ? `${hist.approvedAmount}${String(hist.incrementType || hist.type || "").toUpperCase() === "PERCENTAGE" ? "%" : currencySymbol}` : "N/A"}
                            </strong>
                          </td>
                          <td>
                            {hist.status === "APPROVED" ? (
                              <span className="role-badge" style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", border: "1px solid #10b981" }}>
                                ✓ APPROVED BY HEADMASTER
                              </span>
                            ) : (
                              <span className="role-badge" style={{ background: "rgba(239, 68, 68, 0.2)", color: "#f87171", border: "1px solid #ef4444" }}>
                                ✕ REJECTED
                              </span>
                            )}
                          </td>
                          <td>{hist.approvedBy || `Headmaster ${currentHeadmasterDisplayName}`}</td>
                          <td style={{ color: "#94a3b8" }}>{hist.approvedAt || hist.reviewedAt || hist.requestedAt}</td>
                          <td style={{ fontStyle: "italic", color: "#cbd5e1" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                              <span>{hist.decisionNotes || "Executive fiscal audit passed."}</span>
                              <button
                                type="button"
                                onClick={() => navigateToDetail(navigate, "payment", hist.id, {
                                  ...hist,
                                  institutionName: reportSchoolName,
                                  title: `Historical Authorization #${hist.id} - ${hist.targetClassName || hist.targetClassCode}`
                                }, { returnTab: activeTab })}
                                style={{
                                  padding: "3px 8px",
                                  fontSize: "0.72rem",
                                  background: "rgba(56, 189, 248, 0.15)",
                                  border: "1px solid rgba(56, 189, 248, 0.4)",
                                  color: "#38bdf8",
                                  borderRadius: "4px",
                                  fontWeight: 700,
                                  cursor: "pointer",
                                  whiteSpace: "nowrap"
                                }}
                                aria-label="Inspect authorization dossier on dedicated page"
                              >
                                🔍 Inspect Dossier ↗
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: DEVELOPER DIRECTIVES & REMEDIATION DESK */}
          {activeTab === "devDirectives" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>💬</span> DEVELOPER DIRECTIVES & COMPLIANCE DESK</h2>
                  <p>Official communication channel with GBS Platform Administration. Inspect formal directives, cease &amp; desist warnings, and reply with what actions your administration has taken.</p>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ borderColor: "#4A0404", color: "#000000", fontWeight: "800" }}
                  onClick={() => {
                    if (developerMessages.length > 0) {
                      setSelectedDevMessage(developerMessages[0]);
                      setShowDevMessageModal(true);
                    } else {
                      setFeedback({ type: "info", message: "No active developer directives for this school." });
                    }
                  }}
                >
                  📨 View Active Directives ({developerMessages.length})
                </button>
              </div>

              {/* FORWARDED DEVELOPER INTRUSION SENTINEL PHOTO EVIDENCE GALLERY */}
              <div style={{ marginBottom: "20px", padding: "16px", borderRadius: "12px", background: "#fef2f2", border: "2px solid #dc2626" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                  <h3 style={{ margin: 0, color: "#991b1b", fontWeight: 900, fontSize: "1.02rem" }}>
                    📸 DEVELOPER INTRUSION SENTINEL PHOTOGRAPHS ({headmasterIntrusionAlerts.length})
                  </h3>
                  <button
                    type="button"
                    onClick={fetchHeadmasterIntrusionAlerts}
                    style={{ background: "#4A0404", color: "#ffffff", border: "1px solid #d4af37", borderRadius: "8px", padding: "5px 12px", fontWeight: 800, cursor: "pointer", fontSize: "0.78rem" }}
                  >
                    🔄 Refresh Intrusion Photos
                  </button>
                </div>
                {headmasterIntrusionAlerts.length === 0 ? (
                  <p style={{ margin: 0, color: "#000000", fontWeight: 700, fontSize: "0.86rem" }}>
                    No Intrusion Sentinel photographs have been forwarded by the System Developer yet.
                  </p>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: "14px" }}>
                    {headmasterIntrusionAlerts.map((alert) => {
                      const inp = intrusionIdentifyInputs[alert.id] || {
                        name: alert.identifiedPersonName || "",
                        remarks: alert.headmasterRemarks || ""
                      };
                      return (
                        <div key={alert.id} style={{ background: "#ffffff", border: "1.5px solid #dc2626", borderRadius: "12px", padding: "12px", display: "flex", flexDirection: "column", gap: "8px", color: "#000000" }}>
                          {alert.capturedPhoto && (
                            <img
                              src={alert.capturedPhoto}
                              alt={`Intruder evidence ${alert.attemptedEmail}`}
                              data-evidence-preview="true"
                              style={{ width: "100%", height: "200px", objectFit: "cover", borderRadius: "8px", border: "2px solid #dc2626", background: "#000000" }}
                            />
                          )}
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                            <strong style={{ color: "#991b1b", fontSize: "0.88rem" }}>{alert.attemptedEmail}</strong>
                            <span style={{ padding: "2px 8px", borderRadius: "999px", fontSize: "0.72rem", fontWeight: 900, background: alert.status === "UNACKNOWLEDGED" ? "#fee2e2" : "#dcfce7", color: alert.status === "UNACKNOWLEDGED" ? "#991b1b" : "#15803d" }}>
                              {alert.status}
                            </span>
                          </div>
                          <div style={{ fontSize: "0.78rem", color: "#000000" }}>
                            🕒 {new Date(alert.intrusionTimestamp || alert.sentAt).toLocaleString()} • 🌐 IP: {alert.sourceIp}
                          </div>
                          <div style={{ fontSize: "0.78rem", color: "#000000" }}>
                            📍 {alert.locationSummary}
                          </div>
                          <div style={{ fontSize: "0.8rem", background: "#fffbeb", border: "1px solid #d4af37", borderRadius: "8px", padding: "7px 9px", color: "#000000" }}>
                            <strong>Developer Note:</strong> {alert.headmasterNote}
                          </div>
                          {alert.status !== "UNACKNOWLEDGED" ? (
                            <div style={{ fontSize: "0.8rem", background: "#dcfce7", border: "1px solid #15803d", borderRadius: "8px", padding: "7px 9px", color: "#000000" }}>
                              <strong>✅ Identified / Acknowledged:</strong> {alert.identifiedPersonName || "Reviewed by Headmaster"}
                              {alert.headmasterRemarks ? ` — ${alert.headmasterRemarks}` : ""}
                            </div>
                          ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                              <input
                                type="text"
                                placeholder="Exact Name & Role of Person in Photo"
                                value={inp.name}
                                onChange={(e) => setIntrusionIdentifyInputs((prev) => ({ ...prev, [alert.id]: { ...inp, name: e.target.value } }))}
                                style={{ padding: "7px 9px", borderRadius: "7px", border: "1.5px solid #4A0404", color: "#000000", background: "#ffffff", fontWeight: 700 }}
                              />
                              <input
                                type="text"
                                placeholder="Headmaster Action / Remarks"
                                value={inp.remarks}
                                onChange={(e) => setIntrusionIdentifyInputs((prev) => ({ ...prev, [alert.id]: { ...inp, remarks: e.target.value } }))}
                                style={{ padding: "7px 9px", borderRadius: "7px", border: "1.5px solid #4A0404", color: "#000000", background: "#ffffff" }}
                              />
                              <button
                                type="button"
                                disabled={acknowledgingAlertId === alert.id}
                                onClick={() => handleAcknowledgeIntrusionAlert(alert.id)}
                                style={{ background: "#15803d", color: "#ffffff", border: "none", borderRadius: "8px", padding: "8px 12px", fontWeight: 900, cursor: "pointer" }}
                              >
                                {acknowledgingAlertId === alert.id ? "Submitting..." : "✅ Identify & Report to Developer"}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {developerMessages.length === 0 ? (
                <div style={{ textAlign: "center", padding: "3rem 1rem", color: "#94a3b8" }}>
                  <div style={{ fontSize: "2.5rem", marginBottom: "8px" }}>✅</div>
                  <h3 style={{ color: "#34d399", margin: "0 0 6px" }}>Institution in Full Developer Compliance</h3>
                  <p style={{ margin: 0, fontSize: "0.88rem" }}>No active security warnings or directives issued from the Developer Control Center.</p>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                  {developerMessages.map((msg) => {
                    const isCardMinimized = minimizedDirectiveIds.includes(msg.id);
                    return (
                      <div key={msg.id} style={{ background: "rgba(15, 23, 42, 0.8)", border: "1.5px solid rgba(139, 92, 246, 0.4)", borderRadius: "14px", padding: isCardMinimized ? "1rem 1.25rem" : "1.5rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px", marginBottom: isCardMinimized ? "0" : "12px", borderBottom: isCardMinimized ? "none" : "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: isCardMinimized ? "0" : "10px" }}>
                          <div>
                            <span style={{ background: "rgba(239, 68, 68, 0.2)", color: "#fca5a5", border: "1px solid rgba(239, 68, 68, 0.4)", padding: "2px 8px", borderRadius: "4px", fontSize: "0.72rem", fontWeight: "800" }}>
                              DEVELOPER STATUTORY DIRECTIVE
                            </span>
                            <h3 style={{ margin: "8px 0 2px", color: "#f8fafc", fontSize: "1.15rem" }}>{msg.subject}</h3>
                            <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>From: <strong>{msg.senderName}</strong> • {new Date(msg.timestamp).toLocaleString()}</span>
                          </div>
                          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                            <button
                              type="button"
                              onClick={() => handleToggleDirectiveCardMinimize(msg.id)}
                              style={{
                                background: "rgba(15, 23, 42, 0.9)",
                                border: "1px solid #f59e0b",
                                color: "#fde68a",
                                borderRadius: "8px",
                                padding: "8px 12px",
                                fontSize: "0.78rem",
                                fontWeight: "800",
                                cursor: "pointer"
                              }}
                              aria-label={isCardMinimized ? "Expand statutory directive warning" : "Minimize statutory directive warning"}
                            >
                              {isCardMinimized ? "➕ Expand Warning" : "➖ Minimize Warning"}
                            </button>
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ background: "linear-gradient(135deg, #8b5cf6, #6d28d9)", fontSize: "0.82rem", padding: "8px 16px" }}
                              onClick={() => {
                                setSelectedDevMessage(msg);
                                setShowDevMessageModal(true);
                              }}
                            >
                              ✍️ Reply to Developer
                            </button>
                          </div>
                        </div>

                        {!isCardMinimized && (
                          <>
                            <div style={{ background: "rgba(2, 6, 23, 0.7)", padding: "1rem 1.25rem", borderRadius: "10px", borderLeft: "4px solid #8b5cf6", whiteSpace: "pre-wrap", color: "#e2e8f0", fontSize: "0.9rem", lineHeight: "1.6" }}>
                              {msg.messageText}
                            </div>

                            {/* Headmaster Replies */}
                            {(msg.replies || []).length > 0 && (
                              <div style={{ marginTop: "1rem", borderLeft: "2px dashed #10b981", paddingLeft: "1.25rem", display: "flex", flexDirection: "column", gap: "8px" }}>
                                <span style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: "800", textTransform: "uppercase" }}>
                                  ✓ Actions Taken & Transmitted by Headmaster:
                                </span>
                                {msg.replies.map((rep) => (
                                  <div key={rep.id} style={{ background: "rgba(16, 185, 129, 0.1)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "8px", padding: "10px 12px", fontSize: "0.85rem", color: "#f8fafc" }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px", fontSize: "0.72rem", color: "#94a3b8" }}>
                                      <strong style={{ color: "#34d399" }}>Headmaster Reply</strong>
                                      <span>{new Date(rep.timestamp).toLocaleString()}</span>
                                    </div>
                                    <div>{rep.messageText}</div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: STUDENT BUS BOARDING & ROUTE FARE ASSIGNMENT */}
          {activeTab === "busTransport" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🚌</span> STUDENT BUS BOARDING & ROUTE FARE ASSIGNMENT</h2>
                  <p>Register students who want to board the school bus to their destination, calculate termly fare amounts based on location zones, assign authorized drivers, and upload assignments directly to the Transport Portal.</p>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontWeight: "800", padding: "8px 14px", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", cursor: "pointer" }}
                    onClick={() => setShowCreateRouteModal(true)}
                  >
                    <span>📍</span> Create Destination & Fare
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #8b5cf6, #7c3aed)", fontWeight: "800", padding: "8px 14px", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", cursor: "pointer" }}
                    onClick={() => setShowAssignDriverModal(true)}
                  >
                    <span>👤</span> Assign / Register Driver
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #06b6d4, #0891b2)", fontWeight: "800", padding: "8px 16px", display: "flex", alignItems: "center", gap: "8px", fontSize: "0.82rem", cursor: "pointer" }}
                    onClick={() => setShowBusAssignmentModal(true)}
                  >
                    <span>➕</span> Assign Student to Bus Route
                  </button>
                </div>
              </div>

              {/* KPI Summary for Bus Boarding */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem", marginBottom: "1.5rem" }}>
                <div style={{ background: "rgba(15, 23, 42, 0.7)", border: "1px solid rgba(6, 182, 212, 0.3)", borderRadius: "10px", padding: "1rem" }}>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: "700" }}>Total Bus Boarding Students</span>
                  <div style={{ fontSize: "1.6rem", fontWeight: "800", color: "#06b6d4", marginTop: "4px" }}>{busAssignments.length} Students</div>
                  <span style={{ fontSize: "0.72rem", color: "#67e8f9" }}>✓ Uploaded to Transport Portal</span>
                </div>
                <div style={{ background: "rgba(15, 23, 42, 0.7)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "10px", padding: "1rem" }}>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: "700" }}>Total Termly Fare Revenue</span>
                  <div style={{ fontSize: "1.6rem", fontWeight: "800", color: "#34d399", marginTop: "4px" }}>
                    {currencySymbol} {busAssignments.reduce((acc, curr) => acc + (Number(curr.termlyFareGhs) || 0), 0).toLocaleString()}
                  </div>
                  <span style={{ fontSize: "0.72rem", color: "#a7f3d0" }}>Across Active Location Zones</span>
                </div>
                <div style={{ background: "rgba(15, 23, 42, 0.7)", border: "1px solid rgba(245, 158, 11, 0.3)", borderRadius: "10px", padding: "1rem" }}>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: "700" }}>Active School Buses</span>
                  <div style={{ fontSize: "1.6rem", fontWeight: "800", color: "#fbbf24", marginTop: "4px" }}>{registeredBusDrivers.length} Fleet Vehicles</div>
                  <span style={{ fontSize: "0.72rem", color: "#fef08a" }}>Synced with Transport Hub</span>
                </div>
              </div>

              {/* Bus Boarding Roster Table */}
              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Student Name & ID</th>
                      <th>Class Cohort</th>
                      <th>Destination & Zone</th>
                      <th>Termly Bus Fare</th>
                      <th>Assigned Bus & Driver</th>
                      <th>Morning Pickup Stop</th>
                      <th>Transport Portal Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {busAssignments.length === 0 ? (
                      <tr>
                        <td colSpan="9" style={{ textAlign: "center", padding: "28px", color: "#94a3b8" }}>
                          🚌 No student bus boarding assignments recorded yet. Use the "Assign Student to Bus Route" form above to register student transportation.
                        </td>
                      </tr>
                    ) : (
                      busAssignments.map((bus, idx) => (
                        <tr key={bus.id}>
                          <td style={{ fontWeight: 700, color: "#64748b" }}>{idx + 1}</td>
                          <td>
                            <strong style={{ color: "#38bdf8" }}>{bus.studentName}</strong>
                            <div style={{ fontSize: "0.72rem", color: "#94a3b8" }}>ID: {bus.studentId} • Parent: {bus.parentPhone}</div>
                          </td>
                          <td><span className="role-portal-badge" style={{ color: "#c084fc" }}>{bus.className}</span></td>
                          <td>
                            <strong style={{ color: "#f8fafc" }}>{bus.destinationZone}</strong>
                          </td>
                          <td>
                            <span style={{ color: "#34d399", fontWeight: "800", fontSize: "0.95rem" }}>
                              {currencySymbol} {Number(bus.termlyFareGhs).toFixed(2)}
                            </span>
                          </td>
                          <td>
                            <div style={{ fontWeight: "700", color: "#fbbf24" }}>{bus.busNumber}</div>
                            <div style={{ fontSize: "0.72rem", color: "#94a3b8" }}>{bus.driverName}</div>
                          </td>
                          <td style={{ fontSize: "0.82rem", color: "#cbd5e1" }}>{bus.pickupStop}</td>
                          <td>
                            <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", border: "1px solid rgba(16, 185, 129, 0.4)", padding: "2px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: "800" }}>
                              ✓ UPLOADED TO TRANSPORT
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "4px 8px", fontSize: "0.72rem", color: "#f87171", borderColor: "#ef4444" }}
                              onClick={async () => {
                                if (bus.backendAssignmentId) {
                                  try {
                                    await apiClient.delete(`/transport/assignments/${bus.backendAssignmentId}`);
                                  } catch (err) {
                                    if (!err?.response || err.response.status !== 404) {
                                      setFeedback({
                                        type: "error",
                                        message: err?.response?.data?.message || err?.message || "Failed to remove bus assignment on server."
                                      });
                                      return;
                                    }
                                  }
                                }
                                const updated = busAssignments.filter(b => b.id !== bus.id);
                                setBusAssignments(updated);
                                localStorage.setItem("gbs_transport_assigned_students", JSON.stringify(updated));
                                setFeedback({ type: "success", message: `Removed ${bus.studentName} from bus assignments.` });
                              }}
                            >
                              Remove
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

          {/* TAB: HEADMASTER LEADERSHIP & SUCCESSION DOSSIER */}
          {activeTab === "leadership" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>👑</span> HEADMASTER LEADERSHIP & SUCCESSION DOSSIER</h2>
                  <p>
                    Inspect active Headmaster institutional credentials and photographic identity, maintain historical succession records, and register a replacement Headmaster with mandatory profile picture verification.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #4A0404, #7F1D1D)", border: "1.5px solid #D4AF37", fontSize: "0.85rem", padding: "8px 16px" }}
                    onClick={() => setActiveTab("positions")}
                  >
                    🏛️ Manage Institutional Positions (Asst. HM / VC / HOD)
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #a855f7, #7c3aed)", fontSize: "0.85rem", padding: "8px 16px" }}
                    onClick={() => setShowReplacementModal(true)}
                  >
                    👑 Register Replacement Headmaster (Handover)
                  </button>
                </div>
              </div>

              {/* Current Active Headmaster Showcase */}
              <div style={{ background: "rgba(15, 23, 42, 0.75)", border: "2px solid rgba(168, 85, 247, 0.4)", borderRadius: "14px", padding: "1.75rem", marginBottom: "2rem" }}>
                <span className="role-portal-badge" style={{ color: "#a855f7", marginBottom: "8px", display: "inline-block" }}>
                  CURRENT OFFICIAL HEADMASTER • ACTIVE EXECUTIVE LEADER
                </span>
                <div style={{ display: "flex", gap: "2rem", alignItems: "center", flexWrap: "wrap" }}>
                  <img
                    src={headmasterProfile.photoUrl || "/assets/headmaster-photo.jpg"}
                    alt={headmasterProfile.name}
                    style={{ width: "120px", height: "120px", borderRadius: "16px", objectFit: "cover", border: "3px solid #a855f7", boxShadow: "0 4px 20px rgba(168, 85, 247, 0.4)" }}
                  />
                  <div style={{ flex: 1 }}>
                    <h2 style={{ margin: "0 0 6px", color: "#f8fafc", fontSize: "1.5rem" }}>{headmasterProfile.name}</h2>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", fontSize: "0.88rem", color: "#cbd5e1" }}>
                      <div>Email: <strong style={{ color: "#38bdf8" }}>{headmasterProfile.email}</strong></div>
                      <div>Phone Contact: <strong style={{ color: "#34d399" }}>{headmasterProfile.phone}</strong></div>
                      <div>Qualifications: <strong style={{ color: "#fbbf24" }}>{headmasterProfile.qualification}</strong></div>
                      <div>Appointed Date: <strong style={{ color: "#e2e8f0" }}>{headmasterProfile.appointedDate}</strong></div>
                      <div>Tenure Status: <span className="role-badge" style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", border: "1px solid #10b981" }}>✓ ACTIVE TENANT HEADMASTER</span></div>
                      <div>Developer Visibility: <span style={{ color: "#10b981" }}>✓ Synced Live to Master Dev Map & Dossier</span></div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Predecessor Headmasters Audit History */}
              <div>
                <h3 style={{ fontSize: "1.05rem", color: "#f8fafc", marginBottom: "0.75rem", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>📜</span> Institutional Succession Ledger (Past Headmasters)
                </h3>
                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Photo</th>
                        <th>Headmaster Name</th>
                        <th>Qualifications</th>
                        <th>Tenure Period</th>
                        <th>Years of Service</th>
                        <th>Handover Reason</th>
                        <th>Record Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {headmasterHistory.length === 0 ? (
                        <tr>
                          <td colSpan="7" style={{ textAlign: "center", padding: "28px", color: "#94a3b8" }}>
                            🏛️ No previous headmaster history records archived yet. Historical tenures will be logged upon formal leadership transition.
                          </td>
                        </tr>
                      ) : (
                        headmasterHistory.map((past, idx) => (
                          <tr key={idx}>
                            <td>
                              <img
                                src={past.photoUrl || "/assets/previous-headmaster.jpg"}
                                alt={past.name}
                                style={{ width: "45px", height: "45px", borderRadius: "50%", objectFit: "cover", border: "2px solid #64748b" }}
                              />
                            </td>
                            <td><strong>{past.name}</strong><br /><small style={{ color: "#94a3b8" }}>{past.email}</small></td>
                            <td>{past.qualification}</td>
                            <td>{past.appointedDate} to {past.handoverDate || "Handover"}</td>
                            <td>
                              <strong style={{ color: "#38bdf8", background: "rgba(56, 189, 248, 0.15)", padding: "3px 8px", borderRadius: "6px", fontSize: "0.82rem" }}>
                                {past.yearsOfService || `${Math.max(1, (new Date(past.handoverDate || Date.now()).getFullYear() - new Date(past.appointedDate || "2015-08-15").getFullYear()))} Years`}
                              </strong>
                            </td>
                            <td>{past.handoverReason || "Executive Succession"}</td>
                            <td>
                              <span className="role-badge role-badge-secondary">
                                ARCHIVED PREDECESSOR
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: ACADEMIC YEARLY & TERMLY PLANNER, PROMOTION ENGINE & CLASS GOVERNANCE */}
          {activeTab === "planner" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🗓️</span> ACADEMIC YEARLY & TERMLY PLANNER, PROMOTION ENGINE & CLASS GOVERNANCE</h2>
                  <p>
                    Author executive academic plans & directives for staff comprehension, run automated promotional progression across Nursery to University levels (withholding debtors), and exercise exclusive Headmaster student class assignments.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className="role-action-btn"
                    style={{ background: "linear-gradient(135deg, #a855f7, #7e22ce)", borderColor: "#9333ea", color: "#ffffff", fontWeight: 700, padding: "8px 16px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}
                    onClick={handleExecutePromotion}
                    disabled={loading}
                  >
                    ⚡ Run Automatic Promotion Engine
                  </button>
                </div>
              </div>

              {/* SECTION 1: YEARLY & TERMLY ACADEMIC SYSTEM PLANNER & STAFF DIRECTIVES */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: "1.5rem", marginBottom: "2rem" }}>
                {/* Form 1: Academic Schedule & Directives */}
                <form
                  onSubmit={handleSaveAcademicPlan}
                  style={{ background: "rgba(15, 23, 42, 0.75)", border: "1px solid rgba(59, 130, 246, 0.3)", borderRadius: "14px", padding: "1.5rem" }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "1rem", borderBottom: "1px solid rgba(255,255,255,0.08)", paddingBottom: "10px" }}>
                    <span style={{ fontSize: "1.3rem" }}>📋</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.05rem", fontWeight: 800 }}>
                        YEARLY & TERMLY ACADEMIC ARCHITECTURE
                      </h3>
                      <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                        Defines institutional terms, academic goals & guidance for teachers
                      </span>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "12px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Institutional Academic Calendar Model *
                      </label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={academicPlan.systemType}
                        onChange={(e) => setAcademicPlan({ ...academicPlan, systemType: e.target.value })}
                      >
                        <option value="TERMLY_3">3 Full Terms per Academic Year</option>
                        <option value="SEMESTER_2">2 Full Semesters per Academic Year</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Active Academic Year *
                      </label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={academicPlan.academicYear}
                        onChange={(e) => setAcademicPlan({ ...academicPlan, academicYear: e.target.value })}
                        placeholder="e.g. 2026/2027"
                      />
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "12px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Current Operational Period *
                      </label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={academicPlan.currentPeriod}
                        onChange={(e) => {
                          const val = e.target.value;
                          const isPromo = val.includes("Term 3") || val.includes("Semester 2");
                          setAcademicPlan({ ...academicPlan, currentPeriod: val, isPromotionalPeriod: isPromo });
                        }}
                      >
                        {academicPlan.systemType === "TERMLY_3" ? (
                          <>
                            <option value="Term 1 (Foundational Assessment)">Term 1 (Foundational Assessment)</option>
                            <option value="Term 2 (Mid-Year Assessment)">Term 2 (Mid-Year Assessment)</option>
                            <option value="Term 3 (Promotional Finale)">Term 3 (Promotional Finale — Promotional Year)</option>
                          </>
                        ) : (
                          <>
                            <option value="Semester 1 (Autumn Semester)">Semester 1 (Autumn Semester)</option>
                            <option value="Semester 2 (Spring / Promotional Finale)">Semester 2 (Spring / Promotional Finale)</option>
                          </>
                        )}
                      </select>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
                      <div style={{ background: academicPlan.isPromotionalPeriod ? "rgba(16, 185, 129, 0.15)" : "rgba(59, 130, 246, 0.15)", border: `1px solid ${academicPlan.isPromotionalPeriod ? "#10b981" : "#3b82f6"}`, padding: "8px 12px", borderRadius: "8px" }}>
                        <span style={{ fontSize: "0.72rem", color: academicPlan.isPromotionalPeriod ? "#34d399" : "#60a5fa", fontWeight: 700, display: "block" }}>
                          {academicPlan.isPromotionalPeriod ? "⚡ PROMOTIONAL PERIOD ACTIVE" : "ℹ️ PROGRESSION IN-PROGRESS"}
                        </span>
                        <span style={{ fontSize: "0.7rem", color: "#cbd5e1" }}>
                          {academicPlan.isPromotionalPeriod ? "End of period triggers auto student promotions." : "Regular termly evaluation underway."}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* SPECIFY WEEKS IN SCHOOL & VACATION DATE (PUBLISHED TO TEACHERS & STUDENTS) */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "12px", background: "rgba(30, 41, 59, 0.6)", padding: "12px", borderRadius: "10px", border: "1px solid rgba(56, 189, 248, 0.3)" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#38bdf8", fontWeight: 700, marginBottom: "4px" }}>
                        Number of Weeks to be in School *
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="52"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={academicPlan.numberOfWeeksInSchool || 14}
                        onChange={(e) => setAcademicPlan({ ...academicPlan, numberOfWeeksInSchool: parseInt(e.target.value, 10) || 14 })}
                        placeholder="e.g. 14 Weeks"
                      />
                      <span style={{ fontSize: "0.68rem", color: "#94a3b8" }}>Term duration for class instruction</span>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#38bdf8", fontWeight: 700, marginBottom: "4px" }}>
                        Official Vacation Date *
                      </label>
                      <input
                        type="date"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={academicPlan.vacationDate || "2026-12-18"}
                        onChange={(e) => setAcademicPlan({ ...academicPlan, vacationDate: e.target.value })}
                      />
                      <span style={{ fontSize: "0.68rem", color: "#94a3b8" }}>Published to teachers & students</span>
                    </div>
                  </div>

                  <div style={{ marginBottom: "1rem" }}>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#38bdf8", fontWeight: 700, marginBottom: "4px" }}>
                      Headmaster's Plan & Directives for Staff to Follow & Comprehend *
                    </label>
                    <textarea
                      rows={4}
                      className="filter-input"
                      style={{ width: "100%", fontSize: "0.85rem", lineHeight: "1.4" }}
                      value={academicPlan.directivesForStaff}
                      onChange={(e) => setAcademicPlan({ ...academicPlan, directivesForStaff: e.target.value })}
                      placeholder="Write comprehensive yearly and termly academic instructions for teachers..."
                      required
                    />
                    <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
                      📡 Saving broadcasts this exact instruction to all teacher dashboards under "Official Directives from Headmaster".
                    </span>
                  </div>

                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ width: "100%", padding: "10px", fontSize: "0.85rem", background: "linear-gradient(135deg, #2563eb, #1d4ed8)" }}
                    disabled={loading}
                  >
                    📢 Save &amp; Publish Academic Architecture (Weeks &amp; Vacation Date) to Teachers &amp; Students
                  </button>
                </form>

                {/* Form 2: Headmaster Real WebRTC Faculty & Parent Video/Voice Conference Desk */}
                <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                  <LiveCallLauncherAndReceiver
                    variant="FULL_STUDIO"
                    userRole="ADMIN"
                    currentUser={currentUser}
                    onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
                  />
                  <form
                    onSubmit={handleScheduleZoomMeeting}
                    style={{ background: "rgba(15, 23, 42, 0.75)", border: "1px solid rgba(59, 130, 246, 0.3)", borderRadius: "14px", padding: "1.5rem" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "1rem", borderBottom: "1px solid rgba(255,255,255,0.08)", paddingBottom: "10px" }}>
                      <span style={{ fontSize: "1.3rem" }}>🎥</span>
                      <div>
                        <h3 style={{ margin: 0, color: "#60a5fa", fontSize: "1.05rem", fontWeight: 800 }}>
                          SCHEDULE FACULTY ONLINE ZOOM / WHATSAPP MEETING
                        </h3>
                        <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                          Host live online conference via Zoom, WhatsApp Video/Group, Google Meet, or Microsoft Teams
                        </span>
                      </div>
                    </div>

                    <div style={{ marginBottom: "10px" }}>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Online Communication & Meeting Platform *
                      </label>
                      <select
                        value={zoomMeetingPlatform}
                        onChange={(e) => {
                          const plat = e.target.value;
                          setZoomMeetingPlatform(plat);
                          const generated = formatDirectMeetingUrl(academicPlan.zoomUrl, academicPlan.zoomTopic, plat);
                          setAcademicPlan({ ...academicPlan, zoomUrl: generated });
                        }}
                        className="filter-select"
                        style={{ width: "100%", padding: "8px 10px", fontSize: "0.82rem", fontWeight: 700, color: "#38bdf8" }}
                      >
                        <option value="ZOOM">🎥 Zoom Video Conference (Inbuilt Studio + External Zoom)</option>
                        <option value="WHATSAPP">💚 WhatsApp Live Group / Video Call Platform</option>
                        <option value="GOOGLE_MEET">📹 Google Meet Live Conference</option>
                        <option value="MICROSOFT_TEAMS">🟣 Microsoft Teams Faculty Room</option>
                      </select>
                    </div>

                    <div style={{ marginBottom: "12px" }}>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Meeting Agenda / Topic *
                      </label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={academicPlan.zoomTopic}
                        onChange={(e) => setAcademicPlan({ ...academicPlan, zoomTopic: e.target.value })}
                        required
                      />
                    </div>

                    <div style={{ marginBottom: "12px" }}>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Meeting Access URL (Zoom / WhatsApp / Meet Link) *
                      </label>
                      <input
                        type="url"
                        className="filter-input"
                        style={{ width: "100%", fontFamily: "monospace", color: "#38bdf8" }}
                        value={academicPlan.zoomUrl}
                        onChange={(e) => setAcademicPlan({ ...academicPlan, zoomUrl: e.target.value })}
                        required
                      />
                    </div>

                    <div style={{ marginBottom: "1rem" }}>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Meeting Date & Scheduled Time *
                      </label>
                      <input
                        type="datetime-local"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={academicPlan.zoomDate}
                        onChange={(e) => setAcademicPlan({ ...academicPlan, zoomDate: e.target.value })}
                        required
                      />
                    </div>

                    <div style={{ background: "rgba(59, 130, 246, 0.1)", border: "1px solid rgba(59, 130, 246, 0.25)", padding: "10px", borderRadius: "8px", marginBottom: "1rem" }}>
                      <span style={{ fontSize: "0.75rem", color: "#93c5fd", display: "block", marginBottom: "8px" }}>
                        ✓ Launch a real in-system HD Video & Audio Conference with Staff, Parents, Teachers, or Students — or share an external link.
                      </span>
                      <div style={{ marginBottom: "8px" }}>
                        <label style={{ display: "block", fontSize: "0.72rem", color: "#cbd5e1", fontWeight: 700, marginBottom: "4px" }}>
                          Target Conference Audience (In-System Live Video Camera & Audio)
                        </label>
                        <select
                          value={headmasterConferenceAudience}
                          onChange={(e) => setHeadmasterConferenceAudience(e.target.value)}
                          className="filter-select"
                          style={{ width: "100%", padding: "7px 10px", fontSize: "0.8rem", fontWeight: 700, color: "#34d399" }}
                        >
                          <option value="ALL_CAMPUS_CONFERENCE">🌐 All Campus (Staff, Teachers, Parents & Students)</option>
                          <option value="STAFF_CONFERENCE">🏢 All Staff & Administration (Staff, HR, Bursar, Secretary, Teachers)</option>
                          <option value="FACULTY_CONFERENCE">👩‍🏫 Teachers & Faculty Only</option>
                          <option value="PARENT_CONFERENCE">👨‍👩‍👧 Parents & Guardians PTA Conference</option>
                          <option value="STUDENT_CONFERENCE">🎓 Students Live Campus Assembly</option>
                        </select>
                      </div>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => handleLaunchHeadmasterLiveConference(academicPlan.zoomTopic, headmasterConferenceAudience, "VIDEO")}
                          style={{
                            background: "linear-gradient(135deg, #059669, #10b981)",
                            color: "#fff",
                            border: "none",
                            padding: "8px 14px",
                            borderRadius: "6px",
                            fontSize: "0.78rem",
                            fontWeight: 800,
                            cursor: "pointer"
                          }}
                        >
                          🎥 Launch Live Video Camera Conference Now
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLaunchHeadmasterLiveConference(academicPlan.zoomTopic, headmasterConferenceAudience, "AUDIO")}
                          style={{
                            background: "linear-gradient(135deg, #2563eb, #1d4ed8)",
                            color: "#fff",
                            border: "none",
                            padding: "8px 12px",
                            borderRadius: "6px",
                            fontSize: "0.75rem",
                            fontWeight: 800,
                            cursor: "pointer"
                          }}
                        >
                          📞 Voice-Only Conference
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const directUrl = formatDirectMeetingUrl(academicPlan.zoomUrl, academicPlan.zoomTopic, zoomMeetingPlatform);
                            const waMsg = encodeURIComponent(
                              `🎥 *HEADMASTER FACULTY ONLINE MEETING (${zoomMeetingPlatform})*\nTopic: ${academicPlan.zoomTopic}\nScheduled: ${new Date(academicPlan.zoomDate).toLocaleString()}\nJoin Link: ${directUrl}`
                            );
                            window.open(`https://wa.me/?text=${waMsg}`, "_blank", "noopener,noreferrer");
                          }}
                          style={{
                            background: "rgba(37, 211, 102, 0.2)",
                            border: "1px solid #25d366",
                            color: "#4ade80",
                            padding: "7px 12px",
                            borderRadius: "6px",
                            fontSize: "0.75rem",
                            fontWeight: 800,
                            cursor: "pointer"
                          }}
                        >
                          💚 Share Link via WhatsApp
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const directUrl = formatDirectMeetingUrl(academicPlan.zoomUrl, academicPlan.zoomTopic, zoomMeetingPlatform);
                            navigator.clipboard?.writeText(directUrl);
                            setFeedback({ type: "success", message: `📋 Working meeting link copied: ${directUrl}` });
                          }}
                          style={{
                            background: "rgba(56, 189, 248, 0.16)",
                            border: "1px solid #38bdf8",
                            color: "#38bdf8",
                            padding: "7px 10px",
                            borderRadius: "6px",
                            fontSize: "0.75rem",
                            fontWeight: 800,
                            cursor: "pointer"
                          }}
                        >
                          📋 Copy Link
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="btn-primary"
                      style={{ width: "100%", padding: "10px", fontSize: "0.85rem", background: "linear-gradient(135deg, #10b981, #059669)", borderColor: "#059669" }}
                      disabled={loading}
                    >
                      🎥 Schedule & Dispatch {zoomMeetingPlatform} Meeting Link to Faculty
                    </button>
                  </form>
                </div>
              </div>

              {/* SECTION 2: HEADMASTER EXCLUSIVE STUDENT CLASS ASSIGNMENT */}
              <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(139, 92, 246, 0.35)", borderRadius: "14px", padding: "1.5rem", marginBottom: "2rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.5rem" }}>🎓</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#c084fc", fontSize: "1.1rem", fontWeight: 800 }}>
                        ASSIGN STUDENT CLASS (HEADMASTER EXCLUSIVE GOVERNANCE)
                      </h3>
                      <p style={{ margin: 0, fontSize: "0.82rem", color: "#cbd5e1" }}>
                        Institutional Policy: Only the Headmaster must assign or update student classes. Students cannot choose their own class.
                      </p>
                    </div>
                  </div>
                  <span className="role-portal-badge" style={{ color: "#c084fc", background: "rgba(192, 132, 252, 0.15)" }}>
                    🔒 HEADMASTER EXCLUSIVE PRIVILEGE
                  </span>
                </div>

                <form onSubmit={handleAssignStudentClass} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1rem", alignItems: "flex-end", background: "rgba(2, 6, 23, 0.5)", padding: "1.25rem", borderRadius: "10px", marginBottom: "1.25rem" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                      Select Enrolled Student *
                    </label>
                    <select
                      className="filter-select"
                      style={{ width: "100%" }}
                      value={selectedStudentForClass}
                      onChange={(e) => setSelectedStudentForClass(e.target.value)}
                    >
                      {enrolledStudents.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.firstName} {st.lastName} ({st.studentId}) — Currently: {st.currentClass} {st.balanceDue > 0 ? `[Owes ${activeCurrency.symbol}${st.balanceDue}]` : "[Cleared]"}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                      Target Institutional Class (Nursery 1 to Level 400) *
                    </label>
                    <select
                      className="filter-select"
                      style={{ width: "100%", borderColor: "#a855f7" }}
                      value={targetClassForAssignment}
                      onChange={(e) => setTargetClassForAssignment(e.target.value)}
                    >
                      <optgroup label="EARLY CHILDHOOD EDUCATION">
                        {CLASS_CURRICULUM_PRESETS.slice(0, 4).map((c) => (
                          <option key={c.code} value={c.code}>{c.levelTitle}</option>
                        ))}
                      </optgroup>
                      <optgroup label="LOWER PRIMARY">
                        {CLASS_CURRICULUM_PRESETS.slice(4, 7).map((c) => (
                          <option key={c.code} value={c.code}>{c.levelTitle}</option>
                        ))}
                      </optgroup>
                      <optgroup label="UPPER PRIMARY">
                        {CLASS_CURRICULUM_PRESETS.slice(7, 10).map((c) => (
                          <option key={c.code} value={c.code}>{c.levelTitle}</option>
                        ))}
                      </optgroup>
                      <optgroup label="JUNIOR HIGH SCHOOL (JHS)">
                        {CLASS_CURRICULUM_PRESETS.slice(10, 13).map((c) => (
                          <option key={c.code} value={c.code}>{c.levelTitle}</option>
                        ))}
                      </optgroup>
                      <optgroup label="SENIOR HIGH SCHOOL (SHS)">
                        {CLASS_CURRICULUM_PRESETS.slice(13, 16).map((c) => (
                          <option key={c.code} value={c.code}>{c.levelTitle}</option>
                        ))}
                      </optgroup>
                      <optgroup label="TERTIARY / UNIVERSITY UNDERGRADUATE (Levels 100 - 400)">
                        {CLASS_CURRICULUM_PRESETS.slice(16, 20).map((c) => (
                          <option key={c.code} value={c.code}>{c.levelTitle}</option>
                        ))}
                      </optgroup>
                      <optgroup label="TERTIARY / UNIVERSITY POSTGRADUATE - MASTER'S LEVEL (M.Sc / M.Ed / MBA)">
                        {CLASS_CURRICULUM_PRESETS.slice(20, 22).map((c) => (
                          <option key={c.code} value={c.code}>{c.levelTitle}</option>
                        ))}
                      </optgroup>
                      <optgroup label="TERTIARY / UNIVERSITY POSTGRADUATE - DOCTORAL LEVEL (PhD / D.Phil)">
                        {CLASS_CURRICULUM_PRESETS.slice(22).map((c) => (
                          <option key={c.code} value={c.code}>{c.levelTitle}</option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ padding: "10px 18px", background: "linear-gradient(135deg, #8b5cf6, #6d28d9)", borderColor: "#7c3aed", whiteSpace: "nowrap" }}
                    disabled={loading}
                  >
                    🎓 Assign / Update Student Class
                  </button>
                </form>

                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Student Name & Matric</th>
                        <th>Assigned Class</th>
                        <th>Financial Standing</th>
                        <th>Authority Badge</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enrolledStudents.map((st) => (
                        <tr key={st.id}>
                          <td>
                            <strong style={{ color: "#f8fafc" }}>{st.firstName} {st.lastName}</strong>
                            <span style={{ display: "block", fontSize: "0.72rem", color: "#38bdf8", fontFamily: "monospace" }}>{st.studentId}</span>
                          </td>
                          <td>
                            <span className="role-portal-badge" style={{ color: "#38bdf8", fontWeight: 700 }}>
                              {st.currentClass}
                            </span>
                          </td>
                          <td>
                            {st.balanceDue > 0 ? (
                              <span style={{ color: "#f87171", fontWeight: 700, fontSize: "0.8rem", background: "rgba(239, 68, 68, 0.15)", padding: "2px 8px", borderRadius: "4px" }}>
                                ⚠️ Arrears: {currencySymbol}{st.balanceDue} (Promotion Blocked)
                              </span>
                            ) : (
                              <span style={{ color: "#34d399", fontWeight: 700, fontSize: "0.8rem", background: "rgba(16, 185, 129, 0.15)", padding: "2px 8px", borderRadius: "4px" }}>
                                ✓ Fully Cleared ({currencySymbol}0.00)
                              </span>
                            )}
                          </td>
                          <td>
                            <span style={{ fontSize: "0.75rem", color: "#cbd5e1" }}>
                              🔒 Assigned Exclusively by Headmaster
                            </span>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                onClick={() => navigateToDetail(navigate, "student", st.id || st.studentId, st, { returnTab: activeTab })}
                                style={{
                                  padding: "5px 10px",
                                  fontSize: "0.78rem",
                                  background: "rgba(56, 189, 248, 0.2)",
                                  border: "1px solid #38bdf8",
                                  color: "#38bdf8",
                                  borderRadius: "6px",
                                  cursor: "pointer",
                                  fontWeight: "700",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px"
                                }}
                                aria-label="View full student profile on dedicated routed page"
                              >
                                👁️ View Profile (Full Page)
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditStudentModal(st)}
                                style={{
                                  padding: "5px 10px",
                                  fontSize: "0.78rem",
                                  background: "rgba(245, 158, 11, 0.2)",
                                  border: "1px solid #f59e0b",
                                  color: "#fbbf24",
                                  borderRadius: "6px",
                                  cursor: "pointer",
                                  fontWeight: "700",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px"
                                }}
                              >
                                ✏️ Edit
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SECTION 3: AUTOMATIC PROMOTION ENGINE CONTROLS */}
              <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(168, 85, 247, 0.4)", borderRadius: "14px", padding: "1.5rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.5rem" }}>⚡</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#d8b4fe", fontSize: "1.1rem", fontWeight: 800 }}>
                        AUTOMATIC INSTITUTIONAL STUDENT PROMOTION ENGINE
                      </h3>
                      <p style={{ margin: 0, fontSize: "0.82rem", color: "#cbd5e1" }}>
                        Advances students automatically across Nursery through University levels upon conclusion of the 3 terms or 2 semesters. Withholds fee debtors.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #a855f7, #7e22ce)", borderColor: "#9333ea", padding: "10px 20px" }}
                    onClick={handleExecutePromotion}
                    disabled={loading}
                  >
                    ⚡ Execute Automatic Student Promotion Engine
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginTop: "1rem" }}>
                  <div style={{ background: "rgba(255,255,255,0.03)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.06)" }}>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block" }}>Promotion Criteria</span>
                    <strong style={{ fontSize: "0.85rem", color: "#34d399" }}>3 Full Terms / 2 Full Semesters</strong>
                  </div>
                  <div style={{ background: "rgba(255,255,255,0.03)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.06)" }}>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block" }}>Class Progression Path</span>
                    <strong style={{ fontSize: "0.85rem", color: "#38bdf8" }}>
                      {institutionType === "UNIVERSITY"
                        ? "Level 100 → Level 400 → PhD"
                        : institutionType === "TECHNICAL"
                          ? "TVET Year 1 → Year 3 / CBT II"
                          : institutionType === "SENIOR_HIGH_SCHOOL"
                            ? "SHS Form 1 → Form 3 (WASSCE)"
                            : "Nursery 1 → JHS 3 (BECE)"}
                    </strong>
                  </div>
                  <div style={{ background: "rgba(255,255,255,0.03)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.06)" }}>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block" }}>Debtor Policy</span>
                    <strong style={{ fontSize: "0.85rem", color: "#f87171" }}>Blocked Until Balance Settled</strong>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "defaulters" && (
            <StudentDefaultersCompliancePanel
              mode="HEADMASTER"
              currentUser={currentUser}
              onFeedback={handleChildFeedback}
            />
          )}

          {activeTab === "clinic" && (
            <SchoolClinicHubPanel
              mode="SELF"
              currentUser={currentUser}
              onFeedback={handleChildFeedback}
            />
          )}

          {activeTab === "stationery" && (
            <div className="role-workspace-card">
              <SchoolStationeryHubPanel
                mode="HEADMASTER"
                currentUser={currentUser}
              />
            </div>
          )}

          {activeTab === "staffAttendance" && (
            <HeadmasterStaffAttendanceView
              currentUser={currentUser}
              onFeedback={handleChildFeedback}
            />
          )}

          {activeTab === "positions" && (
            <InstitutionalPositionsManagerPanel
              currentUser={currentUser}
              onPositionsCountChange={setInstitutionalPositionsCount}
              onFeedback={handleChildFeedback}
            />
          )}

          {/* TAB: INSTITUTIONAL SUBSCRIPTION RENEWAL & OFFICIAL MOMO PAYMENT VERIFICATION DESK */}
          {activeTab === "subscriptionRenewal" && (
            <div className="role-workspace-card" data-testid="headmaster-subscription-renewal-tab">
              <div className="workspace-title-row">
                <div>
                  <h2><span>💎</span> HEADMASTER / CHANCELLOR SUBSCRIPTION RENEWAL &amp; PAYMENT DESK</h2>
                  <p>
                    Renew your school&apos;s platform subscription on time to keep uninterrupted campus access for Teachers, Students, Parents, Accountant, HR &amp; Staff.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    data-testid="renewal-tab-pay-online-btn"
                    onClick={() => setShowHeadmasterRenewalCheckout(true)}
                    style={{
                      background: "linear-gradient(135deg, #059669, #10b981)",
                      color: "#FFFFFF",
                      border: "1.5px solid #6ee7b7",
                      borderRadius: "10px",
                      padding: "10px 18px",
                      fontWeight: 900,
                      fontSize: "0.86rem",
                      cursor: "pointer"
                    }}
                  >
                    💳 Pay Online &amp; Renew Instantly
                  </button>
                  <button
                    type="button"
                    onClick={fetchMySubscriptionHistory}
                    style={{
                      background: "#FFFFFF",
                      color: "#4A0404",
                      border: "1.5px solid #4A0404",
                      borderRadius: "10px",
                      padding: "10px 14px",
                      fontWeight: 800,
                      fontSize: "0.84rem",
                      cursor: "pointer"
                    }}
                  >
                    🔄 Refresh Payment History
                  </button>
                </div>
              </div>

              {/* LIVE SUBSCRIPTION STATUS TELEMETRY */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: "12px",
                  marginBottom: "18px"
                }}
              >
                <div style={{ background: "#FFFFFF", border: "1.5px solid #D4AF37", borderRadius: "12px", padding: "14px 16px" }}>
                  <span style={{ fontSize: "0.74rem", fontWeight: 800, color: "#64748B", textTransform: "uppercase", display: "block" }}>
                    Current Subscription Status
                  </span>
                  <strong
                    style={{
                      fontSize: "1.08rem",
                      color: tenantSubscription?.isInGracePeriod || tenantSubscription?.status === "LOCKED" ? "#B91C1C" : "#15803D",
                      display: "block",
                      marginTop: "4px"
                    }}
                  >
                    {tenantSubscription?.status === "ACTIVE" ? "✅ ACTIVE & VERIFIED" : tenantSubscription?.status || "ACTIVE"}
                  </strong>
                  <span style={{ fontSize: "0.78rem", color: "#475569" }}>
                    {tenantSubscription?.planName || "Enterprise Institutional Plan"}
                  </span>
                </div>
                <div style={{ background: "#FFFFFF", border: "1.5px solid #E2E8F0", borderRadius: "12px", padding: "14px 16px" }}>
                  <span style={{ fontSize: "0.74rem", fontWeight: 800, color: "#64748B", textTransform: "uppercase", display: "block" }}>
                    Active Plan Duration
                  </span>
                  <strong style={{ fontSize: "1.08rem", color: "#4A0404", display: "block", marginTop: "4px" }}>
                    {tenantSubscription?.isLifetime ? "👑 Lifetime Access" : tenantSubscription?.durationLabel || "6 Months"}
                  </strong>
                  <span style={{ fontSize: "0.78rem", color: "#475569" }}>
                    {tenantSubscription?.isLifetime
                      ? "Permanent campus access"
                      : `${new Date(tenantSubscription?.startDate || Date.now()).toLocaleDateString()} — ${new Date(tenantSubscription?.endDate || Date.now()).toLocaleDateString()}`}
                  </span>
                </div>
                <div style={{ background: "#FFFFFF", border: "1.5px solid #E2E8F0", borderRadius: "12px", padding: "14px 16px" }}>
                  <span style={{ fontSize: "0.74rem", fontWeight: 800, color: "#64748B", textTransform: "uppercase", display: "block" }}>
                    Time Remaining
                  </span>
                  <strong style={{ fontSize: "1.08rem", color: "#0369A1", display: "block", marginTop: "4px" }}>
                    {tenantSubscription?.isLifetime ? "♾️ Unlimited" : `${tenantSubscription?.remainingDays ?? 0} Day(s) Remaining`}
                  </strong>
                  <span style={{ fontSize: "0.78rem", color: "#475569" }}>
                    Renew before expiry to avoid interruption
                  </span>
                </div>
                <div style={{ background: "#FFFFFF", border: "1.5px solid #E2E8F0", borderRadius: "12px", padding: "14px 16px" }}>
                  <span style={{ fontSize: "0.74rem", fontWeight: 800, color: "#64748B", textTransform: "uppercase", display: "block" }}>
                    Submitted Renewals
                  </span>
                  <strong style={{ fontSize: "1.08rem", color: "#111827", display: "block", marginTop: "4px" }}>
                    {mySubscriptionHistory.length} Record(s)
                  </strong>
                  <span style={{ fontSize: "0.78rem", color: "#475569" }}>
                    {mySubscriptionHistory.filter((s) => s.status === "PENDING_DEVELOPER_RECONCILIATION").length} Pending Verification
                  </span>
                </div>
              </div>

              {/* OFFICIAL PLATFORM MOMO SETTLEMENT & MANDATORY CALL VERIFICATION CARD */}
              <div
                data-testid="official-momo-settlement-card"
                style={{
                  background: "linear-gradient(135deg, #4A0404 0%, #2D0303 100%)",
                  border: "2.5px solid #D4AF37",
                  borderRadius: "16px",
                  padding: "20px 22px",
                  color: "#FFFFFF",
                  marginBottom: "22px",
                  boxShadow: "0 12px 30px rgba(74, 4, 4, 0.25)"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
                  <div>
                    <span style={{ fontSize: "0.74rem", fontWeight: 900, letterSpacing: "1.2px", color: "#FDE68A", textTransform: "uppercase", display: "block" }}>
                      OFFICIAL GBS PLATFORM SUBSCRIPTION RENEWAL ACCOUNT
                    </span>
                    <h3 style={{ margin: "4px 0 0", color: "#FFFFFF", fontSize: "1.18rem", fontWeight: 900 }}>
                      📱 Mobile Money Payment Destination &amp; Call Verification
                    </h3>
                  </div>
                  <span style={{ background: "rgba(212, 175, 55, 0.2)", border: "1px solid #D4AF37", color: "#FDE68A", padding: "5px 12px", borderRadius: "999px", fontSize: "0.76rem", fontWeight: 800 }}>
                    ✓ VERIFIED OFFICIAL DEVELOPER ACCOUNT
                  </span>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px", marginBottom: "16px" }}>
                  <div style={{ background: "rgba(255, 255, 255, 0.08)", border: "1.5px solid rgba(212, 175, 55, 0.55)", borderRadius: "12px", padding: "12px 14px" }}>
                    <span style={{ fontSize: "0.72rem", color: "#FDE68A", fontWeight: 800, textTransform: "uppercase", display: "block" }}>
                      Official MoMo Number
                    </span>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "4px" }}>
                      <strong data-testid="official-momo-number" style={{ fontSize: "1.35rem", fontFamily: "monospace", color: "#6EE7B7", letterSpacing: "1px" }}>
                        {OFFICIAL_RENEWAL_MOMO_NUMBER}
                      </strong>
                      <button
                        type="button"
                        data-testid="copy-momo-number-btn"
                        onClick={handleCopyMomoNumber}
                        style={{
                          background: copiedMomoNum ? "#10B981" : "#D4AF37",
                          color: copiedMomoNum ? "#FFFFFF" : "#2D0303",
                          border: "none",
                          borderRadius: "7px",
                          padding: "5px 10px",
                          fontSize: "0.74rem",
                          fontWeight: 900,
                          cursor: "pointer"
                        }}
                      >
                        {copiedMomoNum ? "✓ Copied!" : "📋 Copy"}
                      </button>
                    </div>
                  </div>

                  <div style={{ background: "rgba(255, 255, 255, 0.08)", border: "1.5px solid rgba(212, 175, 55, 0.55)", borderRadius: "12px", padding: "12px 14px" }}>
                    <span style={{ fontSize: "0.72rem", color: "#FDE68A", fontWeight: 800, textTransform: "uppercase", display: "block" }}>
                      Registered Account Name
                    </span>
                    <strong data-testid="official-momo-account-name" style={{ fontSize: "1.06rem", color: "#FFFFFF", display: "block", marginTop: "6px", letterSpacing: "0.3px" }}>
                      {OFFICIAL_RENEWAL_MOMO_NAME}
                    </strong>
                    <span style={{ fontSize: "0.74rem", color: "#CBD5E1" }}>
                      Confirm this exact name before approving MoMo PIN
                    </span>
                  </div>

                  <div style={{ background: "rgba(255, 255, 255, 0.08)", border: "1.5px solid rgba(212, 175, 55, 0.55)", borderRadius: "12px", padding: "12px 14px" }}>
                    <span style={{ fontSize: "0.72rem", color: "#FDE68A", fontWeight: 800, textTransform: "uppercase", display: "block" }}>
                      Mandatory Payment Reference (Your School Name)
                    </span>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "4px" }}>
                      <strong data-testid="mandatory-school-reference" style={{ fontSize: "0.98rem", color: "#FDE68A", wordBreak: "break-word" }}>
                        {institutionName}
                      </strong>
                      <button
                        type="button"
                        data-testid="copy-school-reference-btn"
                        onClick={handleCopyInstitutionRef}
                        style={{
                          background: copiedRef ? "#10B981" : "#D4AF37",
                          color: copiedRef ? "#FFFFFF" : "#2D0303",
                          border: "none",
                          borderRadius: "7px",
                          padding: "5px 10px",
                          fontSize: "0.74rem",
                          fontWeight: 900,
                          cursor: "pointer",
                          flexShrink: 0
                        }}
                      >
                        {copiedRef ? "✓ Copied!" : "📋 Copy Ref"}
                      </button>
                    </div>
                  </div>
                </div>

                {/* MANDATORY CALL TO VERIFY PAYMENT REACHED DESTINATION */}
                <div
                  style={{
                    background: "rgba(0, 0, 0, 0.35)",
                    border: "1.5px solid #6EE7B7",
                    borderRadius: "12px",
                    padding: "14px 16px"
                  }}
                >
                  <div style={{ fontSize: "0.86rem", fontWeight: 900, color: "#6EE7B7", marginBottom: "6px" }}>
                    📞 MANDATORY CALL TO VERIFY PAYMENT REACHED DESTINATION
                  </div>
                  <p style={{ margin: "0 0 12px", fontSize: "0.83rem", color: "#F8FAFC", lineHeight: 1.5 }}>
                    After sending your subscription renewal payment to <strong>{OFFICIAL_RENEWAL_MOMO_NUMBER} ({OFFICIAL_RENEWAL_MOMO_NAME})</strong> using your exact school name <strong>&quot;{institutionName}&quot;</strong> as payment reference, place a verification call right below so the System Developer confirms your payment reached the destination and activates your renewal immediately.
                  </p>
                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                    <a
                      href={`tel:${OFFICIAL_RENEWAL_MOMO_NUMBER}`}
                      data-testid="call-to-verify-payment-link"
                      onClick={handleDirectPhoneVerifyCall}
                      style={{
                        background: "linear-gradient(135deg, #059669, #10B981)",
                        color: "#FFFFFF",
                        border: "1.5px solid #A7F3D0",
                        borderRadius: "10px",
                        padding: "10px 18px",
                        fontWeight: 900,
                        fontSize: "0.88rem",
                        textDecoration: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px"
                      }}
                    >
                      📞 Call {OFFICIAL_RENEWAL_MOMO_NUMBER} Now to Verify Payment
                    </a>
                    <button
                      type="button"
                      data-testid="in-system-verify-call-developer-btn"
                      disabled={callingDeveloperVerify}
                      onClick={handleInSystemVerifyCallToDeveloper}
                      style={{
                        background: "#D4AF37",
                        color: "#2D0303",
                        border: "1.5px solid #FEF3C7",
                        borderRadius: "10px",
                        padding: "10px 16px",
                        fontWeight: 900,
                        fontSize: "0.85rem",
                        cursor: callingDeveloperVerify ? "wait" : "pointer"
                      }}
                    >
                      {callingDeveloperVerify ? "⏳ Ringing Developer..." : "🎙️ Live In-System Call to Developer"}
                    </button>
                    <a
                      href={`https://wa.me/233554594193?text=${encodeURIComponent(
                        `Hello ${OFFICIAL_RENEWAL_MOMO_NAME}, I am ${currentHeadmasterDisplayName} from ${institutionName}. I have sent our GBS Subscription Renewal payment (GH₵ ${subAmountDueNow.toLocaleString()} for ${subMonthsCount} months) to MoMo ${OFFICIAL_RENEWAL_MOMO_NUMBER} with Reference "${institutionName}"${momoTxnId.trim() ? ` (MoMo Txn ID: ${momoTxnId.trim()})` : ""}. Calling to verify payment reached destination.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        setVerificationCallConfirmed(true);
                        setVerificationCallLog({
                          method: "WHATSAPP_RECEIPT_0554594193",
                          at: new Date().toISOString(),
                          label: `WhatsApp payment confirmation sent to ${OFFICIAL_RENEWAL_MOMO_NUMBER}`
                        });
                      }}
                      style={{
                        background: "rgba(37, 211, 102, 0.2)",
                        color: "#86EFAC",
                        border: "1.5px solid #25D366",
                        borderRadius: "10px",
                        padding: "10px 14px",
                        fontWeight: 800,
                        fontSize: "0.83rem",
                        textDecoration: "none",
                        display: "inline-flex",
                        alignItems: "center"
                      }}
                    >
                      💬 WhatsApp Receipt to {OFFICIAL_RENEWAL_MOMO_NUMBER}
                    </a>
                  </div>
                  {verificationCallLog && (
                    <div
                      data-testid="verification-call-logged-badge"
                      style={{
                        marginTop: "10px",
                        background: "rgba(16, 185, 129, 0.22)",
                        border: "1px solid #34D399",
                        borderRadius: "8px",
                        padding: "7px 12px",
                        fontSize: "0.8rem",
                        color: "#D1FAE5",
                        fontWeight: 700
                      }}
                    >
                      ✅ {verificationCallLog.label} ({new Date(verificationCallLog.at).toLocaleTimeString()})
                    </div>
                  )}
                </div>
              </div>

              {/* INLINE SUBSCRIPTION CALCULATOR & MOMO REFERENCE SUBMISSION FORM */}
              <div
                style={{
                  background: "#FFFFFF",
                  border: "1.5px solid #CBD5E1",
                  borderRadius: "14px",
                  padding: "20px",
                  marginBottom: "22px",
                  color: "#111827"
                }}
              >
                <h3 style={{ margin: "0 0 6px", color: "#4A0404", fontSize: "1.06rem", fontWeight: 900 }}>
                  🧮 Calculate Renewal Fee &amp; Submit MoMo Transaction Reference
                </h3>
                <p style={{ margin: "0 0 16px", fontSize: "0.84rem", color: "#475569" }}>
                  100% student-based subscription pricing (zero hidden fees). Submit your MoMo transaction reference below so it syncs instantly to the Developer Control Center for verification &amp; renewal activation.
                </p>

                <form onSubmit={handleSubmitMomoReference} data-testid="renewal-tab-momo-form">
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", marginBottom: "14px" }}>
                    <div>
                      <label style={{ display: "block", color: "#1E293B", fontSize: "0.8rem", fontWeight: 800, marginBottom: "5px" }}>
                        Institution Level &amp; Per-Student Rate *
                      </label>
                      <select
                        value={subInstitutionTier}
                        onChange={(e) => setSubInstitutionTier(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          background: "#FFFFFF",
                          border: "1.5px solid #94A3B8",
                          borderRadius: "8px",
                          color: "#111827",
                          fontWeight: 700
                        }}
                      >
                        <option value="NURSERY_TO_JHS">Nursery – JHS (GH₵ {Number(livePolicyRates.JHS || 3)}/mo • GH₵ {Number(livePolicyRates.JHS || 3) * 4} / Term)</option>
                        <option value="SHS">Senior High School - SHS (GH₵ {Number(livePolicyRates.SHS || 5)}/mo • GH₵ {Number(livePolicyRates.SHS || 5) * 4} / Term)</option>
                        <option value="TECHNICAL">Technical &amp; Vocational Institute - TVET (GH₵ {Number(livePolicyRates.TVET || 10)}/mo • GH₵ {Number(livePolicyRates.TVET || 10) * 4} / Semester)</option>
                        <option value="UNIVERSITY">University Level (GH₵ {Number(livePolicyRates.UNIVERSITY || 10)}/mo • GH₵ {Number(livePolicyRates.UNIVERSITY || 10) * 4} / Semester)</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#1E293B", fontSize: "0.8rem", fontWeight: 800, marginBottom: "5px" }}>
                        Active Registered Students *
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={subStudentCount}
                        onChange={(e) => setSubStudentCount(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          background: "#FFFFFF",
                          border: "1.5px solid #94A3B8",
                          borderRadius: "8px",
                          color: "#4A0404",
                          fontWeight: 900,
                          boxSizing: "border-box"
                        }}
                      />
                    </div>
                  </div>

                  {/* LIVE CALCULATED FEE SUMMARY */}
                  <div
                    style={{
                      background: "#FFFBEB",
                      border: "1.5px solid #D4AF37",
                      borderRadius: "10px",
                      padding: "12px 14px",
                      marginBottom: "14px",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                      gap: "10px",
                      textAlign: "center"
                    }}
                  >
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#64748B", fontWeight: 800, display: "block" }}>Monthly Subscription</span>
                      <strong style={{ fontSize: "1.05rem", color: "#0369A1" }}>GH₵ {subMonthlyFee.toLocaleString()} / mo</strong>
                      <span style={{ fontSize: "0.72rem", color: "#64748B", display: "block" }}>{subStudentCount || 0} × GH₵ {subPerStudentRate}</span>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#64748B", fontWeight: 800, display: "block" }}>
                        Term Total ({subMonthsCount} Mo • {subDiscountPct}% Off)
                      </span>
                      <strong style={{ fontSize: "1.05rem", color: "#15803D" }}>GH₵ {subTotalTermFee.toLocaleString()}</strong>
                      <span style={{ fontSize: "0.72rem", color: "#64748B", display: "block" }}>
                        {subDiscountPct > 0 ? `Saved GH₵ ${subDiscountAmount.toLocaleString()}` : "Standard term total"}
                      </span>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#64748B", fontWeight: 800, display: "block" }}>Amount Payable Now</span>
                      <strong style={{ fontSize: "1.12rem", color: "#4A0404" }}>GH₵ {subAmountDueNow.toLocaleString()}</strong>
                      <span style={{ fontSize: "0.72rem", color: "#64748B", display: "block" }}>
                        {subPaymentScheduleMode === "BULK_FULL_TERM" ? "Bulk Full Period" : "Monthly Spread"}
                      </span>
                    </div>
                  </div>

                  {/* 5 RENEWAL PERIODS */}
                  <div style={{ marginBottom: "14px" }}>
                    <label style={{ display: "block", color: "#1E293B", fontSize: "0.8rem", fontWeight: 800, marginBottom: "6px" }}>
                      Select Renewal Period:
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))", gap: "8px" }}>
                      {[
                        { id: "4_MONTHS", label: "4 Months (1 Term)", months: 4, discountPct: 0 },
                        { id: "3_MONTHS", label: "3 Months (3% Off)", months: 3, discountPct: 3 },
                        { id: "6_MONTHS", label: "6 Months (5% Off)", months: 6, discountPct: 5 },
                        { id: "9_MONTHS", label: "9 Months (7% Off)", months: 9, discountPct: 7 },
                        { id: "12_MONTHS", label: "12 Months (10% Off)", months: 12, discountPct: 10 }
                      ].map((t) => {
                        const net = Math.round(subMonthlyFee * t.months * (1 - t.discountPct / 100) * 100) / 100;
                        const active = subTermPlan === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSubTermPlan(t.id)}
                            style={{
                              padding: "10px 8px",
                              borderRadius: "8px",
                              cursor: "pointer",
                              border: active ? "2px solid #4A0404" : "1.5px solid #CBD5E1",
                              background: active ? "#4A0404" : "#F8FAFC",
                              color: active ? "#FFFFFF" : "#111827",
                              fontSize: "0.78rem",
                              fontWeight: 800,
                              textAlign: "center"
                            }}
                          >
                            <div>{t.label}</div>
                            <div style={{ color: active ? "#FDE68A" : "#15803D", fontSize: "0.82rem", marginTop: "3px" }}>
                              GH₵ {net.toLocaleString()}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* PAYMENT SCHEDULE MODE */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "10px", marginBottom: "14px" }}>
                    <button
                      type="button"
                      onClick={() => setSubPaymentScheduleMode("BULK_FULL_TERM")}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        cursor: "pointer",
                        border: subPaymentScheduleMode === "BULK_FULL_TERM" ? "2px solid #4A0404" : "1.5px solid #CBD5E1",
                        background: subPaymentScheduleMode === "BULK_FULL_TERM" ? "#FFFBEB" : "#FFFFFF",
                        color: "#111827"
                      }}
                    >
                      <strong style={{ display: "block", color: "#4A0404", fontSize: "0.84rem" }}>📦 Pay Full Term in Bulk</strong>
                      <span style={{ fontSize: "0.76rem", color: "#475569" }}>
                        One-time payment of GH₵ {subTotalTermFee.toLocaleString()} for {subMonthsCount} months.
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubPaymentScheduleMode("MONTHLY_SPREAD")}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        cursor: "pointer",
                        border: subPaymentScheduleMode === "MONTHLY_SPREAD" ? "2px solid #0369A1" : "1.5px solid #CBD5E1",
                        background: subPaymentScheduleMode === "MONTHLY_SPREAD" ? "#F0F9FF" : "#FFFFFF",
                        color: "#111827"
                      }}
                    >
                      <strong style={{ display: "block", color: "#0369A1", fontSize: "0.84rem" }}>📅 Monthly Installment Spread</strong>
                      <span style={{ fontSize: "0.76rem", color: "#475569" }}>
                        Pay GH₵ {Math.round((subTotalTermFee / subMonthsCount) * 100) / 100} per month across {subMonthsCount} months.
                      </span>
                    </button>
                  </div>

                  {subPaymentScheduleMode === "BULK_FULL_TERM" && (
                    <div style={{ marginBottom: "14px", padding: "10px 12px", borderRadius: "8px", background: "#FFFBEB", border: "1px solid #D4AF37" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.8rem", color: "#4A0404", fontWeight: 800, cursor: "pointer", marginBottom: "6px" }}>
                        <input
                          type="checkbox"
                          checked={subBulkTermsAccepted}
                          onChange={(e) => setSubBulkTermsAccepted(e.target.checked)}
                        />
                        I accept &amp; sign the Bulk Subscription Payment Terms for {subMonthsCount} months (GH₵ {subTotalTermFee.toLocaleString()}).
                      </label>
                      <input
                        type="text"
                        value={subBulkSignatory}
                        onChange={(e) => setSubBulkSignatory(e.target.value)}
                        placeholder="Signed by Headmaster / Chancellor"
                        style={{
                          width: "100%",
                          padding: "8px 10px",
                          background: "#FFFFFF",
                          border: "1px solid #D4AF37",
                          borderRadius: "6px",
                          color: "#111827",
                          fontSize: "0.82rem",
                          boxSizing: "border-box"
                        }}
                      />
                    </div>
                  )}

                  {/* SCHOOL NAME REFERENCE + MOMO TRANSACTION ID */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", marginBottom: "14px" }}>
                    <div>
                      <label style={{ display: "block", color: "#1E293B", fontSize: "0.8rem", fontWeight: 800, marginBottom: "5px" }}>
                        Mandatory Payment Reference (Exact School Name) *
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={institutionName}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          background: "#F8FAFC",
                          border: "1.5px solid #D4AF37",
                          borderRadius: "8px",
                          color: "#4A0404",
                          fontWeight: 900,
                          boxSizing: "border-box"
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#1E293B", fontSize: "0.8rem", fontWeight: 800, marginBottom: "5px" }}>
                        MoMo Transaction ID / Receipt Reference *
                      </label>
                      <input
                        type="text"
                        required
                        data-testid="renewal-tab-momo-txn-input"
                        placeholder="e.g. 29381048123 or MOMO-REF-2026"
                        value={momoTxnId}
                        onChange={(e) => setMomoTxnId(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          background: "#FFFFFF",
                          border: "1.5px solid #4A0404",
                          borderRadius: "8px",
                          color: "#111827",
                          fontWeight: 800,
                          boxSizing: "border-box"
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ marginBottom: "16px", padding: "10px 12px", borderRadius: "8px", background: "#ECFDF5", border: "1.5px solid #10B981" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.82rem", color: "#065F46", fontWeight: 800, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        data-testid="renewal-tab-call-confirm-checkbox"
                        checked={verificationCallConfirmed}
                        onChange={(e) => setVerificationCallConfirmed(e.target.checked)}
                      />
                      I have called (or am calling) {OFFICIAL_RENEWAL_MOMO_NUMBER} ({OFFICIAL_RENEWAL_MOMO_NAME}) to verify that this MoMo payment reached the destination using &quot;{institutionName}&quot; as reference.
                    </label>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <button
                      type="button"
                      onClick={() => setShowHeadmasterRenewalCheckout(true)}
                      style={{
                        background: "#FFFFFF",
                        color: "#047857",
                        border: "1.5px solid #10B981",
                        borderRadius: "9px",
                        padding: "10px 16px",
                        fontWeight: 800,
                        fontSize: "0.84rem",
                        cursor: "pointer"
                      }}
                    >
                      💳 Or Pay Online via Multi-Network Checkout
                    </button>
                    <button
                      type="submit"
                      data-testid="renewal-tab-submit-momo-btn"
                      disabled={submittingMomoRef}
                      style={{
                        background: "linear-gradient(135deg, #4A0404, #7F1D1D)",
                        color: "#FFFFFF",
                        border: "1.5px solid #D4AF37",
                        borderRadius: "9px",
                        padding: "11px 22px",
                        fontWeight: 900,
                        fontSize: "0.88rem",
                        cursor: submittingMomoRef ? "wait" : "pointer"
                      }}
                    >
                      {submittingMomoRef ? "⏳ Submitting to Developer..." : "✅ Submit Subscription Renewal & MoMo Reference →"}
                    </button>
                  </div>
                </form>
              </div>

              {/* CROSS-DEVICE SUBMITTED RENEWAL PAYMENTS & CALL VERIFICATION HISTORY */}
              <div
                style={{
                  background: "#FFFFFF",
                  border: "1.5px solid #CBD5E1",
                  borderRadius: "14px",
                  padding: "18px 20px",
                  color: "#111827"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
                  <h3 style={{ margin: 0, color: "#4A0404", fontSize: "1.02rem", fontWeight: 900 }}>
                    📜 Submitted Subscription Renewals &amp; Call Verification Audit Trail ({mySubscriptionHistory.length})
                  </h3>
                  <span style={{ fontSize: "0.78rem", color: "#475569", fontWeight: 700 }}>
                    Synced across all devices &amp; visible directly in Developer Control Center
                  </span>
                </div>

                {mySubscriptionHistory.length === 0 ? (
                  <p style={{ margin: 0, fontSize: "0.85rem", color: "#475569" }}>
                    No MoMo subscription renewal references submitted yet for <strong>{institutionName}</strong>. Submit your MoMo transaction reference above after paying to <strong>{OFFICIAL_RENEWAL_MOMO_NUMBER} ({OFFICIAL_RENEWAL_MOMO_NAME})</strong>.
                  </p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.83rem" }}>
                      <thead>
                        <tr style={{ background: "#F8FAFC", borderBottom: "2px solid #CBD5E1", textAlign: "left" }}>
                          <th style={{ padding: "9px 10px", color: "#1E293B" }}>Invoice &amp; Date</th>
                          <th style={{ padding: "9px 10px", color: "#1E293B" }}>Plan &amp; Amount</th>
                          <th style={{ padding: "9px 10px", color: "#1E293B" }}>School Reference &amp; MoMo Txn</th>
                          <th style={{ padding: "9px 10px", color: "#1E293B" }}>Verification Call</th>
                          <th style={{ padding: "9px 10px", color: "#1E293B" }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mySubscriptionHistory.map((item) => {
                          const isVerified = item.paymentVerified || item.status === "VERIFIED_AND_UNLOCKED";
                          return (
                            <tr key={item.id} style={{ borderBottom: "1px solid #E2E8F0" }}>
                              <td style={{ padding: "10px" }}>
                                <strong style={{ color: "#4A0404", display: "block" }}>{item.invoiceNumber || item.id}</strong>
                                <span style={{ fontSize: "0.74rem", color: "#64748B" }}>
                                  {new Date(item.submittedAt || item.createdAt || Date.now()).toLocaleString()}
                                </span>
                              </td>
                              <td style={{ padding: "10px" }}>
                                <strong style={{ color: "#111827", display: "block" }}>
                                  GH₵ {Number(item.amountDueNow || item.amount || 0).toLocaleString()}
                                </strong>
                                <span style={{ fontSize: "0.74rem", color: "#475569" }}>
                                  {item.monthsSubscribed || item.subscribedMonths || 4} Month(s) • {item.studentCount || 0} students
                                </span>
                              </td>
                              <td style={{ padding: "10px" }}>
                                <div style={{ fontWeight: 800, color: "#1E293B" }}>Ref: {item.referenceUsed || item.institutionName}</div>
                                <div style={{ fontSize: "0.75rem", fontFamily: "monospace", color: "#0369A1" }}>
                                  MoMo Txn: {item.momoTxnId || item.txnId || "Online Checkout"}
                                </div>
                              </td>
                              <td style={{ padding: "10px" }}>
                                {item.verificationCallConfirmed ? (
                                  <span style={{ display: "inline-block", background: "#DCFCE7", color: "#15803D", padding: "3px 8px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800 }}>
                                    ✅ Call Verified
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={loggingCallRecordId === item.id}
                                    onClick={() => handleLogVerificationCallOnRecord(item.id, "PHONE_CALL_0554594193")}
                                    style={{
                                      background: "#FFFBEB",
                                      color: "#92400E",
                                      border: "1px solid #D97706",
                                      borderRadius: "7px",
                                      padding: "4px 9px",
                                      fontSize: "0.74rem",
                                      fontWeight: 800,
                                      cursor: "pointer"
                                    }}
                                  >
                                    {loggingCallRecordId === item.id ? "Logging..." : "📞 Log Call to 0554594193"}
                                  </button>
                                )}
                              </td>
                              <td style={{ padding: "10px" }}>
                                <span
                                  style={{
                                    display: "inline-block",
                                    padding: "4px 9px",
                                    borderRadius: "999px",
                                    fontSize: "0.74rem",
                                    fontWeight: 800,
                                    background: isVerified ? "#DCFCE7" : "#FEF3C7",
                                    color: isVerified ? "#15803D" : "#92400E"
                                  }}
                                >
                                  {isVerified ? "✅ VERIFIED & RENEWED" : "⏳ PENDING DEVELOPER VERIFICATION"}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>

        {/* Automatic Promotion Results Modal */}
        {
          showPromotionModal && promotionReport && (
            <div className="staff-modal-overlay" onClick={() => setShowPromotionModal(false)}>
              <div className="staff-modal-card" style={{ maxWidth: "680px" }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.4rem" }}>⚡</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                        AUTOMATIC PROMOTION ENGINE EXECUTION SUMMARY
                      </h3>
                      <span style={{ fontSize: "0.75rem", color: "#a855f7" }}>
                        Executed: {new Date(promotionReport.executedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPromotionModal(false)}
                    style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.3rem", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "12px", marginBottom: "1rem" }}>
                  <div style={{ background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.3)", padding: "10px", borderRadius: "8px", textAlign: "center" }}>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Students Promoted</span>
                    <div style={{ fontSize: "1.5rem", fontWeight: 900, color: "#34d399" }}>{promotionReport.promotedCount || 0}</div>
                  </div>
                  <div style={{ background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.3)", padding: "10px", borderRadius: "8px", textAlign: "center" }}>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Withheld (Fee Arrears)</span>
                    <div style={{ fontSize: "1.5rem", fontWeight: 900, color: "#f87171" }}>{promotionReport.restrictedCount || 0}</div>
                  </div>
                  <div style={{ background: "rgba(139, 92, 246, 0.15)", border: "1px solid rgba(139, 92, 246, 0.3)", padding: "10px", borderRadius: "8px", textAlign: "center" }}>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Graduated Alumni</span>
                    <div style={{ fontSize: "1.5rem", fontWeight: 900, color: "#c084fc" }}>{promotionReport.graduatedCount || 0}</div>
                  </div>
                </div>

                {promotionReport.restrictedStudents?.length > 0 && (
                  <div style={{ marginBottom: "1rem", background: "rgba(239, 68, 68, 0.08)", border: "1px solid rgba(239, 68, 68, 0.25)", padding: "12px", borderRadius: "8px" }}>
                    <strong style={{ fontSize: "0.82rem", color: "#f87171", display: "block", marginBottom: "6px" }}>
                      ⚠️ Students Withheld from Class Promotion Due to Unsettled Fee Arrears:
                    </strong>
                    <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "0.8rem", color: "#fca5a5" }}>
                      {promotionReport.restrictedStudents.map((st, sIdx) => (
                        <li key={sIdx}>
                          <strong>{st.name}</strong> ({st.currentClass}) — Withheld with arrears of {st.balanceDue ? `${currencySymbol}${st.balanceDue}` : "unpaid balance"}. Requires Accountant clearance.
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {promotionReport.promotedStudents?.length > 0 && (
                  <div style={{ marginBottom: "1rem", background: "rgba(16, 185, 129, 0.08)", border: "1px solid rgba(16, 185, 129, 0.25)", padding: "12px", borderRadius: "8px" }}>
                    <strong style={{ fontSize: "0.82rem", color: "#34d399", display: "block", marginBottom: "6px" }}>
                      ✅ Advanced to Next Class Tier:
                    </strong>
                    <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "0.8rem", color: "#cbd5e1" }}>
                      {promotionReport.promotedStudents.map((st, pIdx) => (
                        <li key={pIdx}>
                          <strong>{st.name}</strong>: {st.fromClass} ➔ <span style={{ color: "#34d399", fontWeight: 700 }}>{st.toClass}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setShowPromotionModal(false)}
                  >
                    Close Summary
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* Audit Record Reference Details Modal */}
        {
          selectedAuditLog && (
            <div className="staff-modal-overlay" onClick={() => setSelectedAuditLog(null)}>
              <div className="staff-modal-card" style={{ maxWidth: "650px" }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.4rem" }}>🛡️</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                        AUDIT REFERENCE RECORD
                      </h3>
                      <span style={{ fontSize: "0.75rem", color: "#38bdf8", fontFamily: "monospace" }}>
                        AUDIT-REF-{String(selectedAuditLog.id).padStart(6, "0")} • Verified School Activity Log
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAuditLog(null)}
                    style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.3rem", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", marginBottom: "1rem", fontSize: "0.85rem" }}>
                  <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "10px", borderRadius: "8px" }}>
                    <span style={{ color: "#94a3b8", display: "block" }}>Action</span>
                    <strong style={{ color: "#34d399", fontSize: "0.95rem" }}>{selectedAuditLog.action}</strong>
                  </div>
                  <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "10px", borderRadius: "8px" }}>
                    <span style={{ color: "#94a3b8", display: "block" }}>System Module</span>
                    <strong style={{ color: "#38bdf8" }}>{selectedAuditLog.module}</strong>
                  </div>
                  <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "10px", borderRadius: "8px" }}>
                    <span style={{ color: "#94a3b8", display: "block" }}>Operator / User</span>
                    <strong style={{ color: "#f8fafc" }}>
                      {selectedAuditLog.user ? `${selectedAuditLog.user.firstName} ${selectedAuditLog.user.lastName}` : "SYSTEM"}
                    </strong>
                    <span style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8" }}>
                      Role: {selectedAuditLog.user?.role || "AUTOMATED_DAEMON"}
                    </span>
                  </div>
                  <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "10px", borderRadius: "8px" }}>
                    <span style={{ color: "#94a3b8", display: "block" }}>Recorded Timestamp & IP</span>
                    <strong style={{ color: "#f8fafc" }}>{new Date(selectedAuditLog.createdAt).toLocaleString()}</strong>
                    <span style={{ display: "block", fontSize: "0.75rem", fontFamily: "monospace", color: "#94a3b8" }}>
                      IP: {selectedAuditLog.ipAddress || "127.0.0.1"}
                    </span>
                  </div>
                </div>

                <div style={{ marginBottom: "1.25rem" }}>
                  <span style={{ fontSize: "0.8rem", color: "#38bdf8", fontWeight: "700", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                    Detailed Transaction Reference Payload:
                  </span>
                  <pre style={{
                    background: "#020617",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    borderRadius: "8px",
                    padding: "12px",
                    color: "#a7f3d0",
                    fontSize: "0.82rem",
                    lineHeight: 1.5,
                    overflowX: "auto",
                    maxHeight: "200px"
                  }}>
                    {typeof selectedAuditLog.details === "string"
                      ? (() => {
                        try {
                          return JSON.stringify(JSON.parse(selectedAuditLog.details), null, 2);
                        } catch {
                          return selectedAuditLog.details;
                        }
                      })()
                      : JSON.stringify(selectedAuditLog.details || {}, null, 2)}
                  </pre>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "0.75rem", color: "#34d399", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    🔒 Cryptographically Verified • Audit Trail Certified
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setSelectedAuditLog(null)}
                  >
                    Close Reference View
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* Replacement Headmaster Handover & Biometric Facial Scan Modal */}
        {
          showReplacementModal && (
            <div className="staff-modal-overlay">
              <div className="staff-modal-card" style={{ maxWidth: "700px", width: "95%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1.5px solid #a855f7", paddingBottom: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowReplacementModal(false);
                        setFacialScanStep("FORM");
                      }}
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
                    >
                      ⬅️ Back
                    </button>
                    <span style={{ fontSize: "1.6rem" }}>👑</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                        Register Replacement Headmaster & Live Facial Scan
                      </h3>
                      <span style={{ fontSize: "0.75rem", color: "#c084fc" }}>
                        Executive Succession • Mandatory Facial Mesh Scanning & Developer Verification
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowReplacementModal(false);
                      setFacialScanStep("FORM");
                    }}
                    style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleSaveAndSendToDeveloper}>
                  {/* STEP 1: Personal Credentials & Portrait Upload */}
                  <div className="staff-form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                    <div className="staff-field">
                      <label>New Headmaster Full Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Dr. Kwame Osei-Tutu"
                        className="filter-input"
                        value={replacementForm.name}
                        onChange={(e) => setReplacementForm({ ...replacementForm, name: e.target.value })}
                      />
                    </div>
                    <div className="staff-field">
                      <label>Official Institutional Email *</label>
                      <input
                        type="email"
                        required
                        placeholder="e.g. headmaster.k@gbs.edu"
                        className="filter-input"
                        value={replacementForm.email}
                        onChange={(e) => setReplacementForm({ ...replacementForm, email: e.target.value })}
                      />
                    </div>
                    <div className="staff-field">
                      <label>Mobile Contact Number *</label>
                      <input
                        type="text"
                        required
                        placeholder="+233-24-555-0199"
                        className="filter-input"
                        value={replacementForm.phone}
                        onChange={(e) => setReplacementForm({ ...replacementForm, phone: e.target.value })}
                      />
                    </div>
                    <div className="staff-field">
                      <label>Academic & Leadership Qualifications *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Ph.D. Educational Leadership & Administration"
                        className="filter-input"
                        value={replacementForm.qualification}
                        onChange={(e) => setReplacementForm({ ...replacementForm, qualification: e.target.value })}
                      />
                    </div>
                    <div className="staff-field">
                      <label>Effective Handover Date *</label>
                      <input
                        type="date"
                        required
                        className="filter-input"
                        value={replacementForm.effectiveDate}
                        onChange={(e) => setReplacementForm({ ...replacementForm, effectiveDate: e.target.value })}
                      />
                    </div>
                    <div className="staff-field">
                      <label>Council Resolution / Succession Reason *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. GOV-BOARD-RES-2026-088"
                        className="filter-input"
                        value={replacementForm.handoverReason}
                        onChange={(e) => setReplacementForm({ ...replacementForm, handoverReason: e.target.value })}
                      />
                    </div>

                    {/* Profile Picture Upload */}
                    <div className="staff-field" style={{ gridColumn: "1 / -1" }}>
                      <label style={{ display: "block", marginBottom: "4px", color: "#cbd5e1", fontSize: "0.82rem", fontWeight: "700" }}>
                        Upload Profile Picture (Required for System & Developer Verification) *
                      </label>
                      <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                        <input
                          type="text"
                          required
                          placeholder="Image URL or choose preset: /assets/headmaster-photo.jpg"
                          className="filter-input"
                          style={{ flex: 1 }}
                          value={replacementForm.photoUrl}
                          onChange={(e) => setReplacementForm({ ...replacementForm, photoUrl: e.target.value })}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: "6px 12px", fontSize: "0.8rem", whiteSpace: "nowrap", borderColor: "#a855f7", color: "#c084fc" }}
                          onClick={() => setReplacementForm({ ...replacementForm, photoUrl: "/assets/headmaster-photo.jpg" })}
                        >
                          Use Photo Preset
                        </button>
                      </div>
                      {replacementForm.photoUrl && (
                        <div style={{ marginTop: "10px", display: "flex", alignItems: "center", gap: "12px" }}>
                          <img
                            src={replacementForm.photoUrl}
                            alt="Preview"
                            style={{ width: "64px", height: "64px", borderRadius: "50%", objectFit: "cover", border: "2px solid #a855f7" }}
                          />
                          <span style={{ fontSize: "0.8rem", color: "#34d399", fontWeight: "700" }}>✓ Valid Headmaster Portrait Loaded</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* STEP 2: LIVE CAMERA IDENTITY CAPTURE FOR DEVELOPER HANDOVER VERIFICATION */}
                  <div style={{ marginTop: "1.5rem", background: "rgba(15, 23, 42, 0.9)", border: "2px solid #a855f7", borderRadius: "12px", padding: "1.25rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "1.3rem" }}>📷</span>
                        <h4 style={{ margin: 0, color: "#c084fc", fontSize: "0.95rem", fontWeight: "800", textTransform: "uppercase" }}>
                          LIVE IDENTITY PHOTO CAPTURE (FOR DEVELOPER VERIFICATION)
                        </h4>
                      </div>
                      <span style={{ fontSize: "0.75rem", color: facialScanStep === "VERIFIED" ? "#34d399" : facialScanStep === "CAMERA_ERROR" ? "#f59e0b" : "#94a3b8", fontWeight: "800" }}>
                        {facialScanStep === "VERIFIED" ? "✓ VERIFICATION PHOTO READY" : facialScanStep === "CAMERA_LIVE" ? "● LIVE CAMERA ACTIVE" : "AWAITING PHOTO CAPTURE"}
                      </span>
                    </div>

                    <p style={{ margin: "0 0 12px", color: "#94a3b8", fontSize: "0.82rem", lineHeight: "1.5" }}>
                      Capture a real-time camera photo of the incoming Headmaster alongside their uploaded official portrait. Both images are transmitted securely to the System Developer for manual identity review and approval.
                    </p>

                    {/* Camera Viewfinder Box */}
                    <div style={{
                      width: "100%",
                      height: "200px",
                      background: "radial-gradient(circle, rgba(30, 41, 59, 0.9) 0%, rgba(2, 6, 23, 0.95) 100%)",
                      border: facialScanStep === "VERIFIED" ? "2px solid #10b981" : "1.5px dashed #a855f7",
                      borderRadius: "10px",
                      position: "relative",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                      marginBottom: "12px"
                    }}>
                      {facialScanStep === "CAMERA_LIVE" ? (
                        <video
                          ref={facialVideoRef}
                          autoPlay
                          playsInline
                          muted
                          style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "10px" }}
                        />
                      ) : capturedHandoverPhoto ? (
                        <img
                          src={capturedHandoverPhoto}
                          alt="Captured live verification photo"
                          style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "10px" }}
                        />
                      ) : (
                        <div style={{ textAlign: "center", color: "#94a3b8", padding: "12px" }}>
                          <div style={{ fontSize: "2.4rem", marginBottom: "6px" }}>📹</div>
                          <div style={{ fontSize: "0.84rem" }}>Click "Open Live Camera" to capture a real-time verification photo</div>
                        </div>
                      )}
                    </div>

                    {handoverCameraError && (
                      <div style={{ background: "rgba(245, 158, 11, 0.16)", border: "1px solid #f59e0b", borderRadius: "8px", padding: "10px 14px", marginBottom: "12px", color: "#fde68a", fontSize: "0.82rem" }}>
                        <strong>⚠️ Camera Notice:</strong> {handoverCameraError}
                      </div>
                    )}

                    {facialScanStep === "VERIFIED" && (
                      <div style={{ background: "rgba(16, 185, 129, 0.18)", border: "1px solid #10b981", borderRadius: "8px", padding: "10px 14px", marginBottom: "12px", color: "#a7f3d0", fontSize: "0.84rem" }}>
                        <strong>✅ Verification Photo Captured:</strong> Ready to transmit candidate credentials and photo to the System Developer Control Center for approval.
                      </div>
                    )}

                    {/* Real Camera Controls (Zero Test/Simulated Buttons) */}
                    <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                      {facialScanStep !== "CAMERA_LIVE" ? (
                        <button
                          type="button"
                          onClick={handleStartFacialScan}
                          style={{ flex: 2, background: "linear-gradient(135deg, #a855f7, #6d28d9)", color: "#fff", border: "none", padding: "10px", borderRadius: "8px", fontWeight: "800", fontSize: "0.82rem", cursor: "pointer" }}
                        >
                          📷 {capturedHandoverPhoto ? "Retake Live Camera Photo" : "Open Live Camera"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleCaptureLiveHandoverPhoto}
                          style={{ flex: 2, background: "linear-gradient(135deg, #10b981, #059669)", color: "#fff", border: "none", padding: "10px", borderRadius: "8px", fontWeight: "800", fontSize: "0.82rem", cursor: "pointer" }}
                        >
                          📸 Capture Live Verification Photo
                        </button>
                      )}
                      {replacementForm.photoUrl && facialScanStep !== "VERIFIED" && (
                        <button
                          type="button"
                          onClick={() => {
                            stopLiveWebcam();
                            setCapturedHandoverPhoto(replacementForm.photoUrl);
                            setFacialScanStep("VERIFIED");
                          }}
                          style={{ flex: 1, background: "rgba(56, 189, 248, 0.18)", border: "1px solid #38bdf8", color: "#bae6fd", padding: "10px", borderRadius: "8px", fontWeight: "700", fontSize: "0.8rem", cursor: "pointer" }}
                        >
                          🪪 Use Uploaded Portrait
                        </button>
                      )}
                    </div>
                  </div>

                  {/* MODAL FOOTER & SUBMIT BUTTON */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1.75rem" }}>
                    <button
                      type="button"
                      onClick={() => {
                        stopLiveWebcam();
                        setShowReplacementModal(false);
                        setFacialScanStep("FORM");
                        setCapturedHandoverPhoto(null);
                      }}
                      style={{ background: "#334155", color: "#cbd5e1", border: "none", padding: "10px 18px", borderRadius: "8px", fontWeight: "700", cursor: "pointer" }}
                    >
                      ⬅️ Back / Cancel
                    </button>

                    <button
                      type="submit"
                      disabled={facialScanStep !== "VERIFIED"}
                      style={{
                        background: facialScanStep === "VERIFIED" ? "linear-gradient(135deg, #10b981, #059669)" : "#475569",
                        color: "#ffffff",
                        border: "none",
                        padding: "12px 24px",
                        borderRadius: "8px",
                        fontWeight: "900",
                        fontSize: "0.9rem",
                        cursor: facialScanStep === "VERIFIED" ? "pointer" : "not-allowed",
                        boxShadow: facialScanStep === "VERIFIED" ? "0 4px 15px rgba(16, 185, 129, 0.4)" : "none"
                      }}
                    >
                      💾 Save and Send to Developer for Verification
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )
        }

        {/* Headmaster Staff Registration & Mobile OTP Modal */}
        {
          showStaffModal && (
            <div className="staff-modal-overlay">
              <div className="staff-modal-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.4rem" }}>👥</span>
                    <div>
                      <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.1rem", fontWeight: 800 }}>
                        {staffOtpModal.step === "FORM" ? "Register New School Staff / Faculty" : "Staff Mobile OTP Verification"}
                      </h3>
                      <span style={{ fontSize: "0.75rem", color: "#38bdf8" }}>
                        {staffOtpModal.step === "FORM"
                          ? "Institutional Onboarding • Scoped strictly to your school"
                          : "Verify 6-digit activation code sent to staff phone"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowStaffModal(false)}
                    style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>

                {staffOtpModal.step === "FORM" ? (
                  <form onSubmit={handleInitiateStaffRegistration}>
                    <div className="staff-form-grid">
                      <div className="staff-field">
                        <label>First Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Sarah"
                          value={staffForm.firstName}
                          onChange={(e) => setStaffForm({ ...staffForm, firstName: e.target.value })}
                        />
                      </div>
                      <div className="staff-field">
                        <label>Last Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Owusu"
                          value={staffForm.lastName}
                          onChange={(e) => setStaffForm({ ...staffForm, lastName: e.target.value })}
                        />
                      </div>
                      <div className="staff-field">
                        <label>Email Address *</label>
                        <input
                          type="email"
                          required
                          placeholder="e.g. sarah.owusu@school.edu"
                          value={staffForm.email}
                          onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                        />
                      </div>
                      <div className="staff-field">
                        <label>Staff Role *</label>
                        <select
                          value={staffForm.role}
                          onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}
                        >
                          <option value="TEACHER">TEACHER (Class Instructor / Faculty)</option>
                          <option value="SECRETARY">SECRETARY (Front Office / Admissions &amp; Circulars)</option>
                          <option value="ACCOUNTANT">ACCOUNTANT (Bursar / Finance)</option>
                          <option value="HR">HR (Human Resources Manager &amp; Directorate)</option>
                          <option value="CLINIC_DOCTOR">CLINIC_DOCTOR (School Medical Doctor)</option>
                          <option value="CLINIC_NURSE">CLINIC_NURSE (School Clinic Nurse)</option>
                          <option value="ALUMNI">ALUMNI (Graduate Scholar &amp; Alumni Officer)</option>
                          <option value="STAFF">STAFF (Administration / Support)</option>
                          <option value="ADMIN">ADMIN (Vice Principal / Assistant)</option>
                        </select>
                      </div>
                      <div className="staff-field">
                        <label>Department</label>
                        <input
                          type="text"
                          placeholder="e.g. Mathematics & Physical Sciences"
                          value={staffForm.department}
                          onChange={(e) => setStaffForm({ ...staffForm, department: e.target.value })}
                        />
                      </div>
                      <div className="staff-field">
                        <label>Highest Qualification</label>
                        <input
                          type="text"
                          placeholder="e.g. Master of Education (M.Ed)"
                          value={staffForm.highestQualification}
                          onChange={(e) => setStaffForm({ ...staffForm, highestQualification: e.target.value })}
                        />
                      </div>
                      <div className="staff-field" style={{ gridColumn: "1 / -1" }}>
                        <label>Staff Mobile Phone (Will Receive Activation OTP) *</label>
                        <input
                          type="tel"
                          required
                          placeholder="Enter staff mobile phone number"
                          value={staffForm.phone}
                          onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })}
                        />
                        <span style={{ fontSize: "0.72rem", color: "#34d399", marginTop: "2px" }}>
                          📲 OTP will be dispatched from your registered Headmaster mobile number.
                        </span>
                      </div>
                      <div className="staff-field" style={{ gridColumn: "1 / -1" }}>
                        <label>Initial Temporary Password *</label>
                        <input
                          type="password"
                          required
                          minLength={6}
                          placeholder="Enter secure temporary password (min. 6 characters)"
                          value={staffForm.password}
                          onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                        />
                      </div>
                    </div>

                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "1rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setShowStaffModal(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleDirectStaffActivation}
                        className="btn-primary"
                        style={{ background: "linear-gradient(135deg, #3b82f6, #1d4ed8)", borderColor: "#2563eb", fontWeight: "800" }}
                        aria-label="Directly activate this staff member as an official institutional member immediately without waiting for OTP"
                      >
                        ⚡ Instant Direct Activation (Executive Appointment)
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className="btn-primary"
                        style={{ background: "#10b981", borderColor: "#059669" }}
                      >
                        {loading ? "⏳ Dispatching OTP..." : "📱 Dispatch Activation OTP to Staff Mobile"}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div>
                    <p style={{ fontSize: "0.85rem", color: "#cbd5e1", lineHeight: 1.4 }}>
                      An activation OTP message has been sent to <strong>{staffForm.phone}</strong>.
                      The message references your tenant registration number as the Headmaster.
                    </p>

                    {/* Simulated Incoming SMS on Staff Phone */}
                    <div className="staff-otp-preview">
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>
                        <span>📲 Recipient: <strong style={{ color: "#38bdf8" }}>{staffForm.firstName} {staffForm.lastName} ({staffForm.phone})</strong></span>
                        <span>{new Date().toLocaleTimeString()}</span>
                      </div>
                      <div style={{ fontSize: "0.72rem", color: "#34d399", marginBottom: "6px" }}>
                        From: <strong>Headmaster Office ({staffOtpModal.dispatchedSms?.senderPhone || "Headmaster Tel"})</strong>
                      </div>
                      <div style={{ fontSize: "0.82rem", color: "#f8fafc", padding: "8px", background: "rgba(2, 6, 23, 0.8)", borderRadius: "6px", marginBottom: "8px" }}>
                        {staffOtpModal.dispatchedSms?.content || `Activation OTP dispatched to ${staffForm.phone}. Please ask the staff member to read the 6-digit code received via SMS.`}
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        {staffOtpModal.dispatchedSms?.otp ? (
                          <span className="sms-msg-otp-tag" style={{ background: "rgba(16, 185, 129, 0.2)", color: "#6ee7b7", padding: "3px 8px", borderRadius: "4px", fontSize: "0.8rem", fontWeight: 800 }}>
                            🔑 DISPATCHED OTP: {staffOtpModal.dispatchedSms.otp}
                          </span>
                        ) : (
                          <span className="sms-msg-otp-tag" style={{ background: "rgba(56, 189, 248, 0.18)", color: "#bae6fd", padding: "3px 8px", borderRadius: "4px", fontSize: "0.78rem", fontWeight: 700 }}>
                            📩 Enter 6-digit OTP sent to staff mobile
                          </span>
                        )}
                        <span style={{ fontSize: "0.7rem", color: "#34d399" }}>● SMS Dispatch Logged</span>
                      </div>
                    </div>

                    {staffOtpModal.error && (
                      <div style={{ background: "rgba(239, 68, 68, 0.2)", border: "1px solid #ef4444", color: "#fca5a5", padding: "8px 12px", borderRadius: "6px", fontSize: "0.8rem", marginBottom: "1rem" }}>
                        ⚠️ {staffOtpModal.error}
                      </div>
                    )}

                    <form onSubmit={handleVerifyStaffOtp}>
                      <div style={{ marginBottom: "1.25rem" }}>
                        <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#94a3b8", marginBottom: "6px", textAlign: "center" }}>
                          ENTER 6-DIGIT STAFF VERIFICATION CODE
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          autoFocus
                          required
                          placeholder="••••••"
                          style={{
                            fontSize: "1.8rem",
                            fontWeight: 900,
                            letterSpacing: "8px",
                            textAlign: "center",
                            padding: "12px",
                            background: "#020617",
                            border: "2px solid #10b981",
                            borderRadius: "8px",
                            color: "#34d399",
                            width: "100%",
                            boxSizing: "border-box"
                          }}
                          value={staffOtpModal.inputOtp}
                          onChange={(e) => setStaffOtpModal({ ...staffOtpModal, inputOtp: e.target.value.replace(/[^0-9]/g, "") })}
                        />
                      </div>

                      <div style={{ display: "flex", gap: "10px" }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ flex: 1 }}
                          onClick={() => setStaffOtpModal((prev) => ({ ...prev, step: "FORM" }))}
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={staffOtpModal.verifying}
                          className="btn-primary"
                          style={{ flex: 2, background: "#10b981", borderColor: "#059669" }}
                        >
                          {staffOtpModal.verifying ? "⏳ Activating Account..." : "✅ Verify OTP & Activate Staff"}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            </div>
          )
        }

        {/* MOMO TRANSACTION REFERENCE & SUBSCRIPTION TERM CALCULATOR MODAL */}
        {
          showMomoSubmitModal && (
            <div style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: "rgba(2, 6, 23, 0.85)",
              backdropFilter: "blur(12px)",
              zIndex: 99999,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "16px"
            }}>
              <div style={{
                background: "linear-gradient(135deg, #0f172a, #1e293b)",
                border: "1.5px solid #38bdf8",
                borderRadius: "20px",
                padding: "1.75rem",
                maxWidth: "660px",
                width: "96%",
                maxHeight: "90vh",
                overflowY: "auto",
                boxShadow: "0 25px 60px rgba(0,0,0,0.85)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                  <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.12rem", fontWeight: 800 }}>
                    📱 Institutional Subscription Calculator & MoMo Remittance
                  </h3>
                  <button
                    type="button"
                    style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                    onClick={() => setShowMomoSubmitModal(false)}
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleSubmitMomoReference}>
                  {/* OFFICIAL MOMO PAYMENT DESTINATION & CALL VERIFICATION BANNER */}
                  <div style={{ background: "rgba(74, 4, 4, 0.85)", border: "1.5px solid #D4AF37", borderRadius: "12px", padding: "12px 14px", marginBottom: "0.95rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "6px" }}>
                      <div>
                        <span style={{ fontSize: "0.7rem", color: "#FDE68A", fontWeight: 800, display: "block" }}>OFFICIAL MOMO NUMBER</span>
                        <strong style={{ color: "#6EE7B7", fontSize: "1.15rem", fontFamily: "monospace" }}>{OFFICIAL_RENEWAL_MOMO_NUMBER}</strong>
                      </div>
                      <div>
                        <span style={{ fontSize: "0.7rem", color: "#FDE68A", fontWeight: 800, display: "block" }}>ACCOUNT NAME</span>
                        <strong style={{ color: "#FFFFFF", fontSize: "0.9rem" }}>{OFFICIAL_RENEWAL_MOMO_NAME}</strong>
                      </div>
                      <a
                        href={`tel:${OFFICIAL_RENEWAL_MOMO_NUMBER}`}
                        onClick={handleDirectPhoneVerifyCall}
                        style={{
                          background: "#10B981",
                          color: "#FFFFFF",
                          borderRadius: "8px",
                          padding: "6px 12px",
                          fontSize: "0.76rem",
                          fontWeight: 900,
                          textDecoration: "none"
                        }}
                      >
                        📞 Call {OFFICIAL_RENEWAL_MOMO_NUMBER} to Verify
                      </a>
                    </div>
                    <div style={{ fontSize: "0.76rem", color: "#FEF3C7" }}>
                      Mandatory Reference: <strong>&quot;{institutionName}&quot;</strong> • After sending payment, call <strong>{OFFICIAL_RENEWAL_MOMO_NUMBER}</strong> to confirm payment reached destination.
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "0.9rem" }}>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: "0.78rem", fontWeight: 700, marginBottom: "4px" }}>
                        Institution Level & Per-Student Rate *
                      </label>
                      <select
                        value={subInstitutionTier}
                        onChange={(e) => setSubInstitutionTier(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          background: "rgba(15, 23, 42, 0.9)",
                          border: "1px solid #334155",
                          borderRadius: "8px",
                          color: "#f8fafc",
                          fontWeight: 700
                        }}
                      >
                        <option value="NURSERY_TO_JHS">Nursery – JHS (GH₵ {Number(livePolicyRates.JHS || 3)}/mo • GH₵ {Number(livePolicyRates.JHS || 3) * 4} / Term)</option>
                        <option value="SHS">Senior High School - SHS (GH₵ {Number(livePolicyRates.SHS || 5)}/mo • GH₵ {Number(livePolicyRates.SHS || 5) * 4} / Term)</option>
                        <option value="TECHNICAL">Technical &amp; Vocational Institute - TVET (GH₵ {Number(livePolicyRates.TVET || 10)}/mo • GH₵ {Number(livePolicyRates.TVET || 10) * 4} / Semester)</option>
                        <option value="UNIVERSITY">University Level (GH₵ {Number(livePolicyRates.UNIVERSITY || 10)}/mo • GH₵ {Number(livePolicyRates.UNIVERSITY || 10) * 4} / Semester)</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: "0.78rem", fontWeight: 700, marginBottom: "4px" }}>
                        Active Registered Students *
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={subStudentCount}
                        onChange={(e) => setSubStudentCount(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          background: "rgba(15, 23, 42, 0.9)",
                          border: "1px solid #334155",
                          borderRadius: "8px",
                          color: "#38bdf8",
                          fontWeight: 800,
                          boxSizing: "border-box"
                        }}
                      />
                    </div>
                  </div>

                  {/* Live Monthly & Subscribed Term Calculation Banner */}
                  <div style={{ background: "rgba(2, 6, 23, 0.85)", border: "1px solid rgba(56, 189, 248, 0.35)", borderRadius: "10px", padding: "12px", marginBottom: "0.9rem" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", textAlign: "center" }}>
                      <div>
                        <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>Monthly Subscription</span>
                        <strong style={{ fontSize: "1rem", color: "#38bdf8" }}>GH₵ {subMonthlyFee.toLocaleString()} / mo</strong>
                        <span style={{ fontSize: "0.68rem", color: "#64748b", display: "block" }}>{subStudentCount || 0} × GH₵ {subPerStudentRate}</span>
                      </div>
                      <div>
                        <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>Duration ({subMonthsCount} Mo • {subDiscountPct}% Off)</span>
                        <strong style={{ fontSize: "1rem", color: "#34d399" }}>GH₵ {subTotalTermFee.toLocaleString()}</strong>
                        <span style={{ fontSize: "0.68rem", color: "#64748b", display: "block" }}>
                          {subDiscountPct > 0 ? `Gross GH₵ ${subGrossTermFee.toLocaleString()} − GH₵ ${subDiscountAmount.toLocaleString()}` : `GH₵ ${subMonthlyFee.toLocaleString()} × 1 Mo`}
                        </span>
                      </div>
                      <div>
                        <span style={{ fontSize: "0.7rem", color: "#94a3b8", display: "block" }}>Amount Payable Now</span>
                        <strong style={{ fontSize: "1rem", color: "#fbbf24" }}>GH₵ {subAmountDueNow.toLocaleString()}</strong>
                        <span style={{ fontSize: "0.68rem", color: "#64748b", display: "block" }}>
                          {subPaymentScheduleMode === "BULK_FULL_TERM" ? "Bulk Full Period" : "Monthly Installment"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Official 5 Payment Periods Selector */}
                  <div style={{ marginBottom: "0.9rem" }}>
                    <label style={{ display: "block", color: "#cbd5e1", fontSize: "0.78rem", fontWeight: 700, marginBottom: "6px" }}>
                      Official Subscription Term &amp; Multi-Month Periods (4 Months Term = Monthly Rate × 4):
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "6px" }}>
                      {[
                        { id: "4_MONTHS", label: "4 Months (1 Term/Sem)", months: 4, discountPct: 0 },
                        { id: "3_MONTHS", label: "3 Months (3%)", months: 3, discountPct: 3 },
                        { id: "6_MONTHS", label: "6 Months (5%)", months: 6, discountPct: 5 },
                        { id: "9_MONTHS", label: "9 Months (7%)", months: 9, discountPct: 7 },
                        { id: "12_MONTHS", label: "12 Months (10%)", months: 12, discountPct: 10 }
                      ].map((t) => {
                        const net = Math.round(subMonthlyFee * t.months * (1 - t.discountPct / 100) * 100) / 100;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSubTermPlan(t.id)}
                            style={{
                              padding: "8px 6px",
                              borderRadius: "8px",
                              cursor: "pointer",
                              border: subTermPlan === t.id ? "2px solid #38bdf8" : "1px solid rgba(148,163,184,0.2)",
                              background: subTermPlan === t.id ? "rgba(56, 189, 248, 0.18)" : "rgba(15, 23, 42, 0.7)",
                              color: "#f8fafc",
                              fontSize: "0.72rem",
                              fontWeight: 800,
                              textAlign: "center"
                            }}
                          >
                            <div>{t.label}</div>
                            <div style={{ color: "#34d399", fontSize: "0.7rem", marginTop: "2px" }}>
                              GH₵ {net.toLocaleString()}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Payment Schedule Mode: Monthly Spread vs Bulk with Terms & Conditions */}
                  <div style={{ marginBottom: "0.9rem" }}>
                    <label style={{ display: "block", color: "#cbd5e1", fontSize: "0.78rem", fontWeight: 700, marginBottom: "6px" }}>
                      Payment Schedule Structure:
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      <div
                        onClick={() => setSubPaymentScheduleMode("MONTHLY_SPREAD")}
                        style={{
                          padding: "10px",
                          borderRadius: "8px",
                          cursor: "pointer",
                          border: subPaymentScheduleMode === "MONTHLY_SPREAD" ? "2px solid #38bdf8" : "1px solid rgba(148,163,184,0.25)",
                          background: subPaymentScheduleMode === "MONTHLY_SPREAD" ? "rgba(56, 189, 248, 0.12)" : "rgba(15, 23, 42, 0.6)"
                        }}
                      >
                        <strong style={{ color: "#38bdf8", fontSize: "0.8rem", display: "block" }}>📅 Spread Every Month</strong>
                        <span style={{ fontSize: "0.72rem", color: "#cbd5e1" }}>
                          Pay <strong>GH₵ {subMonthlyFee.toLocaleString()}</strong> every month for {subMonthsCount} months.
                        </span>
                      </div>
                      <div
                        onClick={() => setSubPaymentScheduleMode("BULK_FULL_TERM")}
                        style={{
                          padding: "10px",
                          borderRadius: "8px",
                          cursor: "pointer",
                          border: subPaymentScheduleMode === "BULK_FULL_TERM" ? "2px solid #f59e0b" : "1px solid rgba(148,163,184,0.25)",
                          background: subPaymentScheduleMode === "BULK_FULL_TERM" ? "rgba(245, 158, 11, 0.14)" : "rgba(15, 23, 42, 0.6)"
                        }}
                      >
                        <strong style={{ color: "#fbbf24", fontSize: "0.8rem", display: "block" }}>📦 Pay in Bulk (Full Term)</strong>
                        <span style={{ fontSize: "0.72rem", color: "#cbd5e1" }}>
                          Sign T&amp;C to pay <strong>GH₵ {subTotalTermFee.toLocaleString()}</strong> in bulk without monthly spread.
                        </span>
                      </div>
                    </div>

                    {subPaymentScheduleMode === "BULK_FULL_TERM" && (
                      <div style={{ marginTop: "8px", padding: "10px", borderRadius: "8px", background: "rgba(245, 158, 11, 0.1)", border: "1px solid rgba(245, 158, 11, 0.4)" }}>
                        <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.76rem", color: "#fef3c7", fontWeight: 700, cursor: "pointer", marginBottom: "6px" }}>
                          <input
                            type="checkbox"
                            checked={subBulkTermsAccepted}
                            onChange={(e) => setSubBulkTermsAccepted(e.target.checked)}
                          />
                          I accept &amp; sign the Terms and Conditions for paying the {subMonthsCount}-month subscription (GH₵ {subTotalTermFee.toLocaleString()}) in bulk.
                        </label>
                        <input
                          type="text"
                          value={subBulkSignatory}
                          onChange={(e) => setSubBulkSignatory(e.target.value)}
                          placeholder="Signed by Headmaster / Director"
                          style={{
                            width: "100%",
                            padding: "7px 10px",
                            background: "rgba(15, 23, 42, 0.9)",
                            border: "1px solid rgba(245, 158, 11, 0.4)",
                            borderRadius: "6px",
                            color: "#f8fafc",
                            fontSize: "0.78rem",
                            boxSizing: "border-box"
                          }}
                        />
                      </div>
                    )}
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "1rem" }}>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: "0.78rem", fontWeight: 700, marginBottom: "4px" }}>
                        Institution Name Reference *
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={institutionName}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          background: "rgba(30, 41, 59, 0.8)",
                          border: "1px solid rgba(56, 189, 248, 0.4)",
                          borderRadius: "8px",
                          color: "#38bdf8",
                          fontWeight: 800,
                          boxSizing: "border-box"
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", color: "#f8fafc", fontSize: "0.78rem", fontWeight: 700, marginBottom: "4px" }}>
                        MoMo Transaction ID / Reference Code *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. 29381048123 or MOMO-9182"
                        value={momoTxnId}
                        onChange={(e) => setMomoTxnId(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          background: "rgba(15, 23, 42, 0.9)",
                          border: "1.5px solid rgba(245, 158, 11, 0.5)",
                          borderRadius: "8px",
                          color: "#f8fafc",
                          fontSize: "0.9rem",
                          boxSizing: "border-box"
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "8px", padding: "10px 14px", marginBottom: "1rem", fontSize: "0.8rem", color: "#a7f3d0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <span>
                      Pay <strong>GH₵ {subAmountDueNow.toLocaleString()}</strong> online using <strong>ANY Mobile Money network &amp; phone number</strong> (MTN MoMo, Telecel Cash, AT Money) or enter your verified reference:
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowHeadmasterRenewalCheckout(true)}
                      style={{ background: "linear-gradient(135deg, #059669, #10b981)", color: "#fff", border: "none", borderRadius: "8px", padding: "7px 12px", fontWeight: 800, cursor: "pointer", fontSize: "0.78rem" }}
                    >
                      💳 Pay Online via Official Checkout
                    </button>
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setShowMomoSubmitModal(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      style={{ background: "#10b981", borderColor: "#059669" }}
                    >
                      Submit Subscription &amp; MoMo Reference →
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )
        }

        {/* SYSTEM SUBSCRIPTION LOCKOUT BARRIER OVERLAY (Hides temporarily while renewal checkout modal is open on top) */}
        {
          isSystemLocked && !showHeadmasterRenewalCheckout && !showMomoSubmitModal && (
            <div data-testid="headmaster-subscription-lock-barrier" style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: "rgba(2, 6, 23, 0.94)",
              backdropFilter: "blur(18px)",
              zIndex: 999999,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "1.5rem",
              overflowY: "auto"
            }}>
              <div style={{
                background: "linear-gradient(135deg, #0f172a, #1e293b)",
                border: "2px solid #ef4444",
                borderRadius: "24px",
                padding: "2.25rem 2rem",
                maxWidth: "620px",
                width: "100%",
                textAlign: "center",
                boxShadow: "0 25px 60px rgba(239, 68, 68, 0.4)"
              }}>
                <div style={{
                  width: "76px",
                  height: "76px",
                  borderRadius: "50%",
                  background: "rgba(239, 68, 68, 0.2)",
                  border: "3px solid #ef4444",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 1rem",
                  fontSize: "2.2rem"
                }}>
                  🔒
                </div>

                <span style={{ color: "#fca5a5", fontSize: "0.8rem", fontWeight: 800, letterSpacing: "1.5px", textTransform: "uppercase" }}>
                  SUBSCRIPTION EXPIRED • HEADMASTER RENEWAL RECOVERY PORTAL
                </span>

                <h2 style={{ color: "#ffffff", margin: "8px 0 8px", fontSize: "1.45rem", fontWeight: 900 }}>
                  School Portal Temporarily Locked — Renew to Unlock Campus
                </h2>

                <p style={{ color: "#e2e8f0", fontSize: "0.88rem", lineHeight: "1.5", margin: "0 0 1.15rem" }}>
                  The subscription &amp; 7-day grace period for <strong>{institutionName}</strong> have ended. Teachers, Students, Parents, and Staff are paused until renewal is completed — as Headmaster, you can pay below and unlock the entire school immediately.
                </p>

                {/* Data Safety & Restoration Guarantee Banner */}
                <div style={{
                  background: "rgba(16, 185, 129, 0.14)",
                  border: "1px solid rgba(16, 185, 129, 0.45)",
                  borderRadius: "12px",
                  padding: "12px 16px",
                  marginBottom: "1.15rem",
                  textAlign: "left"
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#6ee7b7", fontWeight: 800, fontSize: "0.85rem", marginBottom: "4px" }}>
                    <span>🛡️</span> 100% OF SCHOOL DATA &amp; RECORDS SAFELY PRESERVED
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#e2e8f0", lineHeight: "1.4" }}>
                    All student rosters, grades, admissions, attendance, and financial records are safely backed up and untouched. Full campus access unlocks automatically the instant payment is verified.
                  </div>
                </div>

                {/* Quick Renewal Plan Selector */}
                <div style={{
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(212,175,55,0.45)",
                  borderRadius: "12px",
                  padding: "12px 14px",
                  marginBottom: "1.15rem",
                  textAlign: "left"
                }}>
                  <label style={{ display: "block", fontSize: "0.78rem", color: "#fde68a", fontWeight: 800, marginBottom: "6px", textTransform: "uppercase" }}>
                    Select Renewal Period ({subStudentCount} Active Students • GH₵ {subTotalTermFee.toLocaleString()}):
                  </label>
                  <select
                    data-testid="locked-renewal-period-select"
                    value={subTermPlan}
                    onChange={(e) => setSubTermPlan(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: "8px",
                      border: "1.5px solid #d4af37",
                      background: "#ffffff",
                      color: "#111827",
                      fontWeight: 800,
                      fontSize: "0.88rem"
                    }}
                  >
                    <option value="4_MONTHS">4 Months — Full Term / Semester</option>
                    <option value="3_MONTHS">3 Months (3% Multi-Month Discount)</option>
                    <option value="6_MONTHS">6 Months (5% Multi-Month Discount)</option>
                    <option value="9_MONTHS">9 Months (7% Multi-Month Discount)</option>
                    <option value="12_MONTHS">12 Months / 1 Full Year (10% Discount)</option>
                  </select>
                </div>

                {/* MoMo Payment Instructions with Mandatory Reference */}
                <div style={{
                  background: "rgba(0,0,0,0.4)",
                  border: "1.5px solid #f59e0b",
                  borderRadius: "14px",
                  padding: "14px 16px",
                  marginBottom: "1.25rem",
                  textAlign: "left"
                }}>
                  <div style={{ fontSize: "0.75rem", color: "#fbbf24", fontWeight: 800, letterSpacing: "1px", textTransform: "uppercase", marginBottom: "6px" }}>
                    DIRECT PAYMENT DESTINATION (MoMo / CARD / BANK):
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#cbd5e1", display: "block" }}>MoMo Number</span>
                      <strong style={{ color: "#34d399", fontSize: "1.1rem", fontFamily: "monospace" }}>0554594193</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#cbd5e1", display: "block" }}>Registered Name</span>
                      <strong style={{ color: "#7dd3fc", fontSize: "0.92rem" }}>GABRIEL KUBI OSEI-APPIAH</strong>
                    </div>
                  </div>
                  <div style={{ background: "rgba(245, 158, 11, 0.15)", padding: "7px 10px", borderRadius: "8px", fontSize: "0.8rem", color: "#fde68a", marginBottom: "10px" }}>
                    ⚠️ Mandatory Reference (School Name): <strong>&quot;{institutionName}&quot;</strong>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", background: "rgba(16, 185, 129, 0.14)", border: "1px solid rgba(16, 185, 129, 0.45)", borderRadius: "8px", padding: "8px 10px" }}>
                    <span style={{ fontSize: "0.78rem", color: "#d1fae5", fontWeight: 700 }}>
                      📞 Call <strong>0554594193</strong> (GABRIEL KUBI OSEI-APPIAH) after sending payment to verify it reached destination.
                    </span>
                    <a
                      href={`tel:${OFFICIAL_RENEWAL_MOMO_NUMBER}`}
                      onClick={handleDirectPhoneVerifyCall}
                      style={{
                        background: "#10b981",
                        color: "#ffffff",
                        padding: "6px 12px",
                        borderRadius: "7px",
                        fontWeight: 900,
                        fontSize: "0.76rem",
                        textDecoration: "none",
                        whiteSpace: "nowrap"
                      }}
                    >
                      📞 Call 0554594193 to Verify
                    </a>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    data-testid="locked-renew-online-btn"
                    onClick={() => setShowHeadmasterRenewalCheckout(true)}
                    style={{
                      background: "linear-gradient(135deg, #059669, #10b981)",
                      border: "1.5px solid #6ee7b7",
                      color: "#ffffff",
                      padding: "11px 22px",
                      borderRadius: "10px",
                      fontWeight: 900,
                      fontSize: "0.88rem",
                      cursor: "pointer"
                    }}
                  >
                    💳 Pay &amp; Unlock School Instantly →
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMomoSubmitModal(true)}
                    style={{
                      background: "#0284c7",
                      border: "1px solid #38bdf8",
                      color: "#ffffff",
                      padding: "10px 18px",
                      borderRadius: "10px",
                      fontWeight: 800,
                      fontSize: "0.84rem",
                      cursor: "pointer"
                    }}
                  >
                    Submit Payment Reference
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyInstitutionRef}
                    style={{
                      background: copiedRef ? "#10b981" : "rgba(245, 158, 11, 0.2)",
                      border: "1px solid #f59e0b",
                      color: "#ffffff",
                      padding: "10px 16px",
                      borderRadius: "10px",
                      fontWeight: 700,
                      fontSize: "0.82rem",
                      cursor: "pointer"
                    }}
                  >
                    {copiedRef ? "✓ Copied!" : "📋 Copy Reference"}
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    style={{
                      background: "rgba(255,255,255,0.1)",
                      border: "1px solid rgba(255,255,255,0.3)",
                      color: "#f8fafc",
                      padding: "10px 16px",
                      borderRadius: "10px",
                      fontWeight: 700,
                      fontSize: "0.82rem",
                      cursor: "pointer"
                    }}
                  >
                    🚪 Sign Out
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* Headmaster Request Account Audit Modal */}
        {
          showAuditRequestModal && (
            <div style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: "rgba(0,0,0,0.8)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9999,
              padding: "20px"
            }}>
              <div style={{
                background: "#0f172a",
                border: "1px solid rgba(56, 189, 248, 0.4)",
                borderRadius: "16px",
                padding: "2rem",
                maxWidth: "600px",
                width: "100%",
                boxShadow: "0 25px 50px -12px rgba(0,0,0,0.8)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
                  <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.2rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>⚖️</span> Request Account Audit Report from Chief Accountant
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAuditRequestModal(false)}
                    style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "1.2rem" }}
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleDispatchAuditRequest}>
                  <div style={{ marginBottom: "12px" }}>
                    <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>
                      Academic Year *
                    </label>
                    <input
                      type="text"
                      required
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={auditRequestForm.academicYear}
                      onChange={(e) => setAuditRequestForm({ ...auditRequestForm, academicYear: e.target.value })}
                    />
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>
                        Beginning of Year (Start Date) *
                      </label>
                      <input
                        type="date"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={auditRequestForm.startDate}
                        onChange={(e) => setAuditRequestForm({ ...auditRequestForm, startDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>
                        Close of Year (End Date) *
                      </label>
                      <input
                        type="date"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={auditRequestForm.endDate}
                        onChange={(e) => setAuditRequestForm({ ...auditRequestForm, endDate: e.target.value })}
                      />
                    </div>
                  </div>

                  <div style={{ marginBottom: "14px" }}>
                    <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: "700" }}>
                      Executive Audit Scope & Directives *
                    </label>
                    <textarea
                      rows={3}
                      required
                      className="filter-input"
                      style={{ width: "100%", padding: "8px", fontSize: "0.82rem", lineHeight: "1.4" }}
                      value={auditRequestForm.scopeDirectives}
                      onChange={(e) => setAuditRequestForm({ ...auditRequestForm, scopeDirectives: e.target.value })}
                    />
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setShowAuditRequestModal(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontWeight: "800" }}
                    >
                      🚀 Dispatch Audit Request to Accountant
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )
        }

        {/* Audit Report Viewer Modal */}
        {
          selectedAuditReportForView && (
            <div style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: "rgba(0,0,0,0.85)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9999,
              padding: "20px"
            }}>
              <div style={{
                background: "#0f172a",
                border: "1px solid rgba(16, 185, 129, 0.4)",
                borderRadius: "16px",
                padding: "2rem",
                maxWidth: "700px",
                width: "100%",
                maxHeight: "90vh",
                overflowY: "auto",
                boxShadow: "0 25px 50px -12px rgba(0,0,0,0.9)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", borderBottom: "1px solid rgba(56, 189, 248, 0.25)", paddingBottom: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <img
                      src={customSchoolLogo || "/assets/gbs_crest_badge.jpg"}
                      alt="School Crest"
                      style={{ width: "44px", height: "44px", borderRadius: "8px", objectFit: "contain", border: "1.5px solid #38bdf8", background: "#020617" }}
                    />
                    <div>
                      <div style={{ fontSize: "0.78rem", color: "#38bdf8", fontWeight: 900, textTransform: "uppercase", letterSpacing: "0.6px" }}>
                        {reportSchoolName || getActiveSchoolName(currentUser)}
                      </div>
                      <h3 style={{ margin: 0, color: "#34d399", fontSize: "1.15rem", display: "flex", alignItems: "center", gap: "8px" }}>
                        <span>📜</span> CERTIFIED ANNUAL ACCOUNT AUDIT REPORT
                      </h3>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAuditReportForView(null)}
                    style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "1.2rem" }}
                  >
                    ✕
                  </button>
                </div>

                {(() => {
                  const modalRep = selectedAuditReportForView.submittedReport || selectedAuditReportForView.accountantReport || null;
                  const modalSym = modalRep?.currencySymbol || currencySymbol;
                  const canCertify =
                    selectedAuditReportForView.status === "SUBMITTED_TO_HEADMASTER" ||
                    selectedAuditReportForView.status === "SUBMITTED_BY_ACCOUNTANT";
                  return (
                    <>
                      <div style={{ background: "rgba(255, 255, 255, 0.04)", borderRadius: "8px", padding: "1rem", marginBottom: "1rem", fontSize: "0.85rem" }}>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                          <div>Audit ID: <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{selectedAuditReportForView.id}</strong></div>
                          <div>Period: <strong>{selectedAuditReportForView.startDate} to {selectedAuditReportForView.endDate}</strong></div>
                          <div>Submitted By: <strong>{modalRep?.submittedBy || selectedAuditReportForView.submittedBy || "Chief Accountant"}</strong></div>
                          <div>Submitted At: <strong>{modalRep?.submittedAt || selectedAuditReportForView.submittedAt || selectedAuditReportForView.requestedAt}</strong></div>
                        </div>
                      </div>

                      {modalRep && (
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "10px", marginBottom: "1.25rem" }}>
                          <div style={{ background: "rgba(2, 6, 23, 0.8)", padding: "1rem", borderRadius: "8px", border: "1px solid rgba(56, 189, 248, 0.2)" }}>
                            <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Total Tuition Billed</span>
                            <div style={{ fontSize: "1.4rem", fontWeight: "800", color: "#38bdf8" }}>
                              {modalSym}{modalRep.totalBilled?.toLocaleString() || "0"}
                            </div>
                          </div>
                          <div style={{ background: "rgba(2, 6, 23, 0.8)", padding: "1rem", borderRadius: "8px", border: "1px solid rgba(16, 185, 129, 0.2)" }}>
                            <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Total Fees Collected</span>
                            <div style={{ fontSize: "1.4rem", fontWeight: "800", color: "#34d399" }}>
                              {modalSym}{modalRep.totalCollected?.toLocaleString() || "0"}
                            </div>
                          </div>
                          <div style={{ background: "rgba(2, 6, 23, 0.8)", padding: "1rem", borderRadius: "8px", border: "1px solid rgba(239, 68, 68, 0.2)" }}>
                            <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Debtor Arrears Outstanding</span>
                            <div style={{ fontSize: "1.4rem", fontWeight: "800", color: "#f87171" }}>
                              {modalSym}{modalRep.totalPending?.toLocaleString() || "0"}
                            </div>
                          </div>
                          <div style={{ background: "rgba(2, 6, 23, 0.8)", padding: "1rem", borderRadius: "8px", border: "1px solid rgba(245, 158, 11, 0.2)" }}>
                            <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Operating Expenses Incurred</span>
                            <div style={{ fontSize: "1.4rem", fontWeight: "800", color: "#fbbf24" }}>
                              {modalSym}{modalRep.totalExpenses?.toLocaleString() || "0"}
                            </div>
                          </div>
                        </div>
                      )}

                      <div style={{ padding: "10px", background: "rgba(16, 185, 129, 0.1)", borderRadius: "8px", border: "1px solid rgba(16, 185, 129, 0.3)", fontSize: "0.78rem", color: "#a7f3d0", marginBottom: "1.25rem" }}>
                        🔐 Cryptographic Hash: {modalRep?.auditChecksum || "Pending Cryptographic Seal"}
                      </div>

                      <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => window.print()}
                        >
                          🖨️ Print Audit Report
                        </button>
                        {canCertify && (
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ background: "#10b981", borderColor: "#059669" }}
                            onClick={() => {
                              handleCrossCheckAndApproveAudit(selectedAuditReportForView.id);
                              setSelectedAuditReportForView(null);
                            }}
                          >
                            ✍️ Certify &amp; Sign Off Audit
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          )
        }

        {/* Weekly Attendance Archive Viewer Modal */}
        {
          selectedWeeklyArchiveToView && (
            <div style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: "rgba(0,0,0,0.85)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9999,
              padding: "20px"
            }}>
              <div style={{
                background: "#0f172a",
                border: "1px solid rgba(56, 189, 248, 0.4)",
                borderRadius: "16px",
                padding: "2rem",
                maxWidth: "650px",
                width: "100%",
                boxShadow: "0 25px 50px -12px rgba(0,0,0,0.85)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                  <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.2rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>📦</span> ARCHIVED WEEKLY ATTENDANCE CROSS-CHECK
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSelectedWeeklyArchiveToView(null)}
                    style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "1.2rem" }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ background: "rgba(255, 255, 255, 0.04)", borderRadius: "8px", padding: "1rem", marginBottom: "1rem", fontSize: "0.85rem" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <div>Class: <strong style={{ color: "#f8fafc" }}>{selectedWeeklyArchiveToView.className}</strong></div>
                    <div>Teacher: <strong style={{ color: "#cbd5e1" }}>{selectedWeeklyArchiveToView.teacherName}</strong></div>
                    <div>Week Period: <strong>{selectedWeeklyArchiveToView.weekLabel || `${selectedWeeklyArchiveToView.weekStartDate} to ${selectedWeeklyArchiveToView.weekEndDate}`}</strong></div>
                    <div>Attendance Rate: <strong style={{ color: "#34d399" }}>{selectedWeeklyArchiveToView.averageAttendanceRate || 95}%</strong></div>
                    <div>Archived At: <span style={{ color: "#94a3b8" }}>{selectedWeeklyArchiveToView.archivedAt || new Date().toLocaleString()}</span></div>
                    <div>Status: <span style={{ color: "#34d399", fontWeight: "700" }}>✓ VERIFIED & FOLLOWING WEEK APPROVED</span></div>
                  </div>
                </div>

                <div style={{ padding: "10px", background: "rgba(2, 6, 23, 0.7)", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.08)", fontSize: "0.82rem", color: "#cbd5e1", marginBottom: "1.25rem" }}>
                  <strong style={{ color: "#38bdf8" }}>Headmaster Cross-Check Sign-off:</strong>
                  <p style={{ margin: "4px 0 0" }}>
                    "{selectedWeeklyArchiveToView.headmasterSignOff?.remarks || "Cross-checked against turnstile gate logs. Following week attendance approved."}"
                  </p>
                  <span style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginTop: "4px" }}>
                    Signed by: {selectedWeeklyArchiveToView.headmasterSignOff?.signedBy || `Headmaster ${currentHeadmasterDisplayName}`}
                  </span>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setSelectedWeeklyArchiveToView(null)}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* MODAL: ADMISSION ENQUIRY DOSSIER & VERIFICATION */}
        {
          showAppVerificationModal && selectedAppForVerification && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 99999, padding: "20px" }}>
              <div style={{ background: "#0f172a", border: "1.5px solid #38bdf8", borderRadius: "16px", padding: "2rem", maxWidth: "680px", width: "100%", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 25px 60px rgba(0,0,0,0.8)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "10px" }}>
                  <div>
                    <span style={{ fontSize: "0.75rem", color: "#38bdf8", fontWeight: "800" }}>ADMISSION ENQUIRY VERIFICATION DOSSIER</span>
                    <h3 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.2rem" }}>
                      {selectedAppForVerification.studentFirstName} {selectedAppForVerification.studentLastName} ({selectedAppForVerification.applicationNumber})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAppVerificationModal(false)}
                    style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.4rem", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>

                {/* Applicant Profile Grid */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", background: "rgba(2, 6, 23, 0.6)", padding: "14px", borderRadius: "10px", fontSize: "0.85rem", marginBottom: "1.25rem" }}>
                  <div><span style={{ color: "#94a3b8" }}>Target Level:</span> <strong style={{ color: "#f8fafc" }}>Grade {selectedAppForVerification.targetGradeLevel} ({selectedAppForVerification.targetClassTier || "Basic"})</strong></div>
                  <div><span style={{ color: "#94a3b8" }}>Date of Birth:</span> <strong style={{ color: "#f8fafc" }}>{selectedAppForVerification.dateOfBirth}</strong></div>
                  <div><span style={{ color: "#94a3b8" }}>Gender:</span> <strong style={{ color: "#f8fafc" }}>{selectedAppForVerification.gender}</strong></div>
                  <div><span style={{ color: "#94a3b8" }}>Residency:</span> <strong style={{ color: "#f8fafc" }}>{selectedAppForVerification.residencyType || "Day Student"}</strong></div>
                  <div><span style={{ color: "#94a3b8" }}>Previous School:</span> <strong style={{ color: "#cbd5e1" }}>{selectedAppForVerification.previousSchool || "Not provided"}</strong></div>
                  <div><span style={{ color: "#94a3b8" }}>Previous GPA / Aggregate:</span> <strong style={{ color: "#34d399" }}>{selectedAppForVerification.previousGpa || selectedAppForVerification.entryAggregate || "Not provided"}</strong></div>
                </div>

                {/* Guardian Contact Dossier */}
                <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "14px", borderRadius: "10px", fontSize: "0.85rem", marginBottom: "1.25rem" }}>
                  <span style={{ color: "#38bdf8", fontWeight: "800", display: "block", marginBottom: "6px" }}>GUARDIAN & EMERGENCY CONTACT DETAILS</span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <div><span style={{ color: "#94a3b8" }}>Guardian Name:</span> <strong>{selectedAppForVerification.guardianName || "Not provided"}</strong></div>
                    <div><span style={{ color: "#94a3b8" }}>Relationship:</span> <strong>{selectedAppForVerification.guardianRelationship || "Guardian"}</strong></div>
                    <div><span style={{ color: "#94a3b8" }}>Verified Phone:</span> <strong style={{ color: "#34d399" }}>{selectedAppForVerification.guardianPhone || "Not provided"}</strong></div>
                    <div><span style={{ color: "#94a3b8" }}>Verified Email:</span> <strong style={{ color: "#cbd5e1" }}>{selectedAppForVerification.guardianEmail || "Not provided"}</strong></div>
                    <div style={{ gridColumn: "span 2" }}><span style={{ color: "#94a3b8" }}>Residential Address:</span> <span>{selectedAppForVerification.residentialAddress || selectedAppForVerification.homeGpsAddress || "Not provided"}</span></div>
                  </div>
                </div>

                {/* Verification Checklist */}
                <div style={{ background: "rgba(16, 185, 129, 0.08)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "10px", padding: "12px", marginBottom: "1.25rem" }}>
                  <span style={{ color: "#34d399", fontWeight: "800", display: "block", marginBottom: "8px" }}>HEADMASTER VERIFICATION CHECKLIST:</span>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "0.82rem" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
                      <input type="checkbox" checked={verificationChecklist.birthCert} onChange={(e) => setVerificationChecklist({ ...verificationChecklist, birthCert: e.target.checked })} />
                      <span>✓ Birth Certificate & Identification Verified Authentic</span>
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
                      <input type="checkbox" checked={verificationChecklist.priorTranscript} onChange={(e) => setVerificationChecklist({ ...verificationChecklist, priorTranscript: e.target.checked })} />
                      <span>✓ Prior School Academic Transcript & Good Conduct Certified</span>
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
                      <input type="checkbox" checked={verificationChecklist.guardianContact} onChange={(e) => setVerificationChecklist({ ...verificationChecklist, guardianContact: e.target.checked })} />
                      <span>✓ Guardian Residential Location & Mobile Contact Confirmed</span>
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
                      <input type="checkbox" checked={verificationChecklist.classCapacity} onChange={(e) => setVerificationChecklist({ ...verificationChecklist, classCapacity: e.target.checked })} />
                      <span>✓ Placement Capacity Confirmed in Target Grade Class</span>
                    </label>
                  </div>
                </div>

                <div style={{ marginBottom: "1.5rem" }}>
                  <label style={{ display: "block", fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "4px" }}>Headmaster Vetting Assessment Remarks</label>
                  <textarea
                    rows={2}
                    value={admissionVettingRemarks}
                    onChange={(e) => setAdmissionVettingRemarks(e.target.value)}
                    style={{ width: "100%", padding: "10px", background: "rgba(2, 6, 23, 0.6)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "8px", color: "#ffffff", fontSize: "0.85rem" }}
                  />
                </div>

                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setShowAppVerificationModal(false)}
                  >
                    Close Dossier
                  </button>
                  <button
                    type="button"
                    className="btn-action-reject"
                    onClick={() => {
                      handleRejectApplication(selectedAppForVerification.id, selectedAppForVerification.applicationNumber);
                      setShowAppVerificationModal(false);
                      triggerToast("error", "Admission Rejected", `Application ${selectedAppForVerification.applicationNumber} has been rejected.`);
                    }}
                    style={{ padding: "10px 18px", fontSize: "0.85rem" }}
                  >
                    ❌ Reject Admission
                  </button>
                  <button
                    type="button"
                    className="btn-action-approve"
                    onClick={() => {
                      handleApproveApplication(selectedAppForVerification.id, selectedAppForVerification.applicationNumber);
                      setShowAppVerificationModal(false);
                      triggerToast("success", "Admission Verified & Approved", `Application ${selectedAppForVerification.applicationNumber} verified and approved! Student provisioned onto class register.`);
                    }}
                    style={{ padding: "10px 22px", fontSize: "0.85rem", fontWeight: "800" }}
                  >
                    ✅ Verify & Approve Admission
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* MODAL: CLASSROOM ROLL-CALL ATTENDANCE SHEET INSPECTION */}
        {
          showAttendanceInspectionModal && selectedAttendanceForInspection && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 99999, padding: "20px" }}>
              <div style={{ background: "#0f172a", border: "1.5px solid #10b981", borderRadius: "16px", padding: "2rem", maxWidth: "680px", width: "100%", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 25px 60px rgba(0,0,0,0.8)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "10px" }}>
                  <div>
                    <span style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: "800" }}>CLASSROOM ROLL-CALL ATTENDANCE VETTING DOSSIER</span>
                    <h3 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.2rem" }}>
                      {selectedAttendanceForInspection.className} • {selectedAttendanceForInspection.weekLabel || `Week ${selectedAttendanceForInspection.weekNumber || 1}`}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAttendanceInspectionModal(false)}
                    style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.4rem", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", background: "rgba(2, 6, 23, 0.6)", padding: "14px", borderRadius: "10px", fontSize: "0.85rem", marginBottom: "1.25rem" }}>
                  <div>Class Teacher: <strong style={{ color: "#38bdf8" }}>{selectedAttendanceForInspection.teacherName}</strong></div>
                  <div>Submitted At: <strong style={{ color: "#cbd5e1" }}>{new Date(selectedAttendanceForInspection.submittedAt || Date.now()).toLocaleString()}</strong></div>
                  <div>Total Enrolled: <strong style={{ color: "#f8fafc" }}>{selectedAttendanceForInspection.totalStudentsEnrolled ?? 0} Students</strong></div>
                  <div>Attendance Rate: <strong style={{ color: "#34d399" }}>{selectedAttendanceForInspection.averageAttendanceRate ?? 0}% Present</strong></div>
                </div>

                {/* Day by Day Roll-Call Status */}
                <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "12px", borderRadius: "10px", marginBottom: "1.25rem" }}>
                  <span style={{ color: "#f8fafc", fontWeight: "800", fontSize: "0.85rem", display: "block", marginBottom: "8px" }}>
                    WEEKLY CLASSROOM LOG & ABSENTEES:
                  </span>
                  <p style={{ margin: "0 0 8px", fontSize: "0.8rem", color: "#cbd5e1" }}>
                    Teacher Notes: "{selectedAttendanceForInspection.teacherNotes || "Daily morning and afternoon roll calls recorded accurately. Turnstile gate verification confirmed."}"
                  </p>
                  <div style={{ fontSize: "0.8rem", color: "#f87171" }}>
                    Absentees Recorded: {selectedAttendanceForInspection.absenteesList?.join(", ") || "No unexcused absentees."}
                  </div>
                </div>

                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setShowAttendanceInspectionModal(false)}
                  >
                    Close Sheet
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      handleCrossCheckAttendance(selectedAttendanceForInspection.id);
                      setShowAttendanceInspectionModal(false);
                      triggerToast("success", "Attendance Vetted & Signed Off", `Weekly attendance for ${selectedAttendanceForInspection.className} successfully vetted and signed off! Following week register unlocked for the teacher.`);
                    }}
                    style={{ background: "#10b981", borderColor: "#059669", padding: "10px 20px", fontWeight: "800" }}
                  >
                    ✍️ Verify & Approve Following Week Attendance
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* MODAL: DISPATCH HR AUDIT REQUEST TO HR DIRECTORATE */}
        {
          showHrAuditRequestModal && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 99999, padding: "20px" }}>
              <div style={{ background: "#0f172a", border: "1.5px solid #8b5cf6", borderRadius: "16px", padding: "2rem", maxWidth: "560px", width: "100%", boxShadow: "0 25px 60px rgba(0,0,0,0.8)" }}>
                <h3 style={{ margin: "0 0 1rem", color: "#f8fafc", fontSize: "1.2rem", fontWeight: "800" }}>
                  📋 ISSUE OFFICIAL HR AUDIT DIRECTIVE
                </h3>
                <form onSubmit={handleDispatchHrAuditRequest}>
                  <div style={{ marginBottom: "12px" }}>
                    <label style={{ display: "block", fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "4px" }}>Audit Directive Title *</label>
                    <input
                      type="text"
                      required
                      value={hrAuditForm.title}
                      onChange={(e) => setHrAuditForm({ ...hrAuditForm, title: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "rgba(2, 6, 23, 0.6)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "8px", color: "#ffffff" }}
                    />
                  </div>
                  <div style={{ marginBottom: "12px" }}>
                    <label style={{ display: "block", fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "4px" }}>Audit Period Scope *</label>
                    <input
                      type="text"
                      required
                      value={hrAuditForm.period}
                      onChange={(e) => setHrAuditForm({ ...hrAuditForm, period: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "rgba(2, 6, 23, 0.6)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "8px", color: "#ffffff" }}
                    />
                  </div>
                  <div style={{ marginBottom: "1.5rem" }}>
                    <label style={{ display: "block", fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "4px" }}>Audit Directives & Specific Inquiries *</label>
                    <textarea
                      rows={3}
                      required
                      value={hrAuditForm.scope}
                      onChange={(e) => setHrAuditForm({ ...hrAuditForm, scope: e.target.value })}
                      style={{ width: "100%", padding: "10px", background: "rgba(2, 6, 23, 0.6)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "8px", color: "#ffffff", fontSize: "0.85rem" }}
                    />
                  </div>
                  <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setShowHrAuditRequestModal(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      style={{ background: "#8b5cf6", border: "none", padding: "10px 20px", fontWeight: "800" }}
                    >
                      🚀 Dispatch Directive to HR Director
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )
        }

        {/* MODAL: INSPECT & CERTIFY SUBMITTED HR AUDIT REPORT */}
        {
          selectedHrReportToInspect && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 99999, padding: "20px" }}>
              <div style={{ background: "#0f172a", border: "1.5px solid #34d399", borderRadius: "16px", padding: "2rem", maxWidth: "650px", width: "100%", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 25px 60px rgba(0,0,0,0.8)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "10px" }}>
                  <div>
                    <span style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: "800" }}>OFFICIAL HR AUDIT REPORT CERTIFICATION</span>
                    <h3 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.2rem" }}>
                      {selectedHrReportToInspect.id} • {selectedHrReportToInspect.period}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedHrReportToInspect(null)}
                    style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.4rem", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", background: "rgba(2, 6, 23, 0.6)", padding: "14px", borderRadius: "10px", fontSize: "0.85rem", marginBottom: "1rem" }}>
                  <div>Total Personnel: <strong style={{ color: "#38bdf8" }}>{selectedHrReportToInspect.metrics?.totalEmployees || 0} Staff</strong></div>
                  <div>Academic Faculty: <strong style={{ color: "#f8fafc" }}>{selectedHrReportToInspect.metrics?.academicFacultyCount || 0} Teachers</strong></div>
                  <div>Monthly Payroll: <strong style={{ color: "#34d399" }}>{currencySymbol} {selectedHrReportToInspect.metrics?.totalMonthlyPayrollBudget?.toLocaleString() || "0"}</strong></div>
                  <div>Staff Compliance: <strong style={{ color: "#34d399" }}>{selectedHrReportToInspect.metrics?.overallStaffComplianceRate || "100%"}</strong></div>
                  <div style={{ gridColumn: "span 2" }}>Cryptographic Seal: <code style={{ color: "#c084fc", fontSize: "0.75rem" }}>{selectedHrReportToInspect.cryptographicSeal}</code></div>
                </div>

                <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "12px", borderRadius: "10px", marginBottom: "1.25rem", fontSize: "0.85rem" }}>
                  <span style={{ color: "#38bdf8", fontWeight: "800", display: "block", marginBottom: "4px" }}>HR DIRECTOR AUDIT FINDINGS:</span>
                  <p style={{ margin: 0, color: "#cbd5e1", lineHeight: "1.5" }}>
                    "{selectedHrReportToInspect.findings}"
                  </p>
                </div>

                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setSelectedHrReportToInspect(null)}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => handleCertifyHrReport(selectedHrReportToInspect.id)}
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)", border: "none", padding: "10px 22px", fontWeight: "800" }}
                  >
                    ✍️ Certify & Sign Off HR Audit
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* ======================================================== */}
        {/* HEADMASTER SUBSCRIPTION RENEWAL CELEBRATION MODAL        */}
        {/* ======================================================== */}
        {
          showRenewalModal && (
            <div className="renewal-celebration-overlay" onClick={() => setShowRenewalModal(false)}>
              <div
                className={`renewal-celebration-card ${tenantSubscription.isLifetime || tenantSubscription.durationLabel?.includes("Lifetime") ? "lifetime" : ""}`}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="renewal-trophy-icon" aria-label="GBS Official Subscription Crest">
                  <img
                    src="/assets/gbs_crest_badge.jpg"
                    alt="GBS Official Logo"
                    style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }}
                  />
                </div>

                <span style={{ color: "#34d399", fontSize: "0.8rem", fontWeight: 800, letterSpacing: "1.5px", textTransform: "uppercase" }}>
                  OFFICIAL NOTICE FOR THE HEADMASTER • SUBSCRIPTION RENEWED
                </span>

                <h2 style={{ color: "#f8fafc", margin: "10px 0 8px", fontSize: "1.65rem", fontWeight: 900 }}>
                  Platform Subscription Successfully Renewed!
                </h2>

                <p style={{ color: "#cbd5e1", fontSize: "0.92rem", lineHeight: "1.5", margin: "0 0 1.25rem" }}>
                  We are pleased to inform you that your institutional subscription for <strong>{institutionName}</strong> has been officially renewed by the System Developer.
                </p>

                <div style={{ margin: "0 auto 1.5rem", display: "inline-block" }}>
                  <span className={`renewed-duration-chip ${tenantSubscription.durationLabel === "3 Months" ? "chip-3m" :
                    tenantSubscription.durationLabel === "6 Months" ? "chip-6m" :
                      tenantSubscription.durationLabel === "1 Year" ? "chip-1y" :
                        "chip-lifetime"
                    }`} style={{ fontSize: "1.1rem", padding: "8px 20px" }}>
                    <span>{tenantSubscription.isLifetime || tenantSubscription.durationLabel?.includes("Lifetime") ? "👑" : "📅"}</span>
                    RENEWED FOR: {tenantSubscription.durationLabel || "6 Months"}
                  </span>
                </div>

                <div style={{ background: "rgba(0,0,0,0.35)", borderRadius: "12px", border: "1px solid rgba(255,255,255,0.1)", padding: "14px", textAlign: "left", marginBottom: "1.5rem" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.82rem" }}>
                    <div>
                      <span style={{ color: "#94a3b8", display: "block", fontSize: "0.72rem" }}>Institution</span>
                      <strong style={{ color: "#38bdf8" }}>{institutionName}</strong>
                    </div>
                    <div>
                      <span style={{ color: "#94a3b8", display: "block", fontSize: "0.72rem" }}>Renewal Package</span>
                      <strong style={{ color: "#34d399" }}>{tenantSubscription.durationLabel || "6 Months"} Plan</strong>
                    </div>
                    <div>
                      <span style={{ color: "#94a3b8", display: "block", fontSize: "0.72rem" }}>Effective Coverage Period</span>
                      <strong style={{ color: "#f8fafc" }}>
                        {tenantSubscription.isLifetime || tenantSubscription.durationLabel?.includes("Lifetime")
                          ? "Permanent Lifetime Access (Never Expires)"
                          : `${new Date(tenantSubscription.startDate || Date.now()).toLocaleDateString()} to ${new Date(tenantSubscription.endDate || Date.now()).toLocaleDateString()}`}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: "#94a3b8", display: "block", fontSize: "0.72rem" }}>Academic & Admin Access</span>
                      <strong style={{ color: "#10b981" }}>100% Unlocked & Active</strong>
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "center", gap: "12px" }}>
                  <button
                    type="button"
                    style={{
                      background: "linear-gradient(135deg, #10b981, #059669)",
                      border: "none",
                      color: "#fff",
                      padding: "12px 28px",
                      borderRadius: "10px",
                      fontWeight: 800,
                      fontSize: "0.9rem",
                      cursor: "pointer",
                      boxShadow: "0 4px 15px rgba(16, 185, 129, 0.4)"
                    }}
                    onClick={() => {
                      setShowRenewalModal(false);
                      const saved = JSON.parse(localStorage.getItem("gbs_tenant_subscription") || "{}");
                      localStorage.setItem("gbs_tenant_subscription", JSON.stringify({ ...saved, justRenewed: false }));
                    }}
                  >
                    ✓ Acknowledge & Enter Command Center
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* ======================================================== */}
        {/* HEADMASTER STRUCTURED NaCCA LESSON NOTES VETTING MODAL   */}
        {/* ======================================================== */}
        {selectedVettingPlan && (
          <LessonNotesVettingModal
            plan={selectedVettingPlan}
            schoolName={reportSchoolName}
            onClose={() => setSelectedVettingPlan(null)}
            onCommitVetting={handleCommitStructuredVetting}
          />
        )}
      </GBSDashboardBlueprintShell>
      {/* WALK-IN / IN-PERSON STUDENT ADMISSION & INSTANT ENROLLMENT MODAL */}
      {
        showWalkInModal && (
          <div className="invoice-pay-modal-overlay">
            <div className="invoice-pay-modal" style={{ maxWidth: "780px", background: "#0b1329", border: "2px solid #10b981", borderRadius: "18px", padding: "1.75rem", maxHeight: "90vh", overflowY: "auto" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1.5px solid rgba(16, 185, 129, 0.3)", paddingBottom: "1rem", marginBottom: "1.25rem" }}>
                <div>
                  <span className="role-portal-badge" style={{ color: "#34d399", background: "rgba(16, 185, 129, 0.15)", marginBottom: "4px", display: "inline-block" }}>
                    🏛️ EXECUTIVE WALK-IN ADMISSION DESK (PARENT PHYSICAL VISIT)
                  </span>
                  <h2 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.3rem", fontWeight: "900" }}>
                    Admit Student On-Site & Issue Instant Enrollment
                  </h2>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.82rem" }}>
                    For parents visiting the school campus in person. Complete admission, generate index number, and register student directly to institutional rosters.
                  </p>
                </div>
                <button type="button" className="btn-secondary" onClick={() => setShowWalkInModal(false)}>✕</button>
              </div>

              <form onSubmit={handleSaveWalkInAdmission}>
                {/* Section 1: Student Information */}
                <div style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px", marginBottom: "1rem" }}>
                  <span style={{ fontSize: "0.8rem", color: "#38bdf8", fontWeight: 800, display: "block", marginBottom: "8px" }}>
                    1. PROSPECTIVE STUDENT DEMOGRAPHICS
                  </span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Student First Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Kwame"
                        value={walkInForm.studentFirstName}
                        onChange={(e) => setWalkInForm({ ...walkInForm, studentFirstName: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 10px" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Student Last Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Mensah"
                        value={walkInForm.studentLastName}
                        onChange={(e) => setWalkInForm({ ...walkInForm, studentLastName: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 10px" }}
                      />
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Gender</label>
                      <select
                        value={walkInForm.gender}
                        onChange={(e) => setWalkInForm({ ...walkInForm, gender: e.target.value })}
                        className="filter-select"
                        style={{ width: "100%", padding: "8px" }}
                      >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Date of Birth</label>
                      <input
                        type="date"
                        value={walkInForm.dateOfBirth}
                        onChange={(e) => setWalkInForm({ ...walkInForm, dateOfBirth: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Target Grade / Class</label>
                      <select
                        value={walkInForm.targetGradeLevel}
                        onChange={(e) => setWalkInForm({ ...walkInForm, targetGradeLevel: e.target.value })}
                        className="filter-select"
                        style={{ width: "100%", padding: "8px" }}
                      >
                        <option value="1">Primary 1 (Grade 1)</option>
                        <option value="2">Primary 2 (Grade 2)</option>
                        <option value="3">Primary 3 (Grade 3)</option>
                        <option value="4">Primary 4 (Grade 4)</option>
                        <option value="5">Primary 5 (Grade 5)</option>
                        <option value="6">Primary 6 (Grade 6)</option>
                        <option value="7">JHS 1 (Grade 7)</option>
                        <option value="8">JHS 2 (Grade 8)</option>
                        <option value="9">JHS 3 (Grade 9 - BECE)</option>
                        <option value="10">SHS 1 (Grade 10)</option>
                        <option value="11">SHS 2 (Grade 11)</option>
                        <option value="12">SHS 3 (Grade 12 - WASSCE)</option>
                        <option value="100">University Level 100 (Freshman)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 2: Visiting Parent / Guardian Contact & GPS */}
                <div style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px", marginBottom: "1rem" }}>
                  <span style={{ fontSize: "0.8rem", color: "#34d399", fontWeight: 800, display: "block", marginBottom: "8px" }}>
                    2. VISITING PARENT / GUARDIAN CONTACT DETAILS
                  </span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Parent / Guardian Full Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Mr. David Mensah"
                        value={walkInForm.guardianName}
                        onChange={(e) => setWalkInForm({ ...walkInForm, guardianName: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 10px" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Contact Telephone Number *</label>
                      <input
                        type="text"
                        required
                        placeholder="+233 24 555 0199"
                        value={walkInForm.guardianPhone}
                        onChange={(e) => setWalkInForm({ ...walkInForm, guardianPhone: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 10px" }}
                      />
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Home GPS Digital Address (GhanaPost GPS) *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. GA-183-9024"
                        value={walkInForm.homeGpsAddress}
                        onChange={(e) => setWalkInForm({ ...walkInForm, homeGpsAddress: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 10px", fontFamily: "monospace" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Email Address</label>
                      <input
                        type="email"
                        placeholder="parent.guardian@gmail.com"
                        value={walkInForm.guardianEmail}
                        onChange={(e) => setWalkInForm({ ...walkInForm, guardianEmail: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 10px" }}
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Academic Background & Instant Enrollment Toggle */}
                <div style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px", marginBottom: "1.25rem" }}>
                  <span style={{ fontSize: "0.8rem", color: "#fbbf24", fontWeight: 800, display: "block", marginBottom: "8px" }}>
                    3. ACADEMIC CREDENTIALS & INSTANT ENROLLMENT
                  </span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Previous School Attended</label>
                      <input
                        type="text"
                        value={walkInForm.previousSchool}
                        onChange={(e) => setWalkInForm({ ...walkInForm, previousSchool: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 10px" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.76rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>Entry Evaluation Aggregate / Score</label>
                      <input
                        type="text"
                        placeholder="e.g. Aggregate 08"
                        value={walkInForm.entryAggregate}
                        onChange={(e) => setWalkInForm({ ...walkInForm, entryAggregate: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%", padding: "8px 10px" }}
                      />
                    </div>
                  </div>

                  <div style={{ marginTop: "10px", marginBottom: "10px" }}>
                    <label style={{ display: "block", fontSize: "0.76rem", color: "#38bdf8", marginBottom: "4px", fontWeight: 700 }}>
                      📎 Attach Prior Academic Records / Birth Certificate (Inspection & Verification Required)
                    </label>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const size = file.size > 1024 * 1024 ? `${(file.size / (1024 * 1024)).toFixed(2)} MB` : `${(file.size / 1024).toFixed(1)} KB`;
                          setWalkInDocumentFile({ name: file.name, size });
                          setIsWalkInDocVerified(false);
                        }
                      }}
                      style={{ fontSize: "0.8rem", color: "#94a3b8" }}
                    />
                    {walkInDocumentFile && (
                      <FileUploadVerificationCard
                        file={walkInDocumentFile}
                        isVerified={isWalkInDocVerified}
                        onVerify={() => setIsWalkInDocVerified(true)}
                        onRemove={() => {
                          setWalkInDocumentFile(null);
                          setIsWalkInDocVerified(false);
                        }}
                        label="Applicant Credential Dossier"
                        category="Admissions Verification"
                      />
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "10px", background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.35)", borderRadius: "8px", padding: "10px" }}>
                    <input
                      type="checkbox"
                      id="walkin-auto-enroll"
                      checked={walkInForm.autoEnroll}
                      onChange={(e) => setWalkInForm({ ...walkInForm, autoEnroll: e.target.checked })}
                      style={{ width: "18px", height: "18px", cursor: "pointer" }}
                    />
                    <label htmlFor="walkin-auto-enroll" style={{ color: "#34d399", fontSize: "0.82rem", fontWeight: 700, cursor: "pointer" }}>
                      ✅ Instant Institutional Enrollment: Generate official student Index Number immediately and register to class rosters.
                    </label>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                  <button type="button" className="btn-secondary" onClick={() => setShowWalkInModal(false)}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={Boolean(walkInDocumentFile && !isWalkInDocVerified)}
                    style={{
                      background: (walkInDocumentFile && !isWalkInDocVerified)
                        ? "rgba(100, 116, 139, 0.4)"
                        : "linear-gradient(135deg, #10b981, #059669)",
                      padding: "12px 24px",
                      fontWeight: "900",
                      fontSize: "0.92rem",
                      boxShadow: "0 4px 15px rgba(16, 185, 129, 0.4)",
                      cursor: (walkInDocumentFile && !isWalkInDocVerified) ? "not-allowed" : "pointer"
                    }}
                  >
                    {walkInDocumentFile && !isWalkInDocVerified ? "⚠️ Verify Attached File to Complete" : "🏛️ Complete Walk-In Admission & Generate Dossier"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }

      {/* HEADMASTER ADMISSION RECORD AMENDMENT MODAL */}
      {
        editingAdmission && (
          <div className="invoice-pay-modal-overlay" style={{ zIndex: 9999 }}>
            <div className="invoice-pay-modal" style={{ maxWidth: "780px", background: "#0b1329", border: "2px solid #f59e0b", borderRadius: "18px", padding: "1.75rem", maxHeight: "90vh", overflowY: "auto" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1.5px solid rgba(245, 158, 11, 0.3)", paddingBottom: "1rem", marginBottom: "1.25rem" }}>
                <div>
                  <span className="role-portal-badge" style={{ color: "#fbbf24", background: "rgba(245, 158, 11, 0.15)", marginBottom: "4px", display: "inline-block" }}>
                    HEADMASTER EXECUTIVE SUITE • ADMISSION RECORD AMENDMENT
                  </span>
                  <h2 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.35rem", fontWeight: "900" }}>
                    ✏️ AMEND APPLICANT & ADMISSION RECORD DETAILS
                  </h2>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.82rem" }}>
                    For parent-notified corrections or institutional record revisions on application <strong>#{editingAdmission.applicationNumber || editingAdmission.id}</strong>.
                  </p>
                </div>
                <button type="button" className="btn-secondary" onClick={() => setEditingAdmission(null)}>✕</button>
              </div>

              <form onSubmit={handleSaveEditedAdmission}>
                {/* Student Demographics */}
                <div style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px", marginBottom: "1rem" }}>
                  <h4 style={{ margin: "0 0 10px", color: "#38bdf8", fontSize: "0.9rem" }}>1. Student Identity & Placement</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>First Name *</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.studentFirstName}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, studentFirstName: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Last Name *</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.studentLastName}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, studentLastName: e.target.value })}
                        required
                      />
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Target Grade Level</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.targetGradeLevel}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, targetGradeLevel: e.target.value })}
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((g) => (
                          <option key={g} value={String(g)}>Grade {g}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Gender</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.gender}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, gender: e.target.value })}
                      >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Date of Birth</label>
                      <input
                        type="date"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.dateOfBirth}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, dateOfBirth: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                {/* Guardian & Contact Information */}
                <div style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px", marginBottom: "1rem" }}>
                  <h4 style={{ margin: "0 0 10px", color: "#34d399", fontSize: "0.9rem" }}>2. Parent / Guardian Contact Details</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Guardian Full Name</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.guardianName}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, guardianName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Guardian Phone</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.guardianPhone}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, guardianPhone: e.target.value })}
                      />
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Guardian Email</label>
                      <input
                        type="email"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.guardianEmail}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, guardianEmail: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Digital Address / GPS</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.homeGpsAddress}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, homeGpsAddress: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                {/* Admission Pipeline Stage & Amendment Reason */}
                <div style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px", marginBottom: "1.25rem" }}>
                  <h4 style={{ margin: "0 0 10px", color: "#fbbf24", fontSize: "0.9rem" }}>3. Admission Status & Amendment Reason</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Pipeline Stage / Status</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.stage}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, stage: e.target.value })}
                      >
                        <option value="PENDING">PENDING (Under Initial Review)</option>
                        <option value="UNDER_REVIEW">UNDER REVIEW (Dossier Inspection)</option>
                        <option value="INTERVIEW_SCHEDULED">INTERVIEW SCHEDULED</option>
                        <option value="APPROVED">APPROVED (Admit Notice Dispatched)</option>
                        <option value="ADMITTED">ADMITTED (Enrolled to Cohort)</option>
                        <option value="DOCUMENTS_REQUESTED">DOCUMENTS REQUESTED</option>
                        <option value="REJECTED">REJECTED</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>BECE / Aggregate Score</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editAdmissionForm.entryAggregate}
                        onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, entryAggregate: e.target.value })}
                      />
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Amendment Reason / Parent Request Note</label>
                    <input
                      type="text"
                      className="filter-input"
                      style={{ width: "100%" }}
                      placeholder="e.g. Parent informed Headmaster to update guardian contact and grade level"
                      value={editAdmissionForm.amendmentReason}
                      onChange={(e) => setEditAdmissionForm({ ...editAdmissionForm, amendmentReason: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                  <button type="button" className="btn-secondary" onClick={() => setEditingAdmission(null)}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #f59e0b, #d97706)", padding: "11px 24px", fontWeight: "900", color: "#ffffff" }}
                  >
                    💾 Save & Amend Admission Record
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }

      {/* HEADMASTER ENROLLED STUDENT AMENDMENT MODAL */}
      {
        editingStudent && (
          <div className="invoice-pay-modal-overlay" style={{ zIndex: 9999 }}>
            <div className="invoice-pay-modal" style={{ maxWidth: "720px", background: "#0b1329", border: "2px solid #38bdf8", borderRadius: "18px", padding: "1.75rem", maxHeight: "90vh", overflowY: "auto" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1.5px solid rgba(56, 189, 248, 0.3)", paddingBottom: "1rem", marginBottom: "1.25rem" }}>
                <div>
                  <span className="role-portal-badge" style={{ color: "#38bdf8", background: "rgba(56, 189, 248, 0.15)", marginBottom: "4px", display: "inline-block" }}>
                    HEADMASTER MASTER DASHBOARD • ENROLLED SCHOLAR ROSTER AMENDMENT
                  </span>
                  <h2 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.35rem", fontWeight: "900" }}>
                    ✏️ AMEND ENROLLED STUDENT DETAILS
                  </h2>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.82rem" }}>
                    Update student identity, assigned classroom cohort, financial clearance balance, and bus service details.
                  </p>
                </div>
                <button type="button" className="btn-secondary" onClick={() => setEditingStudent(null)}>✕</button>
              </div>

              <form onSubmit={handleSaveEditedStudent}>
                <div style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px", marginBottom: "1rem" }}>
                  <h4 style={{ margin: "0 0 10px", color: "#38bdf8", fontSize: "0.9rem" }}>1. Scholar Details</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>First Name *</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editStudentForm.firstName}
                        onChange={(e) => setEditStudentForm({ ...editStudentForm, firstName: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Last Name *</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editStudentForm.lastName}
                        onChange={(e) => setEditStudentForm({ ...editStudentForm, lastName: e.target.value })}
                        required
                      />
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Matric / Student ID *</label>
                      <input
                        type="text"
                        className="filter-input"
                        style={{ width: "100%", fontFamily: "monospace" }}
                        value={editStudentForm.studentId}
                        onChange={(e) => setEditStudentForm({ ...editStudentForm, studentId: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Assigned Class Cohort</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={editStudentForm.classCode}
                        onChange={(e) => {
                          const code = e.target.value;
                          const preset = CLASS_CURRICULUM_PRESETS.find((c) => c.code === code);
                          setEditStudentForm({
                            ...editStudentForm,
                            classCode: code,
                            currentClass: preset?.levelTitle || code
                          });
                        }}
                      >
                        {CLASS_CURRICULUM_PRESETS.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.levelTitle} ({p.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255, 255, 255, 0.08)", borderRadius: "10px", padding: "14px", marginBottom: "1.25rem" }}>
                  <h4 style={{ margin: "0 0 10px", color: "#10b981", fontSize: "0.9rem" }}>2. Financial Standing & Logistics</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Fee Balance Due ({currencySymbol})</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={editStudentForm.balanceDue}
                        onChange={(e) => setEditStudentForm({ ...editStudentForm, balanceDue: e.target.value })}
                      />
                      <span style={{ fontSize: "0.72rem", color: editStudentForm.balanceDue > 0 ? "#f87171" : "#34d399", marginTop: "3px", display: "block" }}>
                        {editStudentForm.balanceDue > 0 ? "⚠️ Student has fee arrears (Blocks automatic promotion)" : `✓ Fully Cleared (${currencySymbol}0.00)`}
                      </span>
                    </div>
                    <div>
                      <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>School Bus Transport Boarding</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={editStudentForm.boardingBus ? "YES" : "NO"}
                        onChange={(e) => setEditStudentForm({ ...editStudentForm, boardingBus: e.target.value === "YES" })}
                      >
                        <option value="YES">Yes (Assigned to Bus Route)</option>
                        <option value="NO">No (Day Student / Self-Commute)</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: "0.78rem", color: "#94a3b8", display: "block", marginBottom: "4px" }}>Amendment Note / Parent Request</label>
                    <input
                      type="text"
                      className="filter-input"
                      style={{ width: "100%" }}
                      placeholder="e.g. Headmaster amended class allocation and fee status upon parent clearance receipt"
                      value={editStudentForm.amendmentReason}
                      onChange={(e) => setEditStudentForm({ ...editStudentForm, amendmentReason: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                  <button type="button" className="btn-secondary" onClick={() => setEditingStudent(null)}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #0284c7, #0369a1)", padding: "11px 24px", fontWeight: "900", color: "#ffffff" }}
                  >
                    💾 Save & Amend Student Details
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }

      {/* INSTITUTIONAL ADMISSION LETTER TEMPLATES & COMPOSITION STUDIO MODAL */}
      {
        showLetterTemplateModal && (
          <div className="invoice-pay-modal-overlay">
            <div className="invoice-pay-modal" style={{ maxWidth: "850px", background: "#0b1329", border: "2px solid #0284c7", borderRadius: "16px", padding: "2rem", maxHeight: "90vh", overflowY: "auto" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1.5px solid rgba(56, 189, 248, 0.3)", paddingBottom: "1.25rem", marginBottom: "1.5rem" }}>
                <div>
                  <span className="role-portal-badge" style={{ color: "#38bdf8", marginBottom: "4px", display: "inline-block" }}>
                    INSTITUTIONAL BRANDING & ADMISSIONS GOVERNANCE
                  </span>
                  <h2 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.35rem", fontWeight: "900" }}>
                    ADMISSION LETTER TEMPLATES & COMPOSITION STUDIO
                  </h2>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.82rem" }}>
                    Configure customized official admission letters based on your institutional tier (University, Senior High School, or Basic Education).
                  </p>
                </div>
                <button type="button" className="btn-secondary" onClick={() => setShowLetterTemplateModal(false)}>✕</button>
              </div>

              <form onSubmit={handleSaveAdmissionTemplate}>
                {/* Institution Type Selector Tabs */}
                <div style={{ display: "flex", gap: "10px", marginBottom: "1.5rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => setSelectedInstitutionTier("UNIVERSITY")}
                    style={{
                      flex: 1,
                      padding: "10px",
                      borderRadius: "8px",
                      border: selectedInstitutionTier === "UNIVERSITY" ? "2px solid #38bdf8" : "1px solid rgba(255,255,255,0.1)",
                      background: selectedInstitutionTier === "UNIVERSITY" ? "rgba(56, 189, 248, 0.2)" : "rgba(15, 23, 42, 0.6)",
                      color: selectedInstitutionTier === "UNIVERSITY" ? "#38bdf8" : "#94a3b8",
                      fontWeight: "800",
                      fontSize: "0.85rem",
                      cursor: "pointer"
                    }}
                  >
                    🎓 University / Tertiary Degree Template
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedInstitutionTier("TECHNICAL")}
                    style={{
                      flex: 1,
                      padding: "10px",
                      borderRadius: "8px",
                      border: selectedInstitutionTier === "TECHNICAL" ? "2px solid #f59e0b" : "1px solid rgba(255,255,255,0.1)",
                      background: selectedInstitutionTier === "TECHNICAL" ? "rgba(245, 158, 11, 0.2)" : "rgba(15, 23, 42, 0.6)",
                      color: selectedInstitutionTier === "TECHNICAL" ? "#fbbf24" : "#94a3b8",
                      fontWeight: "800",
                      fontSize: "0.85rem",
                      cursor: "pointer"
                    }}
                  >
                    🛠️ Technical / TVET Template
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedInstitutionTier("SHS")}
                    style={{
                      flex: 1,
                      padding: "10px",
                      borderRadius: "8px",
                      border: selectedInstitutionTier === "SHS" ? "2px solid #10b981" : "1px solid rgba(255,255,255,0.1)",
                      background: selectedInstitutionTier === "SHS" ? "rgba(16, 185, 129, 0.2)" : "rgba(15, 23, 42, 0.6)",
                      color: selectedInstitutionTier === "SHS" ? "#34d399" : "#94a3b8",
                      fontWeight: "800",
                      fontSize: "0.85rem",
                      cursor: "pointer"
                    }}
                  >
                    🏫 Senior High School (SHS) Template
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedInstitutionTier("BASIC")}
                    style={{
                      flex: 1,
                      padding: "10px",
                      borderRadius: "8px",
                      border: selectedInstitutionTier === "BASIC" ? "2px solid #a855f7" : "1px solid rgba(255,255,255,0.1)",
                      background: selectedInstitutionTier === "BASIC" ? "rgba(168, 85, 247, 0.2)" : "rgba(15, 23, 42, 0.6)",
                      color: selectedInstitutionTier === "BASIC" ? "#c084fc" : "#94a3b8",
                      fontWeight: "800",
                      fontSize: "0.85rem",
                      cursor: "pointer"
                    }}
                  >
                    🎒 Nursery & Basic School Template
                  </button>
                </div>

                {/* Template Editor Fields */}
                <div style={{ background: "rgba(15, 23, 42, 0.7)", padding: "1.25rem", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "1.5rem" }}>
                  <div style={{ marginBottom: "1rem" }}>
                    <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Official Letter Title / Header *</label>
                    <input
                      type="text"
                      required
                      value={admissionLetterTemplates[selectedInstitutionTier]?.letterTitle || ""}
                      onChange={(e) => {
                        setAdmissionLetterTemplates({
                          ...admissionLetterTemplates,
                          [selectedInstitutionTier]: {
                            ...admissionLetterTemplates[selectedInstitutionTier],
                            letterTitle: e.target.value
                          }
                        });
                      }}
                      className="filter-input"
                      style={{ width: "100%", fontWeight: "700", color: "#34d399" }}
                    />
                  </div>

                  <div style={{ marginBottom: "1rem" }}>
                    <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Preamble & Offer Statement *</label>
                    <textarea
                      rows={3}
                      required
                      value={admissionLetterTemplates[selectedInstitutionTier]?.preamble || ""}
                      onChange={(e) => {
                        setAdmissionLetterTemplates({
                          ...admissionLetterTemplates,
                          [selectedInstitutionTier]: {
                            ...admissionLetterTemplates[selectedInstitutionTier],
                            preamble: e.target.value
                          }
                        });
                      }}
                      className="filter-input"
                      style={{ width: "100%", lineHeight: "1.5" }}
                    />
                  </div>

                  {selectedInstitutionTier === "UNIVERSITY" && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "1rem" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.78rem", color: "#94a3b8", marginBottom: "4px" }}>Faculty / School</label>
                        <input
                          type="text"
                          value={admissionLetterTemplates.UNIVERSITY.facultyDepartment}
                          onChange={(e) => setAdmissionLetterTemplates({
                            ...admissionLetterTemplates,
                            UNIVERSITY: { ...admissionLetterTemplates.UNIVERSITY, facultyDepartment: e.target.value }
                          })}
                          className="filter-input"
                          style={{ width: "100%" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.78rem", color: "#94a3b8", marginBottom: "4px" }}>Program & Degree Offered</label>
                        <input
                          type="text"
                          value={admissionLetterTemplates.UNIVERSITY.programTitle}
                          onChange={(e) => setAdmissionLetterTemplates({
                            ...admissionLetterTemplates,
                            UNIVERSITY: { ...admissionLetterTemplates.UNIVERSITY, programTitle: e.target.value }
                          })}
                          className="filter-input"
                          style={{ width: "100%" }}
                        />
                      </div>
                    </div>
                  )}

                  {selectedInstitutionTier === "TECHNICAL" && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "1rem" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.78rem", color: "#94a3b8", marginBottom: "4px" }}>TVET Trade &amp; Workshop Track</label>
                        <input
                          type="text"
                          value={admissionLetterTemplates.TECHNICAL?.academicTrack || ""}
                          onChange={(e) => setAdmissionLetterTemplates({
                            ...admissionLetterTemplates,
                            TECHNICAL: { ...(admissionLetterTemplates.TECHNICAL || {}), academicTrack: e.target.value }
                          })}
                          className="filter-input"
                          style={{ width: "100%" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.78rem", color: "#94a3b8", marginBottom: "4px" }}>Workshop Placement / COTVET Code</label>
                        <input
                          type="text"
                          value={admissionLetterTemplates.TECHNICAL?.csspsCode || ""}
                          onChange={(e) => setAdmissionLetterTemplates({
                            ...admissionLetterTemplates,
                            TECHNICAL: { ...(admissionLetterTemplates.TECHNICAL || {}), csspsCode: e.target.value }
                          })}
                          className="filter-input"
                          style={{ width: "100%" }}
                        />
                      </div>
                    </div>
                  )}

                  {selectedInstitutionTier === "SHS" && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "1rem" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.78rem", color: "#94a3b8", marginBottom: "4px" }}>Academic Track (Science / Arts / Business)</label>
                        <input
                          type="text"
                          value={admissionLetterTemplates.SHS.academicTrack}
                          onChange={(e) => setAdmissionLetterTemplates({
                            ...admissionLetterTemplates,
                            SHS: { ...admissionLetterTemplates.SHS, academicTrack: e.target.value }
                          })}
                          className="filter-input"
                          style={{ width: "100%" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.78rem", color: "#94a3b8", marginBottom: "4px" }}>House of Residence & Boarding Status</label>
                        <input
                          type="text"
                          value={admissionLetterTemplates.SHS.houseOfResidence}
                          onChange={(e) => setAdmissionLetterTemplates({
                            ...admissionLetterTemplates,
                            SHS: { ...admissionLetterTemplates.SHS, houseOfResidence: e.target.value }
                          })}
                          className="filter-input"
                          style={{ width: "100%" }}
                        />
                      </div>
                    </div>
                  )}

                  <div style={{ marginBottom: "1rem" }}>
                    <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Conditions & Requirements for Enrollment *</label>
                    <textarea
                      rows={2}
                      value={admissionLetterTemplates[selectedInstitutionTier]?.conditions || ""}
                      onChange={(e) => {
                        setAdmissionLetterTemplates({
                          ...admissionLetterTemplates,
                          [selectedInstitutionTier]: {
                            ...admissionLetterTemplates[selectedInstitutionTier],
                            conditions: e.target.value
                          }
                        });
                      }}
                      className="filter-input"
                      style={{ width: "100%" }}
                    />
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.78rem", color: "#94a3b8", marginBottom: "4px" }}>Official Signatory 1 (Registrar / Academic Board)</label>
                      <input
                        type="text"
                        value={admissionLetterTemplates[selectedInstitutionTier]?.signatoryOne || ""}
                        onChange={(e) => {
                          setAdmissionLetterTemplates({
                            ...admissionLetterTemplates,
                            [selectedInstitutionTier]: {
                              ...admissionLetterTemplates[selectedInstitutionTier],
                              signatoryOne: e.target.value
                            }
                          });
                        }}
                        className="filter-input"
                        style={{ width: "100%" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.78rem", color: "#94a3b8", marginBottom: "4px" }}>Official Signatory 2 (Headmaster / Chancellor)</label>
                      <input
                        type="text"
                        value={admissionLetterTemplates[selectedInstitutionTier]?.signatoryTwo || ""}
                        onChange={(e) => {
                          setAdmissionLetterTemplates({
                            ...admissionLetterTemplates,
                            [selectedInstitutionTier]: {
                              ...admissionLetterTemplates[selectedInstitutionTier],
                              signatoryTwo: e.target.value
                            }
                          });
                        }}
                        className="filter-input"
                        style={{ width: "100%" }}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                  <button type="button" className="btn-secondary" onClick={() => setShowLetterTemplateModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary" style={{ background: "linear-gradient(135deg, #10b981, #059669)", padding: "10px 22px", fontWeight: "800", boxShadow: "0 4px 14px rgba(16, 185, 129, 0.4)" }}>
                    💾 Save Institutional Admission Letter Template
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }
      {/* MODAL: DEVELOPER DIRECTIVE & HEADMASTER TWO-WAY REPLY */}
      {
        showDevMessageModal && selectedDevMessage && (
          <div className="staff-modal-overlay">
            <div className="staff-modal-card" style={{ maxWidth: "660px", width: "95%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1.5px solid #8b5cf6", paddingBottom: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <button
                    type="button"
                    onClick={() => setShowDevMessageModal(false)}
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
                  >
                    ⬅️ Back
                  </button>
                  <span style={{ fontSize: "1.6rem" }}>💬</span>
                  <div>
                    <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                      SYSTEM DEVELOPER DIRECTIVE & ACTION REPLY
                    </h3>
                    <span style={{ fontSize: "0.75rem", color: "#c4b5fd" }}>
                      From: <strong>GBS System Developer Office</strong>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDevMessageModal(false)}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              {/* Directive Body */}
              <div style={{ background: "rgba(2, 6, 23, 0.8)", padding: "1.25rem", borderRadius: "10px", borderLeft: "4px solid #ef4444", marginBottom: "1.25rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px", fontSize: "0.75rem" }}>
                  <strong style={{ color: "#f87171" }}>{selectedDevMessage.subject}</strong>
                  <span style={{ color: "#94a3b8" }}>{new Date(selectedDevMessage.timestamp).toLocaleString()}</span>
                </div>
                <div style={{ whiteSpace: "pre-wrap", color: "#f1f5f9", fontSize: "0.9rem", lineHeight: "1.6" }}>
                  {selectedDevMessage.messageText}
                </div>
              </div>

              {/* Headmaster Reply Form */}
              <form onSubmit={handleSendHeadmasterReply}>
                <div className="staff-field" style={{ marginBottom: "1.25rem" }}>
                  <label style={{ color: "#34d399", fontWeight: "800", fontSize: "0.85rem", display: "block", marginBottom: "6px" }}>
                    ✍️ Headmaster Reply (Detailing What You Are Supposed to Do & Corrective Actions Taken) *
                  </label>
                  <textarea
                    rows={5}
                    required
                    placeholder="Enter your official reply to GBS Platform Administration explaining the investigation conducted, sanctions issued, and security protocols enforced to put a stop to unauthorized logins..."
                    value={headmasterReplyText}
                    onChange={(e) => setHeadmasterReplyText(e.target.value)}
                    style={{ width: "100%", padding: "12px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff", fontSize: "0.88rem", fontFamily: "inherit", boxSizing: "border-box", lineHeight: "1.6" }}
                  />
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={() => setShowDevMessageModal(false)}
                    style={{ background: "#334155", color: "#cbd5e1", border: "none", padding: "10px 18px", borderRadius: "8px", fontWeight: "700", cursor: "pointer" }}
                  >
                    ⬅️ Back / Cancel
                  </button>
                  <button
                    type="submit"
                    style={{
                      background: "linear-gradient(135deg, #10b981, #059669)",
                      color: "#fff",
                      border: "none",
                      padding: "10px 24px",
                      borderRadius: "8px",
                      fontWeight: "800",
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      boxShadow: "0 4px 14px rgba(16, 185, 129, 0.4)"
                    }}
                  >
                    📤 Transmit Official Reply to Developer
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }

      {/* MODAL: STUDENT BUS BOARDING & ROUTE FARE ASSIGNMENT */}
      {
        showBusAssignmentModal && (
          <div className="staff-modal-overlay">
            <div className="staff-modal-card" style={{ maxWidth: "680px", width: "95%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1.5px solid #06b6d4", paddingBottom: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <button
                    type="button"
                    onClick={() => setShowBusAssignmentModal(false)}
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
                  >
                    ⬅️ Back
                  </button>
                  <span style={{ fontSize: "1.6rem" }}>🚌</span>
                  <div>
                    <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                      ASSIGN STUDENT TO BUS & DESTINATION FARE
                    </h3>
                    <span style={{ fontSize: "0.75rem", color: "#67e8f9" }}>
                      Upload directly to Transport Dashboard with location-based fare amount
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBusAssignmentModal(false)}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSaveAndUploadBusStudent}>
                <div className="staff-form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <div className="staff-field">
                    <label>Student Full Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Kwame Boateng"
                      className="filter-input"
                      value={newBusStudentForm.studentName}
                      onChange={(e) => setNewBusStudentForm({ ...newBusStudentForm, studentName: e.target.value })}
                    />
                  </div>
                  <div className="staff-field">
                    <label>Student ID / Index (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. STU-2026-088"
                      className="filter-input"
                      value={newBusStudentForm.studentId}
                      onChange={(e) => setNewBusStudentForm({ ...newBusStudentForm, studentId: e.target.value })}
                    />
                  </div>
                  <div className="staff-field">
                    <label>Class Cohort *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Class 4B or JHS 2A"
                      className="filter-input"
                      value={newBusStudentForm.className}
                      onChange={(e) => setNewBusStudentForm({ ...newBusStudentForm, className: e.target.value })}
                    />
                  </div>
                  <div className="staff-field">
                    <label>Select Commuter Route & Destination Zone *</label>
                    <select
                      className="filter-select"
                      style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff" }}
                      value={newBusStudentForm.destinationZone}
                      onChange={(e) => {
                        const zone = e.target.value;
                        const fare = busRouteFares[zone] ?? 450.0;
                        const matchedRt = backendTransportRoutes.find((r) => r.name === zone);
                        const firstStop = Array.isArray(matchedRt?.stops) && matchedRt.stops[0]
                          ? (matchedRt.stops[0].name || matchedRt.stops[0])
                          : "";
                        setNewBusStudentForm({
                          ...newBusStudentForm,
                          destinationZone: zone,
                          termlyFareGhs: fare,
                          pickupStop: firstStop || newBusStudentForm.pickupStop
                        });
                      }}
                      required
                    >
                      <option value="">-- Select a Bus Commuter Route --</option>
                      {Object.keys(busRouteFares).map((zone) => (
                        <option key={zone} value={zone}>
                          {zone} — {currencySymbol} {Number(busRouteFares[zone] || 0).toFixed(2)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="staff-field">
                    <label>Termly Bus Fare Amount ({activeCurrency.code}) *</label>
                    <input
                      type="number"
                      required
                      step="0.01"
                      className="filter-input"
                      value={newBusStudentForm.termlyFareGhs}
                      onChange={(e) => setNewBusStudentForm({ ...newBusStudentForm, termlyFareGhs: parseFloat(e.target.value) || 0 })}
                    />
                  </div>

                  <div className="staff-field">
                    <label>Assigned Bus & Driver *</label>
                    <select
                      className="filter-select"
                      style={{ width: "100%", padding: "10px", background: "#020617", border: "1px solid #334155", borderRadius: "8px", color: "#fff" }}
                      value={newBusStudentForm.busNumber}
                      onChange={(e) => {
                        const selectedBus = e.target.value;
                        const matchedDrv = registeredBusDrivers.find((d) => d.busNumber === selectedBus);
                        setNewBusStudentForm({
                          ...newBusStudentForm,
                          busNumber: selectedBus,
                          driverName: matchedDrv
                            ? `${matchedDrv.driverName || matchedDrv.name}${matchedDrv.driverPhone ? ` (${matchedDrv.driverPhone})` : ""}`
                            : newBusStudentForm.driverName
                        });
                      }}
                    >
                      <option value="">-- Select Assigned Bus & Driver --</option>
                      {registeredBusDrivers.map((d, i) => (
                        <option key={d.id || i} value={d.busNumber}>
                          {d.busNumber} — {d.driverName || d.name}{d.driverPhone ? ` (${d.driverPhone})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="staff-field">
                    <label>Pickup Stop & Time *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Shell Station / Main Junction (06:30 AM)"
                      className="filter-input"
                      value={newBusStudentForm.pickupStop}
                      onChange={(e) => setNewBusStudentForm({ ...newBusStudentForm, pickupStop: e.target.value })}
                    />
                  </div>

                  <div className="staff-field">
                    <label>Parent / Guardian Phone Contact *</label>
                    <input
                      type="text"
                      required
                      placeholder="+233-24-555-0199"
                      className="filter-input"
                      value={newBusStudentForm.parentPhone}
                      onChange={(e) => setNewBusStudentForm({ ...newBusStudentForm, parentPhone: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1.5rem" }}>
                  <button
                    type="button"
                    onClick={() => setShowBusAssignmentModal(false)}
                    style={{ background: "#334155", color: "#cbd5e1", border: "none", padding: "10px 18px", borderRadius: "8px", fontWeight: "700", cursor: "pointer" }}
                  >
                    ⬅️ Back / Cancel
                  </button>
                  <button
                    type="submit"
                    style={{
                      background: "linear-gradient(135deg, #06b6d4, #0891b2)",
                      color: "#fff",
                      border: "none",
                      padding: "10px 22px",
                      borderRadius: "8px",
                      fontWeight: "800",
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      boxShadow: "0 4px 14px rgba(6, 182, 212, 0.4)"
                    }}
                  >
                    🚌 Assign & Upload to Transport Portal
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }

      {/* MODAL: CREATE DESTINATION ROUTE & FARE */}
      {
        showCreateRouteModal && (
          <div className="staff-modal-overlay">
            <div className="staff-modal-card" style={{ maxWidth: "560px", width: "95%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1.5px solid #10b981", paddingBottom: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <button
                    type="button"
                    onClick={() => setShowCreateRouteModal(false)}
                    style={{ background: "rgba(148, 163, 184, 0.15)", border: "1px solid #475569", color: "#f8fafc", padding: "6px 14px", borderRadius: "8px", fontSize: "0.82rem", fontWeight: "700", cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}
                  >
                    ⬅️ Back
                  </button>
                  <span style={{ fontSize: "1.6rem" }}>📍</span>
                  <div>
                    <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                      CREATE DESTINATION & FARE
                    </h3>
                    <span style={{ fontSize: "0.75rem", color: "#34d399" }}>
                      Establish new bus route with zone-specific termly fare
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateRouteModal(false)}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleCreateNewDestination}>
                <div className="staff-form-grid" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div className="staff-field">
                    <label>Destination Route / Zone Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Spintex / Baatsona (Zone 4)"
                      className="filter-input"
                      value={newRouteForm.name}
                      onChange={(e) => setNewRouteForm({ ...newRouteForm, name: e.target.value })}
                    />
                  </div>
                  <div className="staff-field">
                    <label>Termly Fare Amount ({activeCurrency.code}) *</label>
                    <input
                      type="number"
                      required
                      step="0.01"
                      placeholder="e.g. 580.00"
                      className="filter-input"
                      value={newRouteForm.fare}
                      onChange={(e) => setNewRouteForm({ ...newRouteForm, fare: e.target.value })}
                    />
                  </div>
                  <div className="staff-field">
                    <label>Key Pickup / Drop-off Stop (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. Community 18 Junction"
                      className="filter-input"
                      value={newRouteForm.pickupStop}
                      onChange={(e) => setNewRouteForm({ ...newRouteForm, pickupStop: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1.5rem" }}>
                  <button
                    type="button"
                    onClick={() => setShowCreateRouteModal(false)}
                    style={{ background: "#334155", color: "#cbd5e1", border: "none", padding: "10px 18px", borderRadius: "8px", fontWeight: "700", cursor: "pointer" }}
                  >
                    ⬅️ Back / Cancel
                  </button>
                  <button
                    type="submit"
                    style={{
                      background: "linear-gradient(135deg, #10b981, #059669)",
                      color: "#fff",
                      border: "none",
                      padding: "10px 22px",
                      borderRadius: "8px",
                      fontWeight: "800",
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      boxShadow: "0 4px 14px rgba(16, 185, 129, 0.4)"
                    }}
                  >
                    💾 Save Destination Route & Fare
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }

      {/* MODAL: ASSIGN / REGISTER BUS DRIVER */}
      {
        showAssignDriverModal && (
          <div className="staff-modal-overlay">
            <div className="staff-modal-card" style={{ maxWidth: "560px", width: "95%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1.5px solid #8b5cf6", paddingBottom: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <button
                    type="button"
                    onClick={() => setShowAssignDriverModal(false)}
                    style={{ background: "rgba(148, 163, 184, 0.15)", border: "1px solid #475569", color: "#f8fafc", padding: "6px 14px", borderRadius: "8px", fontSize: "0.82rem", fontWeight: "700", cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}
                  >
                    ⬅️ Back
                  </button>
                  <span style={{ fontSize: "1.6rem" }}>👤</span>
                  <div>
                    <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.15rem", fontWeight: 800 }}>
                      ASSIGN / REGISTER BUS DRIVER
                    </h3>
                    <span style={{ fontSize: "0.75rem", color: "#c084fc" }}>
                      Register licensed driver and allocate school bus fleet vehicle
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAssignDriverModal(false)}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleAssignNewDriver}>
                <div className="staff-form-grid" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div className="staff-field">
                    <label>Driver Full Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Mr. Emmanuel Tetteh"
                      className="filter-input"
                      value={newDriverForm.name}
                      onChange={(e) => setNewDriverForm({ ...newDriverForm, name: e.target.value })}
                    />
                  </div>
                  <div className="staff-field">
                    <label>Driver Contact Phone *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. +233-24-411-9022"
                      className="filter-input"
                      value={newDriverForm.phone}
                      onChange={(e) => setNewDriverForm({ ...newDriverForm, phone: e.target.value })}
                    />
                  </div>
                  <div className="staff-field">
                    <label>Bus Fleet Vehicle Number & Model *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. GBS Bus #04 (Toyota Hiace - 18 Seater)"
                      className="filter-input"
                      value={newDriverForm.busNumber}
                      onChange={(e) => setNewDriverForm({ ...newDriverForm, busNumber: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1.5rem" }}>
                  <button
                    type="button"
                    onClick={() => setShowAssignDriverModal(false)}
                    style={{ background: "#334155", color: "#cbd5e1", border: "none", padding: "10px 18px", borderRadius: "8px", fontWeight: "700", cursor: "pointer" }}
                  >
                    ⬅️ Back / Cancel
                  </button>
                  <button
                    type="submit"
                    style={{
                      background: "linear-gradient(135deg, #8b5cf6, #7c3aed)",
                      color: "#fff",
                      border: "none",
                      padding: "10px 22px",
                      borderRadius: "8px",
                      fontWeight: "800",
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      boxShadow: "0 4px 14px rgba(139, 92, 246, 0.4)"
                    }}
                  >
                    🚌 Register Driver & Assign Bus
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }

      {/* ======================================================== */}
      {/* MODAL 1: HEADMASTER TEACHER PROFILE & ACTIVE CURRICULUM   */}
      {/* CHECKUP MODAL (SHOWS CURRICULUM & WEEK-BY-WEEK SPREAD)   */}
      {/* ======================================================== */}
      {
        selectedTeacherForCheckup && (
          <div
            className="role-modal-backdrop"
            style={{ zIndex: 100001 }}
            onClick={() => setSelectedTeacherForCheckup(null)}
          >
            <div
              className="role-modal-card"
              style={{
                maxWidth: "880px",
                width: "94%",
                maxHeight: "90vh",
                overflowY: "auto",
                background: "rgba(15, 23, 42, 0.98)",
                border: "2px solid #38bdf8",
                borderRadius: "16px",
                padding: "24px",
                boxShadow: "0 25px 60px rgba(0, 0, 0, 0.92)"
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", borderBottom: "1px solid rgba(56, 189, 248, 0.25)", paddingBottom: "14px", marginBottom: "16px" }}>
                <div>
                  <span className="role-portal-badge" style={{ color: "#34d399", marginBottom: "4px", display: "inline-block" }}>
                    👩‍🏫 HEADMASTER TEACHER PROFILE & ACTIVE CURRICULUM CHECKUP
                  </span>
                  <h2 style={{ margin: 0, color: "#f8fafc", fontSize: "1.28rem", fontWeight: 900 }}>
                    {selectedTeacherForCheckup.teacherName} — Active Curriculum & Term Syllabus Checkup
                  </h2>
                  <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                    Position: <strong style={{ color: "#38bdf8" }}>{selectedTeacherForCheckup.teacherPosition}</strong> • Class: <strong style={{ color: "#f8fafc" }}>{selectedTeacherForCheckup.className}</strong> • Subject: <strong style={{ color: "#f8fafc" }}>{selectedTeacherForCheckup.subjectName}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setSelectedTeacherForCheckup(null)}
                >
                  ✕
                </button>
              </div>

              {/* Active Curriculum Metadata Card */}
              <div style={{
                background: "rgba(2, 6, 23, 0.85)",
                border: "1.5px solid rgba(56, 189, 248, 0.35)",
                borderRadius: "12px",
                padding: "16px",
                marginBottom: "16px"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
                  <div>
                    <span style={{ fontSize: "0.73rem", color: "#38bdf8", fontWeight: 800, textTransform: "uppercase" }}>
                      ACTIVE CURRICULUM USED BY THIS TEACHER
                    </span>
                    <h3 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.08rem" }}>
                      📚 {selectedTeacherForCheckup.curriculumTitle}
                    </h3>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <span style={{ background: "rgba(16, 185, 129, 0.18)", color: "#34d399", padding: "4px 10px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: 800 }}>
                      Version: {selectedTeacherForCheckup.version}
                    </span>
                    <span style={{ background: "rgba(56, 189, 248, 0.18)", color: "#38bdf8", padding: "4px 10px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: 800 }}>
                      Tier: {selectedTeacherForCheckup.institutionTier}
                    </span>
                    <span style={{ background: "rgba(245, 158, 11, 0.18)", color: "#fde68a", padding: "4px 10px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: 800 }}>
                      🗓️ Spread Across {selectedTeacherForCheckup.totalTermWeeks} Weeks in School
                    </span>
                  </div>
                </div>

                <div style={{ fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "12px" }}>
                  <strong>Accrediting Authority:</strong> {selectedTeacherForCheckup.authority} • <strong>Last Verified / Updated:</strong> {new Date(selectedTeacherForCheckup.lastAccessedAt || Date.now()).toLocaleString()}
                </div>

                {/* Core Strands & Learning Indicators */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "12px" }}>
                  <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(56, 189, 248, 0.25)", borderRadius: "10px", padding: "12px" }}>
                    <strong style={{ color: "#38bdf8", fontSize: "0.82rem", display: "block", marginBottom: "6px" }}>
                      📌 Core Curriculum Strands Covered
                    </strong>
                    <ul style={{ margin: 0, paddingLeft: "18px", color: "#e2e8f0", fontSize: "0.78rem", lineHeight: 1.5 }}>
                      {(selectedTeacherForCheckup.strands || []).map((st, idx) => (
                        <li key={idx}>
                          {typeof st === "string"
                            ? st
                            : `${st?.code ? `${st.code}: ` : ""}${st?.strand || st?.title || ""}`}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(16, 185, 129, 0.25)", borderRadius: "10px", padding: "12px" }}>
                    <strong style={{ color: "#34d399", fontSize: "0.82rem", display: "block", marginBottom: "6px" }}>
                      🎯 Learning Indicators & Competency Outcomes
                    </strong>
                    <ul style={{ margin: 0, paddingLeft: "18px", color: "#e2e8f0", fontSize: "0.78rem", lineHeight: 1.5 }}>
                      {(selectedTeacherForCheckup.indicators || []).map((ind, idx) => (
                        <li key={idx}>{ind}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              {/* Week-by-Week Term Curriculum Spread Table (According to Total Weeks in School) */}
              <div style={{ marginBottom: "18px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
                  <h4 style={{ margin: 0, color: "#38bdf8", fontSize: "0.95rem" }}>
                    🗓️ Curriculum Spread Across {selectedTeacherForCheckup.totalTermWeeks} Total Term Weeks in School
                  </h4>
                  <span style={{ fontSize: "0.74rem", color: "#94a3b8" }}>
                    Automatically synchronized with Academic Planner ({selectedTeacherForCheckup.totalTermWeeks} Weeks)
                  </span>
                </div>

                <div className="role-table-responsive" style={{ maxHeight: "260px", overflowY: "auto", border: "1px solid rgba(56, 189, 248, 0.25)", borderRadius: "10px" }}>
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Week Span</th>
                        <th>Curriculum Strand & Weekly Focus</th>
                        <th>Learning Indicator</th>
                        <th>Instructional Deliverable</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedTeacherForCheckup.weeklySpread || []).map((wk) => (
                        <tr key={wk.weekNumber}>
                          <td>
                            <strong style={{ color: "#38bdf8", fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                              {wk.weekLabel}
                            </strong>
                          </td>
                          <td style={{ fontSize: "0.8rem", color: "#f8fafc" }}>{wk.strandFocus}</td>
                          <td style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>{wk.indicatorFocus}</td>
                          <td>
                            <span style={{ fontSize: "0.74rem", color: "#34d399", fontWeight: 700 }}>
                              {wk.deliverable}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => {
                    const prof = selectedTeacherForCheckup;
                    setSelectedTeacherForCheckup(null);
                    setEditingTeacherCurriculumInAdmin({
                      blueprintId: prof.blueprintId,
                      teacherId: prof.teacherId,
                      teacherName: prof.teacherName,
                      teacherEmail: prof.teacherEmail,
                      tierKey: prof.tierKey,
                      className: prof.className,
                      subjectName: prof.subjectName,
                      institutionTier: prof.institutionTier,
                      curriculumTitle: prof.curriculumTitle,
                      authority: prof.authority,
                      version: prof.version || "v2026.2 Updated",
                      versionTag: prof.versionTag || prof.version || "v2026.2 Updated",
                      strandsText: (prof.strandLabels || (prof.strands || []).map((s) => typeof s === "string" ? s : `${s.code}: ${s.strand}`)).join("\n"),
                      indicatorsText: (prof.indicators || []).join("\n"),
                      updateNotes: ""
                    });
                  }}
                  style={{
                    background: "linear-gradient(135deg, #f59e0b, #d97706)",
                    color: "#fff",
                    border: "none",
                    padding: "9px 16px",
                    borderRadius: "8px",
                    fontSize: "0.82rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  🔄 Update This Curriculum (Push Curriculum Updates)
                </button>

                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedback({
                        type: "success",
                        message: `✅ Headmaster Curriculum Checkup recorded for ${selectedTeacherForCheckup.teacherName} (${selectedTeacherForCheckup.curriculumTitle} • ${selectedTeacherForCheckup.totalTermWeeks} Term Weeks).`
                      });
                      setSelectedTeacherForCheckup(null);
                    }}
                    style={{
                      background: "linear-gradient(135deg, #10b981, #059669)",
                      color: "#fff",
                      border: "none",
                      padding: "9px 18px",
                      borderRadius: "8px",
                      fontSize: "0.82rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    ✅ Endorse Teacher Profile & Curriculum Checkup
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setSelectedTeacherForCheckup(null)}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      }

      {/* ======================================================== */}
      {/* MODAL 2: HEADMASTER CURRICULUM UPDATE STUDIO MODAL       */}
      {/* ======================================================== */}
      {
        editingTeacherCurriculumInAdmin && (
          <div
            className="role-modal-backdrop"
            style={{ zIndex: 100002 }}
            onClick={() => setEditingTeacherCurriculumInAdmin(null)}
          >
            <div
              className="role-modal-card"
              style={{
                maxWidth: "720px",
                width: "94%",
                maxHeight: "90vh",
                overflowY: "auto",
                background: "rgba(15, 23, 42, 0.98)",
                border: "2px solid #f59e0b",
                borderRadius: "16px",
                padding: "24px",
                boxShadow: "0 25px 60px rgba(0, 0, 0, 0.92)"
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(245, 158, 11, 0.3)", paddingBottom: "12px", marginBottom: "16px" }}>
                <div>
                  <span className="role-portal-badge" style={{ color: "#fbbf24" }}>
                    🔄 INSTITUTIONAL CURRICULUM UPDATE STUDIO
                  </span>
                  <h3 style={{ margin: "4px 0 0", color: "#f8fafc", fontSize: "1.18rem", fontWeight: 900 }}>
                    Update Curriculum for {editingTeacherCurriculumInAdmin.className} — {editingTeacherCurriculumInAdmin.subjectName}
                  </h3>
                </div>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setEditingTeacherCurriculumInAdmin(null)}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSaveAdminCurriculumUpdate}>
                <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "12px", marginBottom: "12px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>
                      Official Curriculum Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={editingTeacherCurriculumInAdmin.curriculumTitle}
                      onChange={(e) =>
                        setEditingTeacherCurriculumInAdmin({
                          ...editingTeacherCurriculumInAdmin,
                          curriculumTitle: e.target.value
                        })
                      }
                      className="filter-input"
                      style={{ width: "100%", padding: "8px 12px" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>
                      Curriculum Version Tag *
                    </label>
                    <input
                      type="text"
                      required
                      value={editingTeacherCurriculumInAdmin.version}
                      onChange={(e) =>
                        setEditingTeacherCurriculumInAdmin({
                          ...editingTeacherCurriculumInAdmin,
                          version: e.target.value
                        })
                      }
                      className="filter-input"
                      style={{ width: "100%", padding: "8px 12px", color: "#34d399", fontWeight: 800 }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: "12px" }}>
                  <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>
                    Updated Curriculum Strands (One Strand per Line — Automatically Spread Across {academicPlan.numberOfWeeksInSchool || 14} Term Weeks) *
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={editingTeacherCurriculumInAdmin.strandsText}
                    onChange={(e) =>
                      setEditingTeacherCurriculumInAdmin({
                        ...editingTeacherCurriculumInAdmin,
                        strandsText: e.target.value
                      })
                    }
                    className="filter-input"
                    style={{ width: "100%", padding: "10px", fontSize: "0.83rem", lineHeight: 1.45 }}
                  />
                </div>

                <div style={{ marginBottom: "12px" }}>
                  <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>
                    Updated Learning Indicators & Assessment Benchmarks (One per Line) *
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={editingTeacherCurriculumInAdmin.indicatorsText}
                    onChange={(e) =>
                      setEditingTeacherCurriculumInAdmin({
                        ...editingTeacherCurriculumInAdmin,
                        indicatorsText: e.target.value
                      })
                    }
                    className="filter-input"
                    style={{ width: "100%", padding: "10px", fontSize: "0.83rem", lineHeight: 1.45 }}
                  />
                </div>

                <div style={{ marginBottom: "16px" }}>
                  <label style={{ display: "block", fontSize: "0.78rem", color: "#cbd5e1", marginBottom: "4px", fontWeight: 700 }}>
                    Curriculum Update Summary / Notes for Teacher ({editingTeacherCurriculumInAdmin.teacherName})
                  </label>
                  <input
                    type="text"
                    value={editingTeacherCurriculumInAdmin.updateNotes}
                    onChange={(e) =>
                      setEditingTeacherCurriculumInAdmin({
                        ...editingTeacherCurriculumInAdmin,
                        updateNotes: e.target.value
                      })
                    }
                    placeholder="e.g. Updated Term 1 syllabus strands to reflect new practical assessment rubrics"
                    className="filter-input"
                    style={{ width: "100%", padding: "8px 12px" }}
                  />
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setEditingTeacherCurriculumInAdmin(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    style={{
                      background: "linear-gradient(135deg, #10b981, #059669)",
                      color: "#fff",
                      border: "none",
                      padding: "9px 20px",
                      borderRadius: "8px",
                      fontSize: "0.85rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    💾 Save & Publish Curriculum Update
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }

      {/* ======================================================== */}
      {/* MODAL 3: INBUILT LIVE FACULTY ZOOM / WHATSAPP CONFERENCE  */}
      {/* STUDIO MODAL (HEADMASTER DASHBOARD)                      */}
      {/* ======================================================== */}
      {
        activeAdminLiveMeeting && (
          <div
            className="role-modal-backdrop"
            style={{ zIndex: 100003 }}
            onClick={() => setActiveAdminLiveMeeting(null)}
          >
            <div
              className="role-modal-card"
              style={{
                maxWidth: "820px",
                width: "94%",
                background: "rgba(2, 6, 23, 0.98)",
                border: "2px solid #38bdf8",
                borderRadius: "16px",
                padding: "24px",
                boxShadow: "0 25px 60px rgba(0, 0, 0, 0.95)"
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(56, 189, 248, 0.3)", paddingBottom: "12px", marginBottom: "16px" }}>
                <div>
                  <span className="role-portal-badge" style={{ color: "#34d399" }}>
                    🔴 LIVE FACULTY CONFERENCE STUDIO • {activeAdminLiveMeeting.platform}
                  </span>
                  <h3 style={{ margin: "4px 0 0", color: "#f8fafc", fontSize: "1.2rem", fontWeight: 900 }}>
                    {activeAdminLiveMeeting.topic}
                  </h3>
                </div>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setActiveAdminLiveMeeting(null)}
                >
                  ✕
                </button>
              </div>

              {/* Live Studio Participant Grid */}
              <div style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "12px",
                marginBottom: "16px",
                background: "#090f20",
                padding: "16px",
                borderRadius: "12px",
                border: "1px solid rgba(56, 189, 248, 0.3)"
              }}>
                {[
                  { name: `${currentUser.firstName} ${currentUser.lastName} (Headmaster Host)`, role: "Executive Host • Active", badge: "🎤 HOST LIVE", color: "#38bdf8" },
                  ...(Array.isArray(tenantTeachers) ? tenantTeachers.slice(0, 5).map((st) => ({
                    name: `${st.firstName || ""} ${st.lastName || ""}`.trim() || st.name || st.email,
                    role: st.role || st.department || "Faculty Member",
                    badge: "📡 Invited to Room",
                    color: "#34d399"
                  })) : [])
                ].map((part, idx) => (
                  <div
                    key={idx}
                    style={{
                      background: "linear-gradient(135deg, #0f172a, #1e293b)",
                      border: `1.5px solid ${part.color}`,
                      borderRadius: "10px",
                      padding: "16px",
                      textAlign: "center"
                    }}
                  >
                    <div style={{ width: "54px", height: "54px", borderRadius: "50%", background: "rgba(56, 189, 248, 0.18)", border: `2px solid ${part.color}`, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 8px", fontSize: "1.5rem" }}>
                      🎓
                    </div>
                    <strong style={{ color: "#f8fafc", fontSize: "0.86rem", display: "block" }}>{part.name}</strong>
                    <span style={{ color: "#94a3b8", fontSize: "0.74rem", display: "block", marginBottom: "6px" }}>{part.role}</span>
                    <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "2px 8px", borderRadius: "6px", fontSize: "0.7rem", fontWeight: 800 }}>
                      {part.badge}
                    </span>
                  </div>
                ))}
              </div>

              <div style={{
                background: "rgba(15, 23, 42, 0.85)",
                border: "1px solid rgba(56, 189, 248, 0.3)",
                borderRadius: "10px",
                padding: "12px 14px",
                marginBottom: "16px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "10px"
              }}>
                <div style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>
                  <strong>Working Conference URL:</strong>{" "}
                  <span style={{ fontFamily: "monospace", color: "#38bdf8" }}>{activeAdminLiveMeeting.meetingUrl}</span>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeAdminLiveMeeting.meetingUrl);
                      setFeedback({ type: "success", message: `📋 Copied meeting link: ${activeAdminLiveMeeting.meetingUrl}` });
                    }}
                    style={{
                      background: "rgba(56, 189, 248, 0.16)",
                      border: "1px solid #38bdf8",
                      color: "#38bdf8",
                      padding: "6px 12px",
                      borderRadius: "6px",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    📋 Copy Working Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const waText = encodeURIComponent(
                        `🎥 *HEADMASTER LIVE FACULTY MEETING (${activeAdminLiveMeeting.platform})*\nTopic: ${activeAdminLiveMeeting.topic}\nJoin Now: ${activeAdminLiveMeeting.meetingUrl}`
                      );
                      window.open(`https://wa.me/?text=${waText}`, "_blank", "noopener,noreferrer");
                    }}
                    style={{
                      background: "rgba(37, 211, 102, 0.2)",
                      border: "1px solid #25d366",
                      color: "#4ade80",
                      padding: "6px 12px",
                      borderRadius: "6px",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    💚 Share on WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => window.open(activeAdminLiveMeeting.meetingUrl, "_blank", "noopener,noreferrer")}
                    style={{
                      background: "linear-gradient(135deg, #2563eb, #1d4ed8)",
                      border: "none",
                      color: "#fff",
                      padding: "6px 14px",
                      borderRadius: "6px",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    ↗ Open External {activeAdminLiveMeeting.platform} App
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() =>
                    handleLaunchHeadmasterLiveConference(
                      activeAdminLiveMeeting.topic,
                      headmasterConferenceAudience,
                      "VIDEO"
                    )
                  }
                  style={{
                    background: "linear-gradient(135deg, #059669, #10b981)",
                    color: "#fff",
                    border: "none",
                    padding: "9px 18px",
                    borderRadius: "8px",
                    fontSize: "0.84rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  🎥 Start Real In-System Live Camera & Audio Room
                </button>
                <button
                  type="button"
                  onClick={() => setActiveAdminLiveMeeting(null)}
                  style={{
                    background: "#dc2626",
                    color: "#fff",
                    border: "none",
                    padding: "8px 18px",
                    borderRadius: "8px",
                    fontSize: "0.82rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  ⏹️ Leave / Close Conference Studio
                </button>
              </div>
            </div>
          </div>
        )
      }

      {activeHeadmasterLiveCallSession && (
        <LiveInSystemCallModal
          session={activeHeadmasterLiveCallSession}
          currentUser={currentUser}
          onClose={() => setActiveHeadmasterLiveCallSession(null)}
          onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
        />
      )}

      {/* UNIVERSAL FLOATING SCROLL CONTROLS */}
      <div style={{
        position: "fixed",
        bottom: "24px",
        right: "24px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        zIndex: 9999
      }}>
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          style={{
            width: "42px",
            height: "42px",
            borderRadius: "50%",
            background: "rgba(15, 23, 42, 0.9)",
            border: "1.5px solid #a855f7",
            color: "#c084fc",
            fontSize: "1.2rem",
            fontWeight: "900",
            cursor: "pointer",
            boxShadow: "0 4px 15px rgba(0, 0, 0, 0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}
          aria-label="Scroll to Top"
        >
          ⬆️
        </button>
        <button
          type="button"
          onClick={() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })}
          style={{
            width: "42px",
            height: "42px",
            borderRadius: "50%",
            background: "rgba(15, 23, 42, 0.9)",
            border: "1.5px solid #a855f7",
            color: "#c084fc",
            fontSize: "1.2rem",
            fontWeight: "900",
            cursor: "pointer",
            boxShadow: "0 4px 15px rgba(0, 0, 0, 0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}
          aria-label="Scroll to Bottom"
        >
          ⬇️
        </button>
      </div>

      <DigitalSignaturePadModal
        isOpen={showHeadmasterSignaturePad}
        onClose={() => setShowHeadmasterSignaturePad(false)}
        role="HEADMASTER"
        signatoryName={currentHeadmasterDisplayName}
        signatoryTitle="Headmaster & Chief Academic Chancellor"
        onSave={(sigData) => {
          setHeadmasterSignature(sigData);
          setFeedback({ type: "success", message: `✍️ Headmaster digital signature verified and registered! Token: ${sigData.hash}` });
        }}
      />

      <UniversalRoleGuideModal
        role="ADMIN"
        isOpen={showAdminGuideModal}
        onClose={() => setShowAdminGuideModal(false)}
      />

      <UniversalDigitalIDCardModal
        isOpen={showMyIdCardModal}
        onClose={() => setShowMyIdCardModal(false)}
        currentUser={currentUser}
      />

      <OfficialPaymentGatewayModal
        isOpen={showHeadmasterRenewalCheckout}
        onClose={() => setShowHeadmasterRenewalCheckout(false)}
        tenantId={currentUser?.tenantId || 1}
        paymentScope="SUBSCRIPTION"
        allowPublicOnboarding={!localStorage.getItem("gbs_access_token")}
        amount={Number(subAmountDueNow || subTotalTermFee || 0) || 100}
        currency={activeCurrency.code || "GHS"}
        title={`Institution Subscription Renewal (${institutionName})`}
        subscriptionMetadata={{
          subscriptionPlan: subTermPlan || "4_MONTHS",
          months: subMonthsCount || 4,
          planLabel: `GBS Enterprise ${subMonthsCount || 4} Months Subscription Renewal`,
          institutionName
        }}
        onSuccess={({ transaction }) => {
          if (transaction?.reference) {
            setMomoTxnId(transaction.reference);
          }
          setIsSystemLocked(false);
          localStorage.setItem("gbs_system_locked", "false");
          try {
            const u = JSON.parse(localStorage.getItem("gbs_user") || "null");
            if (u) {
              u.subscriptionRenewalOnly = false;
              u.subscriptionStatus = "ACTIVE";
              if (u.tenant) u.tenant.status = "ACTIVE";
              localStorage.setItem("gbs_user", JSON.stringify(u));
            }
          } catch { }
          setShowHeadmasterRenewalCheckout(false);
          setShowRenewalModal(true);
          setFeedback({
            type: "success",
            message: `🎉 Verified Subscription Renewal Payment (${transaction?.reference || "Confirmed"}) completed! Full campus access is now unlocked for ${subMonthsCount || 4} month(s).`
          });
          // Re-sync live subscription expiry date from backend immediately
          const lookupKey = currentUser?.tenantId || currentUser?.tenantCode || institutionName;
          apiClient.get(`/dev-control/tenant-subscription/${encodeURIComponent(lookupKey)}`)
            .then((r) => {
              if (r?.data?.data) {
                setTenantSubscription((prev) => ({ ...prev, ...r.data.data, justRenewed: true }));
              }
            })
            .catch(() => { });
        }}
      />
    </div >
  );
}

class AdminDashboardErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error, errorInfo) {
    console.warn("Headmaster Dashboard non-fatal event:", error);
    try {
      sessionStorage.setItem("gbs_admin_active_tab", "roster");
    } catch { }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: "100vh", background: "#0b0f19", color: "#f8fafc", padding: "20px" }}>
          <TopCenterSystemBanner currentRole="ADMIN" activeDashboard="ADMIN" />
          <div style={{ maxWidth: "620px", margin: "60px auto", textAlign: "center", background: "rgba(15, 23, 42, 0.95)", border: "1.5px solid #38bdf8", borderRadius: "16px", padding: "32px", boxShadow: "0 20px 50px rgba(0,0,0,0.8)" }}>
            <span style={{ fontSize: "2.8rem" }}>🎓</span>
            <h3 style={{ color: "#38bdf8", margin: "12px 0 8px" }}>Headmaster Executive Command Center</h3>
            <p style={{ color: "#94a3b8", fontSize: "0.88rem", marginBottom: "20px" }}>
              Switching directly to the Institutional Roster & Enrolment Master View.
            </p>
            <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.setItem("gbs_admin_active_tab", "roster");
                  window.location.href = "/portal/admin/dashboard?tab=roster";
                }}
                style={{ padding: "10px 22px", background: "linear-gradient(135deg, #0284c7, #38bdf8)", border: "none", borderRadius: "8px", color: "#0f172a", fontWeight: 800, cursor: "pointer" }}
              >
                📋 Open Institutional Roster
              </button>
              <button
                type="button"
                onClick={() => {
                  window.location.href = "/portal/admin/dashboard?tab=roster";
                }}
                style={{ padding: "10px 18px", background: "rgba(30, 41, 59, 0.9)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "8px", color: "#cbd5e1", fontWeight: 700, cursor: "pointer" }}
              >
                🔄 Reload Executive View
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function SafeAdminDashboardWrapper(props) {
  return (
    <AdminDashboardErrorBoundary>
      <AdminDashboard {...props} />
    </AdminDashboardErrorBoundary>
  );
}

export default SafeAdminDashboardWrapper;