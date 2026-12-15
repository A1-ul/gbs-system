import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";
import OfficialInstitutionalSeal from "../../../components/common/OfficialInstitutionalSeal";
import UniversalRoleGuideModal from "../../../components/common/UniversalRoleGuideModal";
import LiveCallLauncherAndReceiver from "../../../components/common/LiveCallLauncherAndReceiver";
import SchoolClinicHubPanel from "../../../components/common/SchoolClinicHubPanel";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../utils/schoolBranding";
import { isDemoSandboxMode, clearAuthStorage } from "../../../utils/tokenStorage";
import { useDashboardTabSync } from "../../../hooks/useDashboardTabSync";
import GBSDashboardBlueprintShell from "../../../components/common/GBSDashboardBlueprintShell";
import UniversalDigitalIDCardModal from "../../../components/common/UniversalDigitalIDCardModal";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../utils/currencyEngine";
import "../../portal/pages/dashboards/teacher/TeacherDashboard.css";

function readStoredAlumniUser() {
  try {
    const stored = JSON.parse(localStorage.getItem("gbs_user") || "null");
    if (stored && typeof stored === "object") return stored;
  } catch { }
  return { firstName: "Graduated", lastName: "Alumnus", email: "", role: "ALUMNI" };
}

const DEMO_SAMPLE_TRANSCRIPTS = [
  {
    yearName: "Year 1 (Level 100) — Foundation Academic Year",
    levelCode: "LEVEL_100",
    semesters: [
      {
        semesterName: "Semester 1",
        courses: [
          { code: "CS-101", title: "Introduction to Computer Systems & Architecture", credits: 3, score: 92, grade: "A+", gpa: 4.0, remarks: "Strong systems foundation" },
          { code: "MATH-101", title: "Calculus & Analytical Geometry I", credits: 4, score: 94, grade: "A+", gpa: 4.0, remarks: "Excellent analytical rigor" },
          { code: "ENG-101", title: "Academic Communication & Technical Writing", credits: 3, score: 88, grade: "A", gpa: 4.0, remarks: "Clear academic prose" }
        ],
        semesterGpa: 4.0,
        creditsEarned: 10
      }
    ]
  },
  {
    yearName: "Final Graduation Year — Honours Capstone",
    levelCode: "LEVEL_400",
    semesters: [
      {
        semesterName: "Final Semester",
        courses: [
          { code: "CAP-401", title: "Senior Capstone Research & Defense", credits: 6, score: 95, grade: "A+", gpa: 4.0, remarks: "Approved by Academic Board" },
          { code: "ETH-402", title: "Leadership, Ethics & Institutional Stewardship", credits: 3, score: 90, grade: "A+", gpa: 4.0, remarks: "Distinction" }
        ],
        semesterGpa: 4.0,
        creditsEarned: 9
      }
    ]
  }
];

export default function AlumniDashboard() {
  const navigate = useNavigate();
  const currentUserObj = useMemo(() => readStoredAlumniUser(), []);
  const isDemoMode = useMemo(() => isDemoSandboxMode(currentUserObj), [currentUserObj]);

  const [alumniNotice, setAlumniNotice] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [hydrating, setHydrating] = useState(false);
  const [showRoleGuide, setShowRoleGuide] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());

  const [reportSchoolName, setReportSchoolName] = useState(() => getActiveSchoolName(currentUserObj));
  const [customSchoolLogo, setCustomSchoolLogo] = useState(() => getActiveSchoolLogo());
  const { activeTab, setActiveTab } = useDashboardTabSync("CUMULATIVE_RECORDS", "gbs_alumni_active_tab");
  const [searchQuery, setSearchQuery] = useState("");

  // Live Hydrated Backend States
  const [alumniProfile, setAlumniProfile] = useState(() => {
    const fullName =
      currentUserObj.fullName ||
      `${currentUserObj.firstName || ""} ${currentUserObj.lastName || ""}`.trim() ||
      "Graduated Scholar";
    return {
      userId: currentUserObj.id || null,
      fullName,
      indexNumber: currentUserObj.indexNumber || "",
      graduationYear: String(currentUserObj.graduationYear || new Date().getFullYear()),
      completionBatch: currentUserObj.completionBatch || `Class of ${new Date().getFullYear()}`,
      degreeAwarded: currentUserObj.degreeAwarded || "Institutional Graduation Certification",
      classification: currentUserObj.classification || "Verified Graduate",
      cumulativeGpa: currentUserObj.cumulativeGpa ?? null,
      totalCreditsEarned: currentUserObj.totalCreditsEarned ?? null,
      currentRole: currentUserObj.currentRole || "Alumni Member",
      company: currentUserObj.company || "",
      city: currentUserObj.city || "",
      email: currentUserObj.email || "",
      phone: currentUserObj.phone || "",
      status: "VERIFIED GRADUATE",
      credentialSeal: ""
    };
  });
  const [institutionInfo, setInstitutionInfo] = useState({
    name: getActiveSchoolName(currentUserObj),
    headmasterName: "Office of the Headmaster / Registrar"
  });
  const [transcripts, setTranscripts] = useState(() => (isDemoMode ? DEMO_SAMPLE_TRANSCRIPTS : []));
  const [batches, setBatches] = useState([]);
  const [directory, setDirectory] = useState([]);
  const [transcriptRequests, setTranscriptRequests] = useState([]);
  const [connections, setConnections] = useState([]);
  const [endowmentGifts, setEndowmentGifts] = useState([]);
  const [savedMeetings, setSavedMeetings] = useState([]);

  // Filters & Forms
  const [selectedLevelFilter, setSelectedLevelFilter] = useState("ALL");
  const [selectedBatchYear, setSelectedBatchYear] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pendingCancelReunionId, setPendingCancelReunionId] = useState(null);

  // Transcript Request Modal
  const [showTranscriptReqModal, setShowTranscriptReqModal] = useState(false);
  const [transcriptReqForm, setTranscriptReqForm] = useState({
    recipientInstitution: "",
    recipientEmail: "",
    deliveryChannel: "OFFICIAL_DIGITAL_SEAL",
    purpose: "Graduate School / Employment Verification"
  });

  // Verification & Recovery Modal
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [showForgotCredential, setShowForgotCredential] = useState(false);
  const [verificationInput, setVerificationInput] = useState({ indexNumber: "", graduationYear: "" });
  const [verificationResult, setVerificationResult] = useState(null);
  const [recoveryQuery, setRecoveryQuery] = useState("");
  const [recoveryMatch, setRecoveryMatch] = useState(null);
  const [recoveryError, setRecoveryError] = useState(null);

  // Endowment Pledge Modal (auto-populated strictly from authenticated alumniProfile, ZERO fake person!)
  const [showDonateModal, setShowDonateModal] = useState(false);
  const [alumniPledgeForm, setAlumniPledgeForm] = useState({
    donorName: "",
    gradClass: "",
    contact: "",
    email: "",
    campaign: "STEM & Robotics Laboratory Expansion",
    pledgedAmount: "",
    redeemedAmount: "",
    paymentMethod: "MTN Mobile Money",
    notes: ""
  });

  // Schedule Reunion Modal (ZERO fake Zoom IDs/passcodes!)
  const [showScheduleMeetingModal, setShowScheduleMeetingModal] = useState(false);
  const [newMeeting, setNewMeeting] = useState({
    topic: "",
    meetingId: "",
    passcode: "",
    startTime: "",
    duration: 60,
    category: "BATCH_REUNION"
  });

  // Profile Edit State
  const [profileForm, setProfileForm] = useState({
    currentRole: "",
    company: "",
    city: "",
    graduationYear: "",
    completionBatch: "",
    phone: "",
    degreeAwarded: ""
  });

  const showNotice = useCallback((message, type = "success") => {
    setAlumniNotice({ message, type });
    if (typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
      window.showGBSOpenNotice(message, type, "ALUMNI PORTAL RESPONSE");
    }
  }, []);

  const handleChildFeedback = useCallback((arg1, arg2) => {
    if (arg1 && typeof arg1 === "object") {
      const txt = arg1.text || arg1.message || "Action completed.";
      const tp = arg1.type === "error" ? "error" : "success";
      showNotice(txt, tp);
      return;
    }
    showNotice(String(arg1 || "Action completed."), arg2 ? "error" : "success");
  }, [showNotice]);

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
    window.addEventListener("gbs_currency_changed", onCur);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCur);
    };
  }, []);

  useEffect(() => {
    const onVoiceTab = (e) => {
      const target = e?.detail?.tab || e?.detail?.tabId;
      if (target) {
        setActiveTab(target === "clinic" ? "MY_HEALTH" : target);
      }
    };
    window.addEventListener("gbs_open_dashboard_tab", onVoiceTab);
    window.addEventListener("gbs_guide_switch_tab", onVoiceTab);
    return () => {
      window.removeEventListener("gbs_open_dashboard_tab", onVoiceTab);
      window.removeEventListener("gbs_guide_switch_tab", onVoiceTab);
    };
  }, [setActiveTab]);

  useEffect(() => {
    const syncBranding = () => {
      setReportSchoolName(getActiveSchoolName(currentUserObj));
      setCustomSchoolLogo(getActiveSchoolLogo());
    };
    syncBranding();
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("gbs_custom_logo_updated", syncBranding);
    window.addEventListener("gbs_school_branding_updated", syncBranding);
    window.addEventListener("storage", syncBranding);
    return () => {
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("gbs_custom_logo_updated", syncBranding);
      window.removeEventListener("gbs_school_branding_updated", syncBranding);
      window.removeEventListener("storage", syncBranding);
    };
  }, [currentUserObj]);

  const handleAuthEvictionIf401 = useCallback((err) => {
    if (err?.response?.status === 401) {
      clearAuthStorage();
      navigate("/login/alumni", { replace: true });
      return true;
    }
    return false;
  }, [navigate]);

  const hydrateAlumniWorkspace = useCallback(async () => {
    setHydrating(true);
    setLoadError(null);
    const results = await Promise.allSettled([
      apiClient.get("/alumni/workspace"),
      apiClient.get("/finance/alumni-gifts"),
      apiClient.get("/meetings")
    ]);

    const [wsRes, giftsRes, mtgRes] = results;

    for (const r of results) {
      if (r.status === "rejected" && handleAuthEvictionIf401(r.reason)) {
        setHydrating(false);
        return;
      }
    }

    let workspaceReunions = [];
    if (wsRes.status === "fulfilled" && wsRes.value?.data?.data) {
      const ws = wsRes.value.data.data;
      if (ws.profile) {
        setAlumniProfile(ws.profile);
        setProfileForm({
          currentRole: ws.profile.currentRole || "",
          company: ws.profile.company || "",
          city: ws.profile.city || "",
          graduationYear: ws.profile.graduationYear || "",
          completionBatch: ws.profile.completionBatch || "",
          phone: ws.profile.phone || "",
          degreeAwarded: ws.profile.degreeAwarded || ""
        });
        setVerificationInput((prev) => ({
          indexNumber: prev.indexNumber || ws.profile.indexNumber || "",
          graduationYear: prev.graduationYear || ws.profile.graduationYear || ""
        }));
      }
      if (ws.institution) setInstitutionInfo(ws.institution);
      if (Array.isArray(ws.transcripts) && ws.transcripts.length > 0) {
        setTranscripts(ws.transcripts);
      } else if (!isDemoMode) {
        setTranscripts([]);
      }
      if (Array.isArray(ws.batches)) {
        setBatches(ws.batches);
        setSelectedBatchYear((prev) => prev || ws.batches[0]?.year || "");
      }
      if (Array.isArray(ws.directory)) setDirectory(ws.directory);
      if (Array.isArray(ws.transcriptRequests)) setTranscriptRequests(ws.transcriptRequests);
      if (Array.isArray(ws.connections)) setConnections(ws.connections);
      if (Array.isArray(ws.reunions)) workspaceReunions = ws.reunions;
    } else if (!isDemoMode) {
      setLoadError("Unable to load your live institutional Alumni Registry from the server. Please retry.");
    }

    if (giftsRes.status === "fulfilled") {
      const g = giftsRes.value?.data?.data?.gifts || giftsRes.value?.data?.data || [];
      if (Array.isArray(g)) setEndowmentGifts(g);
    }

    const meetingList =
      mtgRes.status === "fulfilled"
        ? (mtgRes.value?.data?.data?.meetings || mtgRes.value?.data?.data || [])
        : [];
    const mergedMeetings = [
      ...workspaceReunions.map((r) => ({ ...r, source: "ALUMNI_REUNION" })),
      ...(Array.isArray(meetingList) ? meetingList : [])
    ];
    setSavedMeetings(mergedMeetings);

    setHydrating(false);
  }, [handleAuthEvictionIf401, isDemoMode]);

  useEffect(() => {
    hydrateAlumniWorkspace();
  }, [hydrateAlumniWorkspace]);

  // Open Endowment Modal prefilled strictly with authenticated alumnus's own profile
  const openDonateModal = () => {
    setAlumniPledgeForm({
      donorName: alumniProfile.fullName || "",
      gradClass: alumniProfile.completionBatch || "",
      contact: alumniProfile.phone || "",
      email: alumniProfile.email || "",
      campaign: "STEM & Robotics Laboratory Expansion",
      pledgedAmount: "",
      redeemedAmount: "",
      paymentMethod: "MTN Mobile Money",
      notes: ""
    });
    setShowDonateModal(true);
  };

  // Real Backend Credential Verification
  const handleVerifyCredentials = async (e) => {
    e.preventDefault();
    if (!verificationInput.indexNumber.trim()) return;
    setSubmitting(true);
    setVerificationResult(null);
    try {
      const res = await apiClient.post("/alumni/verify-credential", {
        indexNumber: verificationInput.indexNumber.trim(),
        graduationYear: verificationInput.graduationYear ? String(verificationInput.graduationYear).trim() : undefined
      });
      setVerificationResult(res.data?.data || null);
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      setVerificationResult({
        status: "NOT_FOUND",
        message: err?.response?.data?.message || "No matching graduate record found in the institutional ledger."
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Real Backend Credential Recovery
  const handleRecoverCredential = async (e) => {
    e.preventDefault();
    if (!recoveryQuery.trim()) return;
    setSubmitting(true);
    setRecoveryError(null);
    setRecoveryMatch(null);
    try {
      const res = await apiClient.post("/alumni/recover-credential", {
        query: recoveryQuery.trim()
      });
      setRecoveryMatch(res.data?.data || null);
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      setRecoveryError(err?.response?.data?.message || "No registered alumnus matched that name or email.");
    } finally {
      setSubmitting(false);
    }
  };

  // Real Cross-Device Official Sealed Transcript Request
  const handleSubmitTranscriptRequest = async (e) => {
    e.preventDefault();
    if (!transcriptReqForm.recipientInstitution.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiClient.post("/alumni/transcript-requests", transcriptReqForm);
      showNotice(res.data?.message || "Official sealed transcript request submitted to the Registrar.", "success");
      setTranscriptReqForm({
        recipientInstitution: "",
        recipientEmail: "",
        deliveryChannel: "OFFICIAL_DIGITAL_SEAL",
        purpose: "Graduate School / Employment Verification"
      });
      setShowTranscriptReqModal(false);
      hydrateAlumniWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Failed to submit official transcript request.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Real Cross-Device Alumni Connection Request
  const handleConnectPeer = async (peer) => {
    if (!peer?.userId) return;
    setSubmitting(true);
    try {
      const res = await apiClient.post("/alumni/connections", {
        targetAlumniId: peer.userId,
        note: `Hello ${peer.fullName}, connecting via ${reportSchoolName} Alumni Network.`
      });
      showNotice(res.data?.message || `Connection request sent to ${peer.fullName}.`, "success");
      hydrateAlumniWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Could not send connection request.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Real Cross-Device Endowment Pledge (synced live with Accountant Dashboard!)
  const handleDonateEndowment = async (e) => {
    e.preventDefault();
    const pledged = Number(alumniPledgeForm.pledgedAmount);
    const redeemed = Number(alumniPledgeForm.redeemedAmount || 0);
    if (!Number.isFinite(pledged) || pledged <= 0) {
      showNotice("Please enter a valid positive pledge amount.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiClient.post("/finance/alumni-gifts", {
        donorName: alumniPledgeForm.donorName.trim() || alumniProfile.fullName,
        gradClass: alumniPledgeForm.gradClass.trim() || alumniProfile.completionBatch,
        contact: alumniPledgeForm.contact.trim(),
        email: alumniPledgeForm.email.trim() || alumniProfile.email,
        campaign: alumniPledgeForm.campaign,
        pledgedAmount: pledged,
        redeemedAmount: redeemed,
        paymentMethod: alumniPledgeForm.paymentMethod,
        notes: alumniPledgeForm.notes.trim(),
        currencyCode: activeCurrency.code
      });
      showNotice(
        res.data?.message ||
        `Endowment pledge of ${activeCurrency.symbol} ${pledged.toLocaleString()} recorded in the School Bursar Ledger.`,
        "success"
      );
      setShowDonateModal(false);
      hydrateAlumniWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Failed to record endowment pledge.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Real Cross-Device Alumni Profile Save
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiClient.patch("/alumni/profile", profileForm);
      showNotice(res.data?.message || "Alumni profile updated and synchronized.", "success");
      hydrateAlumniWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Failed to save alumni profile.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Respond to Incoming/Outgoing Peer Alumni Connection
  const handleRespondConnection = async (connectionId, status) => {
    if (!connectionId || !status) return;
    setSubmitting(true);
    try {
      const res = await apiClient.patch(`/alumni/connections/${connectionId}`, { status });
      showNotice(res.data?.message || `Connection updated to ${status}.`, "success");
      hydrateAlumniWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Could not update connection request.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Real Cross-Device Alumni Reunion Scheduling via /api/v1/alumni/reunions
  const handleScheduleMeeting = async (e) => {
    e.preventDefault();
    if (!newMeeting.topic.trim() || !newMeeting.startTime) return;
    setSubmitting(true);
    try {
      const res = await apiClient.post("/alumni/reunions", {
        topic: newMeeting.topic.trim(),
        startTime: newMeeting.startTime,
        durationMinutes: Number(newMeeting.duration) || 60,
        category: newMeeting.category
      });
      showNotice(
        res.data?.message || `Alumni session "${newMeeting.topic.trim()}" scheduled in the chapter calendar.`,
        "success"
      );
      setNewMeeting({ topic: "", meetingId: "", passcode: "", startTime: "", duration: 60, category: "BATCH_REUNION" });
      setShowScheduleMeetingModal(false);
      hydrateAlumniWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Unable to schedule alumni reunion session.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelReunion = async (reunionId) => {
    if (!reunionId) return;
    setSubmitting(true);
    try {
      const res = await apiClient.delete(`/alumni/reunions/${reunionId}`);
      showNotice(res.data?.message || "Alumni reunion session cancelled.", "success");
      setPendingCancelReunionId(null);
      hydrateAlumniWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Could not cancel reunion session.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout");
    } catch { }
    clearAuthStorage();
    try {
      sessionStorage.clear();
    } catch { }
    navigate("/login/alumni", { replace: true });
  };

  // Global Top Search Filtering
  const q = searchQuery.trim().toLowerCase();
  const filteredTranscripts = useMemo(() => {
    return transcripts
      .filter((yr) => selectedLevelFilter === "ALL" || yr.levelCode === selectedLevelFilter)
      .map((yr) => {
        if (!q) return yr;
        const matchedSemesters = (yr.semesters || [])
          .map((sem) => ({
            ...sem,
            courses: (sem.courses || []).filter((c) =>
              [c.code, c.title, c.grade, c.remarks].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))
            )
          }))
          .filter((sem) => sem.courses.length > 0);
        return { ...yr, semesters: matchedSemesters };
      })
      .filter((yr) => (yr.semesters || []).length > 0);
  }, [transcripts, selectedLevelFilter, q]);

  const filteredTranscriptRequests = useMemo(() => {
    if (!q) return transcriptRequests;
    return transcriptRequests.filter((r) =>
      [r.trackingCode, r.recipientInstitution, r.recipientEmail, r.deliveryChannel, r.status, r.purpose]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [transcriptRequests, q]);

  const filteredDirectory = useMemo(() => {
    if (!q) return directory;
    return directory.filter((m) =>
      [m.fullName, m.indexNumber, m.completionBatch, m.currentRole, m.company, m.city]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [directory, q]);

  const filteredGifts = useMemo(() => {
    if (!q) return endowmentGifts;
    return endowmentGifts.filter((g) =>
      [g.campaign, g.paymentMethod, g.fulfillmentStatus, g.status, g.notes, g.receiptRef, g.receiptNumber, g.gradClass]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [endowmentGifts, q]);

  const filteredMeetings = useMemo(() => {
    if (!q) return savedMeetings;
    return savedMeetings.filter((m) =>
      [m.topic, m.title, m.category, m.meetingId, m.roomCode, m.hostName]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [savedMeetings, q]);

  const totalPledged = useMemo(
    () => endowmentGifts.reduce((sum, g) => sum + Number(g.pledgedAmount ?? g.amount ?? 0), 0),
    [endowmentGifts]
  );

  const selectedBatch = useMemo(() => {
    return batches.find((b) => String(b.year) === String(selectedBatchYear)) || batches[0] || null;
  }, [batches, selectedBatchYear]);

  const connectedTargetIds = useMemo(() => {
    const s = new Set();
    for (const c of connections) {
      if (c.status === "DECLINED" || c.status === "CANCELLED") continue;
      if (c.targetAlumniId !== undefined && c.targetAlumniId !== null) s.add(String(c.targetAlumniId));
      if (c.requesterId !== undefined && c.requesterId !== null) s.add(String(c.requesterId));
    }
    return s;
  }, [connections]);

  const alumniMenuItems = [
    { id: "CUMULATIVE_RECORDS", label: "Academic Transcripts", icon: "📜", group: "Graduation & Academic Records", badge: transcriptRequests.length || null, description: "Permanent academic history & official sealed transcript requests" },
    { id: "CLEARANCE", label: "Graduation Seal & Verification", icon: "🎓", group: "Graduation & Academic Records", description: "Cryptographic graduate registry seal & credential verification" },
    { id: "COMPLETION_BATCHES", label: "Completion Batches", icon: "🏫", group: "Alumni Network & Reunions", badge: batches.length || null, description: "Verified graduating cohorts & alumni chapter leadership" },
    { id: "DIRECTORY", label: "Alumni Peer Directory", icon: "🤝", group: "Alumni Network & Reunions", badge: directory.length || null, description: "Privacy-safe fellow graduates & chapter connections" },
    { id: "ZOOM_REUNIONS", label: "Live Calls & Reunions", icon: "🎥", group: "Alumni Network & Reunions", badge: savedMeetings.length || null, description: "Live 30fps calls, mentorship & scheduled reunion sessions" },
    { id: "ENDOWMENT", label: "Endowment & Scholarship Giving", icon: "💝", group: "Giving, Profile & Health", badge: endowmentGifts.length || null, description: `Support student bursaries & campus laboratories (${activeCurrency.code})` },
    { id: "PROFILE", label: "My Alumni Profile", icon: "👤", group: "Giving, Profile & Health", description: "Update your career role, chapter & contact information" },
    { id: "MY_HEALTH", label: "Personal Clinic Archive", icon: "🏥", group: "Giving, Profile & Health", description: "Read-only personal health record archive" }
  ];

  const alumniKpis = [
    {
      label: "Graduation Batch",
      value: alumniProfile.completionBatch || `Class of ${alumniProfile.graduationYear}`,
      trend: alumniProfile.indexNumber || "Verified",
      icon: "🎓",
      onClick: () => setActiveTab("CLEARANCE")
    },
    {
      label: "Transcript Requests",
      value: `${transcriptRequests.length}`,
      trend: `${transcripts.length} Academic Years`,
      icon: "📜",
      onClick: () => setActiveTab("CUMULATIVE_RECORDS")
    },
    {
      label: "Alumni Directory",
      value: `${directory.length}`,
      trend: `${connections.length} Connections`,
      icon: "🤝",
      onClick: () => setActiveTab("DIRECTORY")
    },
    {
      label: `Endowment Giving (${activeCurrency.code})`,
      value: `${activeCurrency.symbol} ${totalPledged.toLocaleString()}`,
      trend: `${endowmentGifts.length} Gifts`,
      icon: "💝",
      onClick: () => setActiveTab("ENDOWMENT")
    }
  ];

  return (
    <div className="role-theme-alumni gbs-bp-light-surface">
      <GBSDashboardBlueprintShell
        role="ALUMNI"
        roleLabel="Graduated Alumni Portal"
        currentUser={currentUserObj}
        schoolNameOverride={reportSchoolName}
        schoolLogoOverride={customSchoolLogo}
        heroSubtitle={`Permanent Convocation Registry • Index: ${alumniProfile.indexNumber || "Assigned on Sync"} • ${alumniProfile.completionBatch} • ${reportSchoolName}`}
        kpis={alumniKpis}
        menuItems={alumniMenuItems}
        blueprintOverview={{
          analyticsTitle: `Alumni Network, Credentials & Giving Overview (${activeCurrency.code})`,
          primarySeriesLabel: "Live Alumni Activity",
          secondarySeriesLabel: "Cohort Baseline",
          analyticsSeries: [
            { label: "Directory", current: directory.length, baseline: Math.max(0, directory.length) },
            { label: "Connections", current: connections.length, baseline: connections.length },
            { label: "Transcripts", current: transcripts.length, baseline: transcripts.length },
            { label: "Requests", current: transcriptRequests.length, baseline: transcriptRequests.length },
            { label: "Endowment", current: endowmentGifts.length, baseline: endowmentGifts.length }
          ],
          quickActions: [
            { id: "alq_cl", label: "Verify ID", icon: "🎓", targetTab: "CLEARANCE" },
            { id: "alq_tr", label: "Transcripts", icon: "📜", targetTab: "CUMULATIVE_RECORDS" },
            { id: "alq_dr", label: "Directory", icon: "🤝", targetTab: "DIRECTORY" },
            { id: "alq_en", label: "Endowment", icon: "💝", targetTab: "ENDOWMENT" },
            { id: "alq_pr", label: "My Profile", icon: "👤", targetTab: "PROFILE" },
            { id: "alq_hl", label: "My Health", icon: "🏥", targetTab: "MY_HEALTH" }
          ],
          activitiesViewAllTab: "CUMULATIVE_RECORDS",
          recentActivities: [
            ...(transcriptRequests.slice(0, 2).map((tr, i) => ({
              id: tr.id || `altr_${i}`,
              icon: "📜",
              tone: "blue",
              text: `Transcript Request: ${tr.recipientInstitution || tr.destination || tr.purpose || "Official Sealed Copy"} (${tr.status || "SUBMITTED_TO_REGISTRAR"})`,
              time: (tr.createdAt || tr.requestedAt) ? new Date(tr.createdAt || tr.requestedAt).toLocaleDateString() : "Sealed",
              targetTab: "CUMULATIVE_RECORDS"
            }))),
            ...(endowmentGifts.slice(0, 2).map((g, i) => ({
              id: g.id || `alg_${i}`,
              icon: "💝",
              tone: "green",
              text: `Endowment Pledge: ${activeCurrency.symbol} ${Number(g.pledgedAmount ?? g.amount ?? 0).toLocaleString()} (${g.campaign || g.purpose || "General Endowment"})`,
              time: g.fulfillmentStatus || g.status || "PLEDGED",
              targetTab: "ENDOWMENT"
            }))),
            ...(transcriptRequests.length === 0 && endowmentGifts.length === 0
              ? [{ id: "al_sync", icon: "🎓", tone: "green", text: `Convocation Registry Verified (${alumniProfile.completionBatch || `Class of ${alumniProfile.graduationYear}`})`, time: "SHA-256", targetTab: "CLEARANCE" }]
              : [])
          ].slice(0, 5),
          calendarViewAllTab: "ZOOM_REUNIONS",
          calendarItems: [
            { id: "alc1", time: `Class of ${alumniProfile.graduationYear}`, title: `${directory.length} Registered Peer(s) in Alumni Directory`, dotColor: "#2563EB", targetTab: "DIRECTORY" },
            { id: "alc2", time: "Official Records", title: `${transcriptRequests.length} Sealed Transcript Request(s)`, dotColor: "#DC2626", targetTab: "CUMULATIVE_RECORDS" },
            { id: "alc3", time: "Giving Impact", title: `Endowment Total: ${activeCurrency.symbol} ${totalPledged.toLocaleString()} (${endowmentGifts.length} pledge(s))`, dotColor: "#D97706", targetTab: "ENDOWMENT" }
          ],
          notificationsViewAllTab: "CUMULATIVE_RECORDS",
          notificationBadgeCount: transcriptRequests.length + connections.length,
          notifications: [
            { id: "aln1", tone: "green", icon: "✓", title: `Credential Seal Ready (${alumniProfile.indexNumber || "Verified Alumni"})`, subtitle: "Verify or recover official SHA-256 credentials anytime", targetTab: "CLEARANCE" },
            { id: "aln2", tone: "blue", icon: "i", title: `${connections.length} Peer Connection(s) Active`, subtitle: `${directory.length} fellow alumni in privacy-safe directory`, targetTab: "DIRECTORY" },
            { id: "aln3", tone: "gold", icon: "✓", title: `${endowmentGifts.length} Endowment Gift(s) Synced With Accountant`, subtitle: `Total pledged: ${activeCurrency.symbol} ${totalPledged.toLocaleString()}`, targetTab: "ENDOWMENT" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search transcripts, fellow alumni, batches, reunions, or endowment pledges..."
        notificationCount={transcriptRequests.length + connections.length}
        onNotificationsClick={() => setActiveTab("CUMULATIVE_RECORDS")}
        onMessagesClick={() => setActiveTab("ZOOM_REUNIONS")}
        onOpenOperatingGuide={() => setShowRoleGuide(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={handleLogout}
        testId="alumni-blueprint-dashboard"
        extraTopActions={
          <button
            type="button"
            className="gbs-bp-util-btn gold"
            onClick={() => {
              setVerificationResult(null);
              setShowForgotCredential(false);
              setShowVerificationModal(true);
            }}
          >
            🔍 Verify Credential
          </button>
        }
        topNoticeBanner={
          <LiveCallLauncherAndReceiver
            variant="GLOBAL_RECEIVER"
            userRole="ALUMNI"
            currentUser={currentUserObj}
            onFeedback={handleChildFeedback}
          />
        }
      >
        <main className="role-main" style={{ padding: 0, maxWidth: "100%" }}>
          {q && (
            <div
              role="region"
              aria-label="Global Alumni Search Results"
              style={{
                padding: "12px 16px",
                borderRadius: "12px",
                marginBottom: "14px",
                background: "#fffbeb",
                border: "1.5px solid #d4af37",
                color: "#1f2937",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                flexWrap: "wrap"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <strong style={{ color: "#4a0404" }}>🔍 Matches for &ldquo;{searchQuery.trim()}&rdquo;:</strong>
                <button type="button" className="gbs-bp-btn-outline" style={{ padding: "4px 10px", minHeight: "30px" }} onClick={() => setActiveTab("CUMULATIVE_RECORDS")}>
                  📜 Transcripts ({filteredTranscripts.length}) &amp; Requests ({filteredTranscriptRequests.length})
                </button>
                <button type="button" className="gbs-bp-btn-outline" style={{ padding: "4px 10px", minHeight: "30px" }} onClick={() => setActiveTab("DIRECTORY")}>
                  🤝 Peers ({filteredDirectory.length})
                </button>
                <button type="button" className="gbs-bp-btn-outline" style={{ padding: "4px 10px", minHeight: "30px" }} onClick={() => setActiveTab("ZOOM_REUNIONS")}>
                  🎥 Reunions ({filteredMeetings.length})
                </button>
                <button type="button" className="gbs-bp-btn-outline" style={{ padding: "4px 10px", minHeight: "30px" }} onClick={() => setActiveTab("ENDOWMENT")}>
                  💝 Pledges ({filteredGifts.length})
                </button>
              </div>
              <button
                type="button"
                className="gbs-bp-btn-outline"
                style={{ padding: "4px 10px", minHeight: "30px" }}
                onClick={() => setSearchQuery("")}
              >
                ✕ Clear Search
              </button>
            </div>
          )}
          {loadError && (
            <div
              role="alert"
              style={{
                padding: "12px 16px",
                borderRadius: "10px",
                marginBottom: "14px",
                background: "#fef2f2",
                border: "1.5px solid #dc2626",
                color: "#991b1b",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                flexWrap: "wrap",
                fontWeight: 700
              }}
            >
              <span>⚠️ {loadError}</span>
              <button
                type="button"
                className="gbs-bp-btn-primary"
                onClick={hydrateAlumniWorkspace}
                disabled={hydrating}
              >
                {hydrating ? "Retrying..." : "Retry Sync"}
              </button>
            </div>
          )}

          {alumniNotice && (
            <div
              role="status"
              style={{
                padding: "12px 18px",
                borderRadius: "10px",
                marginBottom: "14px",
                background: alumniNotice.type === "error" ? "#fee2e2" : "#dcfce7",
                border: `1.5px solid ${alumniNotice.type === "error" ? "#b91c1c" : "#15803d"}`,
                color: alumniNotice.type === "error" ? "#7f1d1d" : "#14532d",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px"
              }}
            >
              <span>{alumniNotice.type === "error" ? "⚠️" : "✅"} {alumniNotice.message}</span>
              <button
                type="button"
                onClick={() => setAlumniNotice(null)}
                style={{ background: "none", border: "none", color: "inherit", fontWeight: 900, cursor: "pointer" }}
                aria-label="Dismiss alert"
              >
                ✕
              </button>
            </div>
          )}

          {/* TAB 1: ACADEMIC TRANSCRIPTS & OFFICIAL REQUESTS */}
          {activeTab === "CUMULATIVE_RECORDS" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📜</span> PERMANENT ACADEMIC TRANSCRIPT &amp; REQUESTS</h2>
                  <p>Official cumulative records and Registrar-sealed transcript dispatch requests</p>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="gbs-bp-btn-primary"
                    onClick={() => setShowTranscriptReqModal(true)}
                  >
                    📨 Request Official Sealed Transcript
                  </button>
                  <button
                    type="button"
                    className="gbs-bp-btn-outline"
                    onClick={() => window.print()}
                  >
                    🖨️ Print Official Record
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", marginBottom: "16px" }}>
                <label htmlFor="alumni-level-filter" style={{ fontWeight: 700 }}>Academic Level Filter:</label>
                <select
                  id="alumni-level-filter"
                  value={selectedLevelFilter}
                  onChange={(e) => setSelectedLevelFilter(e.target.value)}
                >
                  <option value="ALL">All Academic Years</option>
                  {transcripts.map((yr) => (
                    <option key={yr.levelCode} value={yr.levelCode}>
                      {yr.yearName}
                    </option>
                  ))}
                </select>
                {alumniProfile.cumulativeGpa !== null && (
                  <span className="gbs-bp-badge gold">
                    Cumulative GPA: {Number(alumniProfile.cumulativeGpa).toFixed(2)}
                  </span>
                )}
                {alumniProfile.totalCreditsEarned !== null && (
                  <span className="gbs-bp-badge maroon">
                    Total Credits: {alumniProfile.totalCreditsEarned}
                  </span>
                )}
              </div>

              {filteredTranscripts.length === 0 ? (
                <div
                  style={{
                    padding: "20px",
                    borderRadius: "12px",
                    background: "#faf6f0",
                    border: "1.5px solid #e5d8b8",
                    marginBottom: "20px"
                  }}
                >
                  <h4 style={{ margin: "0 0 6px" }}>No Archived Course Rows Yet for Your Account</h4>
                  <p style={{ margin: 0 }}>
                    Your school registrar has not yet uploaded semester course rows to your live alumni transcript archive.
                    You can submit an official sealed transcript request above so the Registrar dispatches your certified record directly.
                  </p>
                </div>
              ) : (
                filteredTranscripts.map((yr) => (
                  <div key={yr.levelCode || yr.yearName} style={{ marginBottom: "20px" }}>
                    <h3 style={{ margin: "0 0 8px" }}>{yr.yearName}</h3>
                    {(yr.semesters || []).map((sem, sIdx) => (
                      <div key={sIdx} style={{ marginBottom: "14px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px", flexWrap: "wrap", gap: "8px" }}>
                          <strong>{sem.semesterName}</strong>
                          <span className="gbs-bp-badge approved">
                            GPA: {Number(sem.semesterGpa || 0).toFixed(2)} • Credits: {sem.creditsEarned || 0}
                          </span>
                        </div>
                        <div className="gbs-bp-table-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Course Code</th>
                                <th>Course Title</th>
                                <th>Credits</th>
                                <th>Score</th>
                                <th>Grade</th>
                                <th>Remarks</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(sem.courses || []).map((c, cIdx) => (
                                <tr key={`${c.code}-${cIdx}`}>
                                  <td><strong className="bp-mono">{c.code}</strong></td>
                                  <td><strong>{c.title}</strong></td>
                                  <td>{c.credits}</td>
                                  <td>{c.score}%</td>
                                  <td><span className="gbs-bp-badge approved">{c.grade}</span></td>
                                  <td>{c.remarks}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                ))
              )}

              <h3 style={{ margin: "12px 0 10px" }}>Official Sealed Transcript Requests ({filteredTranscriptRequests.length})</h3>
              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tracking Code</th>
                      <th>Recipient Institution / Employer</th>
                      <th>Delivery Channel</th>
                      <th>Cryptographic Seal</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTranscriptRequests.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: "center", padding: "1.25rem" }}>
                          {q ? `No transcript requests match "${searchQuery}".` : "No official transcript requests submitted yet."}
                        </td>
                      </tr>
                    ) : (
                      filteredTranscriptRequests.map((r) => (
                        <tr key={r.id || r.trackingCode}>
                          <td><strong className="bp-mono">{r.trackingCode}</strong></td>
                          <td>
                            <strong>{r.recipientInstitution}</strong>
                            {r.recipientEmail && <div style={{ fontSize: "0.86rem" }}>{r.recipientEmail}</div>}
                          </td>
                          <td>{r.deliveryChannel}</td>
                          <td><span className="bp-mono">{r.verificationDigest}</span></td>
                          <td>
                            <span className={`gbs-bp-badge ${r.status === "DISPATCHED" || r.status === "VERIFIED_SEALED" ? "approved" : r.status === "REJECTED" ? "rejected" : "pending"}`}>
                              {r.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: GRADUATION SEAL & VERIFICATION */}
          {activeTab === "CLEARANCE" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🎓</span> OFFICIAL CONVOCATION SEAL &amp; VERIFICATION</h2>
                  <p>Cryptographically signed institutional registry details for employers and universities</p>
                </div>
                <button
                  type="button"
                  className="gbs-bp-btn-primary"
                  onClick={() => {
                    setVerificationResult(null);
                    setShowForgotCredential(false);
                    setShowVerificationModal(true);
                  }}
                >
                  🔍 Verify Any Graduate Index
                </button>
              </div>

              <div className="gbs-bp-grid-2">
                <div className="gbs-bp-card">
                  <div className="gbs-bp-card-header">
                    <h3 className="gbs-bp-card-title">Graduate Identity &amp; Award</h3>
                  </div>
                  <div className="gbs-bp-card-body">
                    <p><strong>Graduate Name:</strong> {alumniProfile.fullName}</p>
                    <p><strong>Official Index Number:</strong> <span className="bp-mono">{alumniProfile.indexNumber}</span></p>
                    <p><strong>Institution:</strong> {institutionInfo.name || reportSchoolName}</p>
                    <p><strong>Cohort / Batch:</strong> {alumniProfile.completionBatch}</p>
                    <p><strong>Qualification Awarded:</strong> {alumniProfile.degreeAwarded}</p>
                    <p><strong>Registry Status:</strong> <span className="gbs-bp-badge approved">{alumniProfile.status}</span></p>
                    <p><strong>Authorized Signatory:</strong> {institutionInfo.headmasterName}</p>
                  </div>
                </div>

                <div className="gbs-bp-card">
                  <div className="gbs-bp-card-header">
                    <h3 className="gbs-bp-card-title">SHA-256 Institutional Verification Seal</h3>
                  </div>
                  <div className="gbs-bp-card-body" style={{ textAlign: "center" }}>
                    <OfficialInstitutionalSeal
                      schoolName={institutionInfo.name || reportSchoolName}
                      logoUrl={customSchoolLogo}
                    />
                    <div
                      className="bp-mono"
                      style={{
                        marginTop: "12px",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        background: "#faf6f0",
                        border: "1px solid #d5c7a9",
                        fontWeight: 700,
                        wordBreak: "break-all"
                      }}
                    >
                      {alumniProfile.credentialSeal || "Synchronizing cryptographic digest..."}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: COMPLETION BATCHES */}
          {activeTab === "COMPLETION_BATCHES" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🏫</span> GRADUATING COMPLETION BATCHES</h2>
                  <p>Real cohort rosters registered in {reportSchoolName}</p>
                </div>
                {batches.length > 0 && (
                  <select
                    value={selectedBatchYear}
                    onChange={(e) => setSelectedBatchYear(e.target.value)}
                    aria-label="Select graduation cohort year"
                  >
                    {batches.map((b) => (
                      <option key={b.year} value={b.year}>
                        Class of {b.year} ({b.totalGraduates} Graduates)
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {!selectedBatch ? (
                <p>No graduation cohorts have been published yet for this institution.</p>
              ) : (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px", marginBottom: "16px" }}>
                    <div className="gbs-bp-card" style={{ padding: "14px" }}>
                      <div style={{ fontWeight: 700, color: "#4a0404" }}>COHORT</div>
                      <strong style={{ fontSize: "1.2rem" }}>{selectedBatch.label}</strong>
                    </div>
                    <div className="gbs-bp-card" style={{ padding: "14px" }}>
                      <div style={{ fontWeight: 700, color: "#4a0404" }}>REGISTERED GRADUATES</div>
                      <strong style={{ fontSize: "1.2rem" }}>{selectedBatch.totalGraduates}</strong>
                    </div>
                    <div className="gbs-bp-card" style={{ padding: "14px" }}>
                      <div style={{ fontWeight: 700, color: "#4a0404" }}>COHORT REPRESENTATIVE</div>
                      <strong style={{ fontSize: "1.2rem" }}>{selectedBatch.representative}</strong>
                    </div>
                  </div>

                  <div className="gbs-bp-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Index #</th>
                          <th>Graduate Name</th>
                          <th>Current Role</th>
                          <th>Organization</th>
                          <th>Location</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(selectedBatch.members || []).map((m) => (
                          <tr key={m.userId || m.indexNumber}>
                            <td><strong className="bp-mono">{m.indexNumber}</strong></td>
                            <td><strong>{m.fullName}</strong></td>
                            <td>{m.currentRole || "Alumni Member"}</td>
                            <td>{m.company || "—"}</td>
                            <td>{m.city || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 4: ALUMNI PEER DIRECTORY */}
          {activeTab === "DIRECTORY" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🤝</span> ALUMNI PEER DIRECTORY &amp; CONNECTIONS</h2>
                  <p>Connect securely with verified classmates (private phone numbers are shielded by default)</p>
                </div>
              </div>

              <div className="gbs-bp-table-wrap" style={{ marginBottom: "20px" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Alumnus Name</th>
                      <th>Cohort</th>
                      <th>Professional Role</th>
                      <th>Organization / City</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDirectory.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: "center", padding: "1.25rem" }}>
                          {q ? `No alumni match "${searchQuery}".` : "No fellow alumni registered in this campus directory yet."}
                        </td>
                      </tr>
                    ) : (
                      filteredDirectory.map((peer) => {
                        const alreadyConnected = connectedTargetIds.has(String(peer.userId));
                        return (
                          <tr key={peer.userId || peer.indexNumber}>
                            <td>
                              <strong>{peer.fullName}</strong>
                              <div className="bp-mono" style={{ fontSize: "0.84rem" }}>{peer.indexNumber}</div>
                            </td>
                            <td>{peer.completionBatch}</td>
                            <td>{peer.currentRole || "Alumni Member"}</td>
                            <td>{[peer.company, peer.city].filter(Boolean).join(" • ") || "—"}</td>
                            <td>
                              {peer.isSelf ? (
                                <span className="gbs-bp-badge gold">Your Profile</span>
                              ) : alreadyConnected ? (
                                <span className="gbs-bp-badge approved">✓ Connected / Pending</span>
                              ) : (
                                <button
                                  type="button"
                                  className="gbs-bp-btn-primary"
                                  style={{ padding: "6px 12px", minHeight: "34px" }}
                                  disabled={submitting}
                                  onClick={() => handleConnectPeer(peer)}
                                >
                                  🤝 Connect
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <h3 style={{ margin: "0 0 10px" }}>My Chapter Connections ({connections.length})</h3>
              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>From</th>
                      <th>To</th>
                      <th>Batch</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {connections.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: "center", padding: "1.25rem" }}>
                          No chapter connection requests sent yet.
                        </td>
                      </tr>
                    ) : (
                      connections.map((c) => {
                        const myIdStr = String(alumniProfile.userId ?? currentUserObj.id ?? "");
                        const isIncoming = String(c.targetAlumniId) === myIdStr;
                        const isOutgoing = String(c.requesterId) === myIdStr;
                        return (
                          <tr key={c.id}>
                            <td><strong>{c.requesterName}</strong></td>
                            <td><strong>{c.targetName}</strong></td>
                            <td>{c.targetBatch || "—"}</td>
                            <td>
                              <span className={`gbs-bp-badge ${c.status === "ACCEPTED" ? "approved" : c.status === "DECLINED" || c.status === "CANCELLED" ? "rejected" : "pending"}`}>
                                {c.status}
                              </span>
                            </td>
                            <td>
                              {c.status === "PENDING" && isIncoming ? (
                                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                  <button
                                    type="button"
                                    className="gbs-bp-btn-primary"
                                    style={{ padding: "4px 10px", minHeight: "30px" }}
                                    disabled={submitting}
                                    onClick={() => handleRespondConnection(c.id, "ACCEPTED")}
                                  >
                                    ✓ Accept
                                  </button>
                                  <button
                                    type="button"
                                    className="gbs-bp-btn-outline"
                                    style={{ padding: "4px 10px", minHeight: "30px" }}
                                    disabled={submitting}
                                    onClick={() => handleRespondConnection(c.id, "DECLINED")}
                                  >
                                    Decline
                                  </button>
                                </div>
                              ) : c.status === "PENDING" && isOutgoing ? (
                                <button
                                  type="button"
                                  className="gbs-bp-btn-outline"
                                  style={{ padding: "4px 10px", minHeight: "30px" }}
                                  disabled={submitting}
                                  onClick={() => handleRespondConnection(c.id, "CANCELLED")}
                                >
                                  Withdraw
                                </button>
                              ) : (
                                <span style={{ color: "#64748b", fontSize: "0.86rem" }}>—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: LIVE CALLS & REUNIONS */}
          {activeTab === "ZOOM_REUNIONS" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🎥</span> LIVE ALUMNI CALLS &amp; CHAPTER REUNIONS</h2>
                  <p>Host live mentorship calls and coordinate scheduled batch reunions</p>
                </div>
                <button
                  type="button"
                  className="gbs-bp-btn-primary"
                  onClick={() => setShowScheduleMeetingModal(true)}
                >
                  ➕ Schedule Reunion Session
                </button>
              </div>

              <div style={{ marginBottom: "20px" }}>
                <LiveCallLauncherAndReceiver
                  variant="FULL_STUDIO"
                  userRole="ALUMNI"
                  currentUser={currentUserObj}
                  onFeedback={handleChildFeedback}
                />
              </div>

              <h3 style={{ margin: "0 0 10px" }}>Scheduled Campus &amp; Alumni Reunions ({filteredMeetings.length})</h3>
              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Session Topic</th>
                      <th>Category</th>
                      <th>Start Time</th>
                      <th>Meeting Code</th>
                      <th>Host / Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMeetings.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: "center", padding: "1.25rem" }}>
                          {q ? `No reunion sessions match "${searchQuery}".` : "No upcoming alumni reunion meetings scheduled yet."}
                        </td>
                      </tr>
                    ) : (
                      filteredMeetings.map((m, idx) => {
                        const myIdStr = String(alumniProfile.userId ?? currentUserObj.id ?? "");
                        const canCancel = m.source === "ALUMNI_REUNION" && String(m.hostUserId) === myIdStr;
                        return (
                          <tr key={m.id || idx}>
                            <td><strong>{m.topic || m.title}</strong></td>
                            <td>{m.category || m.meetingType || "BATCH_REUNION"}</td>
                            <td>{m.startTime ? new Date(m.startTime).toLocaleString() : "TBD"}</td>
                            <td><span className="bp-mono">{m.roomCode || m.meetingId || "In-App Studio"}</span></td>
                            <td>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                <span>{m.hostName || (m.host ? `${m.host.firstName || ""} ${m.host.lastName || ""}`.trim() : "Alumni Host")}</span>
                                {canCancel && (
                                  pendingCancelReunionId === m.id ? (
                                    <>
                                      <button
                                        type="button"
                                        className="gbs-bp-btn-primary"
                                        style={{ padding: "4px 8px", minHeight: "28px" }}
                                        disabled={submitting}
                                        onClick={() => handleCancelReunion(m.id)}
                                      >
                                        Confirm Cancel
                                      </button>
                                      <button
                                        type="button"
                                        className="gbs-bp-btn-outline"
                                        style={{ padding: "4px 8px", minHeight: "28px" }}
                                        onClick={() => setPendingCancelReunionId(null)}
                                      >
                                        Keep
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className="gbs-bp-btn-outline"
                                      style={{ padding: "4px 8px", minHeight: "28px" }}
                                      onClick={() => setPendingCancelReunionId(m.id)}
                                    >
                                      Cancel
                                    </button>
                                  )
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
          )}

          {/* TAB 6: ENDOWMENT & SCHOLARSHIP GIVING */}
          {activeTab === "ENDOWMENT" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>💝</span> ALUMNI ENDOWMENT &amp; SCHOLARSHIP LEDGER</h2>
                  <p>Pledges and gifts committed directly to the School Bursar Ledger ({activeCurrency.code} {activeCurrency.symbol})</p>
                </div>
                <button
                  type="button"
                  className="gbs-bp-btn-primary"
                  onClick={openDonateModal}
                >
                  💝 Make Scholarship Pledge
                </button>
              </div>

              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Campaign / Purpose</th>
                      <th>Pledged ({activeCurrency.code})</th>
                      <th>Redeemed ({activeCurrency.code})</th>
                      <th>Payment Channel</th>
                      <th>Status</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGifts.length === 0 ? (
                      <tr>
                        <td colSpan="6" style={{ textAlign: "center", padding: "1.5rem" }}>
                          You have not logged an endowment pledge yet. Click &ldquo;Make Scholarship Pledge&rdquo; to support your alma mater.
                        </td>
                      </tr>
                    ) : (
                      filteredGifts.map((g, idx) => {
                        const giftStatus = String(g.fulfillmentStatus || g.status || "PLEDGED").toUpperCase();
                        const badgeCls =
                          giftStatus.includes("PAID") || giftStatus === "FULFILLED"
                            ? "approved"
                            : giftStatus === "CANCELLED"
                              ? "rejected"
                              : "pending";
                        return (
                          <tr key={g.id || idx}>
                            <td>
                              <strong>{g.campaign || "General Endowment"}</strong>
                              {g.receiptRef && <div className="bp-mono" style={{ fontSize: "0.82rem", color: "#4a0404" }}>{g.receiptRef}</div>}
                              {g.notes && <div style={{ fontSize: "0.86rem" }}>{g.notes}</div>}
                            </td>
                            <td><strong>{activeCurrency.symbol} {Number(g.pledgedAmount ?? g.amount ?? 0).toLocaleString()}</strong></td>
                            <td>{activeCurrency.symbol} {Number(g.redeemedAmount ?? 0).toLocaleString()}</td>
                            <td>{g.paymentMethod || "Mobile Money"}</td>
                            <td>
                              <span className={`gbs-bp-badge ${badgeCls}`}>
                                {giftStatus}
                              </span>
                              <div style={{ fontSize: "0.78rem", marginTop: "4px", color: g.bursarVerified ? "#15803d" : "#92400e", fontWeight: 600 }}>
                                {g.bursarVerified ? "✓ Bursar Verified" : "⏳ Pending Bursar Verification"}
                              </div>
                            </td>
                            <td>{g.createdAt ? new Date(g.createdAt).toLocaleDateString() : "Recorded"}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 7: MY ALUMNI PROFILE */}
          {activeTab === "PROFILE" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>👤</span> MY ALUMNI PROFILE &amp; CHAPTER SETTINGS</h2>
                  <p>Synchronized across devices in your school&apos;s official Alumni Registry</p>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} style={{ maxWidth: "760px" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px", marginBottom: "14px" }}>
                  <div>
                    <label htmlFor="al-prof-role" style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Current Profession / Role</label>
                    <input
                      id="al-prof-role"
                      type="text"
                      value={profileForm.currentRole}
                      onChange={(e) => setProfileForm({ ...profileForm, currentRole: e.target.value })}
                      placeholder="e.g. Civil Engineer, Educator, Physician"
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div>
                    <label htmlFor="al-prof-company" style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Organization / Employer</label>
                    <input
                      id="al-prof-company"
                      type="text"
                      value={profileForm.company}
                      onChange={(e) => setProfileForm({ ...profileForm, company: e.target.value })}
                      placeholder="e.g. Accra Teaching Hospital"
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div>
                    <label htmlFor="al-prof-city" style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>City / Alumni Chapter</label>
                    <input
                      id="al-prof-city"
                      type="text"
                      value={profileForm.city}
                      onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                      placeholder="e.g. Accra, Kumasi, London"
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div>
                    <label htmlFor="al-prof-year" style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Graduation Year</label>
                    <input
                      id="al-prof-year"
                      type="number"
                      min="1950"
                      max="2100"
                      value={profileForm.graduationYear}
                      onChange={(e) => setProfileForm({ ...profileForm, graduationYear: e.target.value })}
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div>
                    <label htmlFor="al-prof-phone" style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Private Contact Phone</label>
                    <input
                      id="al-prof-phone"
                      type="tel"
                      value={profileForm.phone}
                      onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                      placeholder="Your phone number (never shown to other alumni)"
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div>
                    <label htmlFor="al-prof-award" style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Certificate / Degree Awarded</label>
                    <input
                      id="al-prof-award"
                      type="text"
                      value={profileForm.degreeAwarded}
                      onChange={(e) => setProfileForm({ ...profileForm, degreeAwarded: e.target.value })}
                      style={{ width: "100%" }}
                    />
                  </div>
                </div>
                <button type="submit" className="gbs-bp-btn-primary" disabled={submitting}>
                  {submitting ? "Saving Profile..." : "💾 Save Alumni Profile"}
                </button>
              </form>
            </div>
          )}

          {/* TAB 8: PERSONAL CLINIC ARCHIVE (STRICT NON-DISCLOSURE SELF MODE) */}
          {activeTab === "MY_HEALTH" && (
            <SchoolClinicHubPanel
              mode="SELF"
              currentUser={currentUserObj}
              searchQuery={searchQuery}
              onUnauthorized={handleAuthEvictionIf401}
              onFeedback={handleChildFeedback}
            />
          )}
        </main>
      </GBSDashboardBlueprintShell>

      {/* MODAL 1: OFFICIAL SEALED TRANSCRIPT REQUEST */}
      {showTranscriptReqModal && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(24, 4, 8, 0.78)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "20px" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowTranscriptReqModal(false); }}
        >
          <div style={{ background: "#fffdf9", border: "2px solid #d4af37", borderRadius: "16px", padding: "24px", maxWidth: "520px", width: "100%", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4a0404" }}>📨 Request Official Sealed Transcript</h3>
            <form onSubmit={handleSubmitTranscriptRequest}>
              <div style={{ marginBottom: "10px" }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Recipient University / Employer *</label>
                <input
                  type="text"
                  required
                  value={transcriptReqForm.recipientInstitution}
                  onChange={(e) => setTranscriptReqForm({ ...transcriptReqForm, recipientInstitution: e.target.value })}
                  placeholder="e.g. University of Ghana Admissions Office"
                  style={{ width: "100%", padding: "10px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                />
              </div>
              <div style={{ marginBottom: "10px" }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Recipient Official Email</label>
                <input
                  type="email"
                  value={transcriptReqForm.recipientEmail}
                  onChange={(e) => setTranscriptReqForm({ ...transcriptReqForm, recipientEmail: e.target.value })}
                  placeholder="e.g. admissions@university.edu"
                  style={{ width: "100%", padding: "10px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                />
              </div>
              <div style={{ marginBottom: "10px" }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Delivery Channel</label>
                <select
                  value={transcriptReqForm.deliveryChannel}
                  onChange={(e) => setTranscriptReqForm({ ...transcriptReqForm, deliveryChannel: e.target.value })}
                  style={{ width: "100%", padding: "10px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                >
                  <option value="OFFICIAL_DIGITAL_SEAL">Signed Digital PDF with SHA-256 Seal</option>
                  <option value="SEALED_HARDCOPY_COURIER">Embossed Sealed Hardcopy Envelope</option>
                  <option value="REGISTRAR_DIRECT_DISPATCH">Direct Registrar-to-Registrar Dispatch</option>
                </select>
              </div>
              <div style={{ marginBottom: "14px" }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Purpose</label>
                <input
                  type="text"
                  value={transcriptReqForm.purpose}
                  onChange={(e) => setTranscriptReqForm({ ...transcriptReqForm, purpose: e.target.value })}
                  style={{ width: "100%", padding: "10px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button type="button" className="gbs-bp-btn-outline" onClick={() => setShowTranscriptReqModal(false)}>Cancel</button>
                <button type="submit" className="gbs-bp-btn-primary" disabled={submitting}>
                  {submitting ? "Submitting..." : "Submit Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: VERIFY GRADUATE REGISTRY & RECOVERY */}
      {showVerificationModal && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(24, 4, 8, 0.78)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "20px" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowVerificationModal(false); }}
        >
          <div style={{ background: "#fffdf9", border: "2px solid #d4af37", borderRadius: "16px", padding: "24px", maxWidth: "560px", width: "100%", color: "#111827" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h3 style={{ margin: 0, color: "#4a0404" }}>
                {showForgotCredential ? "🔑 Recover Alumni Index Number" : "🔍 Verify Graduate Credential"}
              </h3>
              <button
                type="button"
                onClick={() => setShowVerificationModal(false)}
                style={{ background: "none", border: "none", fontSize: "1.2rem", cursor: "pointer", color: "#4a0404", fontWeight: 900 }}
                aria-label="Close verification modal"
              >
                ✕
              </button>
            </div>

            {!showForgotCredential ? (
              <form onSubmit={handleVerifyCredentials}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                  <div>
                    <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Graduate Index Number *</label>
                    <input
                      type="text"
                      required
                      value={verificationInput.indexNumber}
                      onChange={(e) => setVerificationInput({ ...verificationInput, indexNumber: e.target.value })}
                      placeholder="e.g. ALU-2026-0001"
                      style={{ width: "100%", padding: "10px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Graduation Year (Optional)</label>
                    <input
                      type="number"
                      value={verificationInput.graduationYear}
                      onChange={(e) => setVerificationInput({ ...verificationInput, graduationYear: e.target.value })}
                      placeholder="e.g. 2026"
                      style={{ width: "100%", padding: "10px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                    />
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "12px" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotCredential(true);
                      setRecoveryQuery(alumniProfile.email || "");
                      setRecoveryMatch(null);
                      setRecoveryError(null);
                    }}
                    style={{ background: "none", border: "none", color: "#4a0404", textDecoration: "underline", fontWeight: 700, cursor: "pointer" }}
                  >
                    Forgot your Index Number?
                  </button>
                  <button type="submit" className="gbs-bp-btn-primary" disabled={submitting}>
                    {submitting ? "Verifying..." : "Verify Against Registry"}
                  </button>
                </div>

                {verificationResult && (
                  <div
                    style={{
                      padding: "12px",
                      borderRadius: "10px",
                      background: verificationResult.status === "AUTHENTIC_VALIDATED" ? "#dcfce7" : "#fee2e2",
                      border: `1.5px solid ${verificationResult.status === "AUTHENTIC_VALIDATED" ? "#15803d" : "#b91c1c"}`,
                      color: verificationResult.status === "AUTHENTIC_VALIDATED" ? "#14532d" : "#7f1d1d"
                    }}
                  >
                    {verificationResult.status === "AUTHENTIC_VALIDATED" ? (
                      <>
                        <strong>✓ AUTHENTIC GRADUATE RECORD VERIFIED</strong>
                        <div>Name: <strong>{verificationResult.fullName}</strong></div>
                        <div>Index: <strong className="bp-mono">{verificationResult.indexNumber}</strong> ({verificationResult.completionBatch})</div>
                        <div>Award: {verificationResult.degreeAwarded}</div>
                        <div className="bp-mono" style={{ fontSize: "0.84rem", marginTop: "4px" }}>Seal: {verificationResult.verificationHash}</div>
                      </>
                    ) : (
                      <strong>⚠️ {verificationResult.message}</strong>
                    )}
                  </div>
                )}
              </form>
            ) : (
              <div>
                <form onSubmit={handleRecoverCredential}>
                  <div style={{ marginBottom: "10px" }}>
                    <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Registered Full Name or Email *</label>
                    <input
                      type="text"
                      required
                      value={recoveryQuery}
                      onChange={(e) => setRecoveryQuery(e.target.value)}
                      placeholder="Enter your registered name or email"
                      style={{ width: "100%", padding: "10px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                    />
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", marginBottom: "12px" }}>
                    <button type="button" className="gbs-bp-btn-outline" onClick={() => setShowForgotCredential(false)}>← Back</button>
                    <button type="submit" className="gbs-bp-btn-primary" disabled={submitting}>
                      {submitting ? "Searching..." : "Locate Record"}
                    </button>
                  </div>
                </form>
                {recoveryError && (
                  <div style={{ padding: "10px", borderRadius: "8px", background: "#fee2e2", color: "#7f1d1d", fontWeight: 700 }}>
                    ⚠️ {recoveryError}
                  </div>
                )}
                {recoveryMatch && (
                  <div style={{ padding: "12px", borderRadius: "8px", background: "#dcfce7", color: "#14532d" }}>
                    <strong>✓ RECORD FOUND</strong>
                    <div>Name: <strong>{recoveryMatch.fullName}</strong></div>
                    <div>Index Number: <strong className="bp-mono">{recoveryMatch.indexNumber}</strong></div>
                    <div>Batch: <strong>{recoveryMatch.completionBatch}</strong></div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 3: ENDOWMENT PLEDGE MODAL */}
      {showDonateModal && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(24, 4, 8, 0.78)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "20px" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowDonateModal(false); }}
        >
          <div style={{ background: "#fffdf9", border: "2px solid #d4af37", borderRadius: "16px", padding: "24px", maxWidth: "520px", width: "100%", color: "#111827", maxHeight: "90vh", overflowY: "auto" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4a0404" }}>💝 Commit Alumni Scholarship / Endowment Pledge</h3>
            <form onSubmit={handleDonateEndowment}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                <div>
                  <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Donor Full Name *</label>
                  <input
                    type="text"
                    required
                    value={alumniPledgeForm.donorName}
                    onChange={(e) => setAlumniPledgeForm({ ...alumniPledgeForm, donorName: e.target.value })}
                    style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Graduating Class *</label>
                  <input
                    type="text"
                    required
                    value={alumniPledgeForm.gradClass}
                    onChange={(e) => setAlumniPledgeForm({ ...alumniPledgeForm, gradClass: e.target.value })}
                    style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                  />
                </div>
              </div>
              <div style={{ marginBottom: "10px" }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Campaign / Fund *</label>
                <select
                  value={alumniPledgeForm.campaign}
                  onChange={(e) => setAlumniPledgeForm({ ...alumniPledgeForm, campaign: e.target.value })}
                  style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                >
                  <option value="STEM & Robotics Laboratory Expansion">STEM &amp; Robotics Laboratory Expansion</option>
                  <option value="Needy Student Tuition Bursary">Needy Student Tuition Bursary</option>
                  <option value="Library & Digital Learning Wing">Library &amp; Digital Learning Wing</option>
                  <option value="General Campus Endowment">General Campus Endowment</option>
                </select>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                <div>
                  <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Pledged ({activeCurrency.code} {activeCurrency.symbol}) *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={alumniPledgeForm.pledgedAmount}
                    onChange={(e) => setAlumniPledgeForm({ ...alumniPledgeForm, pledgedAmount: e.target.value })}
                    style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Redeemed Today ({activeCurrency.symbol})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={alumniPledgeForm.redeemedAmount}
                    onChange={(e) => setAlumniPledgeForm({ ...alumniPledgeForm, redeemedAmount: e.target.value })}
                    style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                  />
                </div>
              </div>
              <div style={{ marginBottom: "10px" }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Payment Channel *</label>
                <select
                  value={alumniPledgeForm.paymentMethod}
                  onChange={(e) => setAlumniPledgeForm({ ...alumniPledgeForm, paymentMethod: e.target.value })}
                  style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                >
                  <option value="MTN Mobile Money">MTN Mobile Money</option>
                  <option value="Telecel Cash">Telecel Cash</option>
                  <option value="AT Money">AirtelTigo / AT Money</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Visa / Mastercard">Visa / Mastercard</option>
                </select>
              </div>
              <div style={{ marginBottom: "14px" }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Dedication / Notes</label>
                <input
                  type="text"
                  value={alumniPledgeForm.notes}
                  onChange={(e) => setAlumniPledgeForm({ ...alumniPledgeForm, notes: e.target.value })}
                  placeholder="Optional dedication note"
                  style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button type="button" className="gbs-bp-btn-outline" onClick={() => setShowDonateModal(false)}>Cancel</button>
                <button type="submit" className="gbs-bp-btn-primary" disabled={submitting}>
                  {submitting ? "Recording..." : "Confirm & Commit to Bursar Ledger"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: SCHEDULE REUNION SESSION */}
      {showScheduleMeetingModal && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(24, 4, 8, 0.78)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "20px" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowScheduleMeetingModal(false); }}
        >
          <div style={{ background: "#fffdf9", border: "2px solid #d4af37", borderRadius: "16px", padding: "24px", maxWidth: "500px", width: "100%", color: "#111827" }}>
            <h3 style={{ margin: "0 0 12px", color: "#4a0404" }}>📅 Schedule Alumni Reunion / Mentorship Session</h3>
            <form onSubmit={handleScheduleMeeting}>
              <div style={{ marginBottom: "10px" }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Session Topic *</label>
                <input
                  type="text"
                  required
                  value={newMeeting.topic}
                  onChange={(e) => setNewMeeting({ ...newMeeting, topic: e.target.value })}
                  placeholder="e.g. Annual Alumni Mentorship Forum"
                  style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
                <div>
                  <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Date &amp; Time *</label>
                  <input
                    type="datetime-local"
                    required
                    value={newMeeting.startTime}
                    onChange={(e) => setNewMeeting({ ...newMeeting, startTime: e.target.value })}
                    style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontWeight: 700, marginBottom: "4px" }}>Category</label>
                  <select
                    value={newMeeting.category}
                    onChange={(e) => setNewMeeting({ ...newMeeting, category: e.target.value })}
                    style={{ width: "100%", padding: "9px", border: "1.5px solid #cbd5e1", borderRadius: "8px", color: "#111827", background: "#ffffff" }}
                  >
                    <option value="BATCH_REUNION">Batch Cohort Reunion</option>
                    <option value="MENTORSHIP">Career Mentorship</option>
                    <option value="HEADMASTER_TOWNHALL">Headmaster Townhall</option>
                    <option value="GLOBAL_HOMECOMING">Global Homecoming</option>
                  </select>
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "14px" }}>
                <button type="button" className="gbs-bp-btn-outline" onClick={() => setShowScheduleMeetingModal(false)}>Cancel</button>
                <button type="submit" className="gbs-bp-btn-primary" disabled={submitting}>
                  {submitting ? "Scheduling..." : "Save Reunion Session"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <UniversalRoleGuideModal
        role="ALUMNI"
        isOpen={showRoleGuide}
        onClose={() => setShowRoleGuide(false)}
      />
      <UniversalDigitalIDCardModal
        isOpen={showMyIdCardModal}
        onClose={() => setShowMyIdCardModal(false)}
        currentUser={currentUserObj}
      />
    </div>
  );
}
