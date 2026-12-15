import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import apiClient from "../../../../../api/client/apiClient";
import WindowControlsBar from "../../../../../components/common/WindowControlsBar";
import TopCenterSystemBanner from "../../../../../components/common/TopCenterSystemBanner";
import VoiceNoteRecorder from "../../../../../components/common/VoiceNoteRecorder";
import VoiceNotePlayer from "../../../../../components/common/VoiceNotePlayer";
import OfficialPaymentGatewayModal from "../../../../../components/common/OfficialPaymentGatewayModal";
import { getUserAvatar } from "../../../../../utils/userAvatars";
import UniversalRoleGuideModal from "../../../../../components/common/UniversalRoleGuideModal";
import { navigateToDetail } from "../../../../../utils/universalNavigation";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../../../utils/schoolBranding";
import { isDemoSandboxMode, clearAuthStorage } from "../../../../../utils/tokenStorage";
import { checkDemoEntryLimit, trackDemoEntryCreated } from "../../../../../utils/demoLimitGuard";
import { copyTextSafely } from "../../../../../utils/safeWindow";
import SchoolClinicHubPanel from "../../../../../components/common/SchoolClinicHubPanel";
import SchoolStationeryHubPanel from "../../../../../components/common/SchoolStationeryHubPanel";
import LiveCallLauncherAndReceiver from "../../../../../components/common/LiveCallLauncherAndReceiver";
import GBSLiveMapMobileTracker from "../../../../../components/common/GBSLiveMapMobileTracker";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";
import GBSDashboardBlueprintShell from "../../../../../components/common/GBSDashboardBlueprintShell";
import UniversalDigitalIDCardModal from "../../../../../components/common/UniversalDigitalIDCardModal";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../../../utils/currencyEngine";
import "./ParentDashboard.css";

export default function ParentDashboard() {
  const navigate = useNavigate();
  const [showParentGuideModal, setShowParentGuideModal] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());

  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer().then((c) => {
      if (mounted && c) {
        setActiveCurrency({
          ...c,
          code: c.currencyCode || c.code || "GHS",
          symbol: c.currencySymbol || c.symbol || "GH₵"
        });
      }
    }).catch(() => { });
    const onCur = () => setActiveCurrency(getActiveCurrency());
    window.addEventListener("gbs_currency_changed", onCur);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCur);
    };
  }, []);
  const [parentAvatar, setParentAvatar] = useState(() => getUserAvatar("PARENT"));
  const [parentCommMode, setParentCommMode] = useState("TEXT");
  const [universalVoiceNotes, setUniversalVoiceNotes] = useState([]);
  const [archivedMeetings, setArchivedMeetings] = useState([]);
  const [meetingViewMode, setMeetingViewMode] = useState("ACTIVE"); // "ACTIVE" | "ARCHIVED"
  const [searchQuery, setSearchQuery] = useState("");
  const [loadError, setLoadError] = useState(null);

  const currentUser = (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("gbs_user") || "null");
      if (parsed && typeof parsed === "object") return parsed;
    } catch { }
    return { firstName: "Parent", lastName: "Guardian", email: "", role: "PARENT" };
  })();
  const isDemoTenant = isDemoSandboxMode(currentUser);

  useEffect(() => {
    const handleAvatarChange = (e) => {
      if (e.detail?.role === "PARENT") {
        setParentAvatar(e.detail.avatar);
      }
    };
    const onVoiceTab = (e) => { if (e?.detail?.tab) setActiveTab(e.detail.tab); };
    const onGuideSwitchTab = (e) => {
      const targetTab = e?.detail?.tabId || e?.detail?.tab;
      if (targetTab) setActiveTab(targetTab);
    };
    window.addEventListener("gbs_user_avatar_changed", handleAvatarChange);
    window.addEventListener("gbs_open_dashboard_tab", onVoiceTab);
    window.addEventListener("gbs_guide_switch_tab", onGuideSwitchTab);
    return () => {
      window.removeEventListener("gbs_user_avatar_changed", handleAvatarChange);
      window.removeEventListener("gbs_open_dashboard_tab", onVoiceTab);
      window.removeEventListener("gbs_guide_switch_tab", onGuideSwitchTab);
    };
  }, []);

  // Unified React Router module-page navigation & exact scroll restoration
  const { activeTab, setActiveTab } = useDashboardTabSync("children", "gbs_parent_active_tab");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (feedback && typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
      const msg = typeof feedback === "string" ? feedback : feedback.message || feedback.text || "";
      const type = (typeof feedback === "object" && feedback.type) || "success";
      if (msg) {
        window.showGBSOpenNotice(msg, type, "PARENT PORTAL RESPONSE");
      }
    }
  }, [feedback]);

  // Tenant School Branding & Official Crest
  const [reportSchoolName, setReportSchoolName] = useState(() => getActiveSchoolName());
  const [customSchoolLogo, setCustomSchoolLogo] = useState(() => getActiveSchoolLogo());

  useEffect(() => {
    const syncBranding = () => {
      setReportSchoolName(getActiveSchoolName());
      setCustomSchoolLogo(getActiveSchoolLogo());
    };
    syncBranding();
    window.addEventListener("storage", syncBranding);
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("gbs_custom_logo_updated", syncBranding);
    window.addEventListener("gbs_school_branding_updated", syncBranding);

    return () => {
      window.removeEventListener("storage", syncBranding);
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("gbs_custom_logo_updated", syncBranding);
      window.removeEventListener("gbs_school_branding_updated", syncBranding);
    };
  }, []);

  // Linked Children State
  const [children, setChildren] = useState([]);
  const [selectedChild, setSelectedChild] = useState(null);

  // Child Data States (Server-Hydrated)
  const [childOverview, setChildOverview] = useState(null);
  const [childAttendance, setChildAttendance] = useState([]);
  const [childGrades, setChildGrades] = useState([]);
  const [childInvoices, setChildInvoices] = useState([]);
  const [wardFeeStatement, setWardFeeStatement] = useState(null);
  const [meetings, setMeetings] = useState([]);

  // Payment Gateway Modal State
  const [gatewayPaymentTarget, setGatewayPaymentTarget] = useState(null);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [currentReceipt, setCurrentReceipt] = useState(null);
  const [messageRecipientType, setMessageRecipientType] = useState("TEACHER"); // "TEACHER" | "ADMIN"

  // Results Slip Download & Official Transcript Modal State
  const [showResultSlipModal, setShowResultSlipModal] = useState(false);
  const [showTranscriptModal, setShowTranscriptModal] = useState(false);
  const [showAdmissionLetterModal, setShowAdmissionLetterModal] = useState(false);
  const [selectedAdmissionForLetter, setSelectedAdmissionForLetter] = useState(null);
  const [showViewReleasedTranscriptModal, setShowViewReleasedTranscriptModal] = useState(false);
  const [selectedReleasedTranscript, setSelectedReleasedTranscript] = useState(null);
  const [parentTranscriptRequests, setParentTranscriptRequests] = useState([]);
  const [transcriptForm, setTranscriptForm] = useState({
    purpose: "University Admission",
    institutionName: "",
    deliveryType: "DIGITAL_SEALED",
    notes: ""
  });
  const [transcriptSubmitting, setTranscriptSubmitting] = useState(false);
  const currencySymbol = activeCurrency?.symbol || "GH₵";
  const currencyCode = activeCurrency?.code || "GHS";

  // Direct Communication with Educators & Headmaster (Real Dynamic Faculty from API)
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [teacherMsgSubject, setTeacherMsgSubject] = useState("");
  const [teacherMsg, setTeacherMsg] = useState("");
  const [teacherThread, setTeacherThread] = useState([]);

  const [facultyList, setFacultyList] = useState([]);

  useEffect(() => {
    const fetchTeachers = async () => {
      try {
        const res = await apiClient.get("/users?role=TEACHER");
        const list = res.data?.data?.users || res.data?.users || [];
        if (Array.isArray(list) && list.length > 0) {
          const formatted = list.map((u) => ({
            id: u.id,
            name: `${u.firstName || ""} ${u.lastName || ""}`.trim() || u.username || u.email,
            role: u.designation || "Classroom Teacher & Faculty Instructor"
          }));
          setFacultyList(formatted);
          setSelectedTeacherId((prev) => prev || formatted[0].id);
        }
      } catch { }
    };
    fetchTeachers();
  }, []);

  // Headmaster Admission Review Status Notice State (Derived strictly from real server applications)
  const [admissionStatusNotice, setAdmissionStatusNotice] = useState(null);

  // Admissions & Enquiries State
  const [admissionForm, setAdmissionForm] = useState({
    studentFirstName: "",
    studentLastName: "",
    dateOfBirth: "2016-01-01",
    gender: "MALE",
    targetGradeLevel: 1,
    targetClassTier: "Primary 1 (Lower Primary) - Code: PRI-01",
    previousSchool: "",
    previousGpa: "",
    guardianName: `${currentUser.firstName || ""} ${currentUser.lastName || ""}`.trim(),
    guardianPhone: currentUser.phone || "",
    guardianEmail: currentUser.email || "",
    guardianRelationship: "PARENT",
    residentialAddress: "",
    emergencyContact: "",
    applicationType: "FULL_ADMISSION", // "FULL_ADMISSION" or "GENERAL_ENQUIRY"
    notes: "",
    documentAttached: ""
  });
  const [parentApplications, setParentApplications] = useState([]);
  const [admissionSubmitting, setAdmissionSubmitting] = useState(false);

  // Live Google Map GPS Coordinates State (Honest default — zero fabricated coordinates)
  const [guardianCoords, setGuardianCoords] = useState({
    lat: null,
    lng: null,
    address: "No GPS fix recorded yet — click Locate My Real GPS Beacon to share your live position.",
    status: "AWAITING LIVE GPS FIX",
    isLocating: false,
    updatedAt: null
  });
  const [emergencyAlertSent, setEmergencyAlertSent] = useState(false);
  const [emergencyDispatching, setEmergencyDispatching] = useState(false);
  const [emergencyAlertHistory, setEmergencyAlertHistory] = useState([]);

  const handleSessionExpiry = (err) => {
    const status = err?.response?.status;
    if (status === 401) {
      clearAuthStorage();
      sessionStorage.clear();
      navigate("/login/parent");
      return true;
    }
    return false;
  };

  const handleChildFeedback = (msgOrObj, isErr = false) => {
    if (!msgOrObj) return;
    if (typeof msgOrObj === "object") {
      setFeedback({
        type: msgOrObj.type === "error" || isErr ? "error" : "success",
        message: msgOrObj.message || msgOrObj.text || String(msgOrObj)
      });
    } else {
      setFeedback({ type: isErr ? "error" : "success", message: String(msgOrObj) });
    }
  };

  const deriveAdmissionNoticeFromList = (appsList = []) => {
    if (!Array.isArray(appsList) || appsList.length === 0) {
      setAdmissionStatusNotice(null);
      return;
    }
    const found = appsList.find((a) => {
      const st = String(a?.stage || a?.status || "").toUpperCase();
      return st === "APPROVED" || st === "ENROLLED" || st === "DENIED" || st === "REJECTED";
    });
    if (!found) {
      setAdmissionStatusNotice(null);
      return;
    }
    const st = String(found.stage || found.status || "").toUpperCase();
    const isApproved = st === "APPROVED" || st === "ENROLLED";
    setAdmissionStatusNotice({
      status: isApproved ? "APPROVED" : "DENIED",
      type: isApproved ? "ADMISSION_VERIFICATION_REQUIRED" : "ADMISSION_DENIED",
      appNumber: found.applicationNumber || `ADM-${found.id}`,
      studentName: `${found.studentFirstName || ""} ${found.studentLastName || ""}`.trim(),
      application: found,
      message: isApproved
        ? `Congratulations! Your ward ${found.studentFirstName} ${found.studentLastName}'s application to ${getActiveSchoolName()} has been approved by the Headmaster. Please present the official admission letter at the campus Admissions Office for enrollment verification.`
        : `Official Admission Notice: Application for ${found.studentFirstName} ${found.studentLastName} was declined. Remarks: ${found.rejectionReason || "Please contact the Admissions Office for intake details."}`
    });
  };

  const fetchParentCommunications = async () => {
    const [tMsgRes, msgRes, inqRes, vnRes] = await Promise.allSettled([
      apiClient.get("/teacher-ops/parent-messages"),
      apiClient.get("/communication/messages"),
      apiClient.get("/headmaster-ops/parent-inquiries"),
      apiClient.get("/communication/voice-notes")
    ]);
    for (const r of [tMsgRes, msgRes, inqRes, vnRes]) {
      if (r.status === "rejected" && handleSessionExpiry(r.reason)) return;
    }

    const mergedThreads = [];
    const seenIds = new Set();

    if (tMsgRes.status === "fulfilled") {
      const tMsgs = tMsgRes.value?.data?.data?.messages || [];
      tMsgs.forEach((m) => {
        const key = `TMSG-${m.id}`;
        if (seenIds.has(key)) return;
        seenIds.add(key);
        const mappedReplies = Array.isArray(m.replies)
          ? m.replies.map((rep) => ({
              sender: rep.senderName || rep.sender || "Classroom Teacher",
              text: rep.text || rep.message || "",
              timestamp: rep.repliedAt ? new Date(rep.repliedAt).toLocaleString() : (rep.timestamp || "Replied")
            }))
          : (m.teacherReply
              ? [{ sender: m.repliedBy || "Classroom Teacher", text: m.teacherReply, timestamp: m.repliedAt ? new Date(m.repliedAt).toLocaleString() : "Replied" }]
              : []);
        mergedThreads.push({
          id: key,
          senderName: m.parentName || `${currentUser.firstName || ""} ${currentUser.lastName || ""}`.trim(),
          studentName: m.studentName || (selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName}` : "Registered Ward"),
          recipientType: "TEACHER",
          recipientTeacher: m.recipientTeacher || m.recipientName || "Classroom Faculty",
          subject: m.subject || "Parent-Teacher Inquiry",
          content: m.message || m.content || "",
          timestamp: m.createdAt ? new Date(m.createdAt).toLocaleString() : "Recent",
          createdAt: m.createdAt || null,
          replies: mappedReplies
        });
      });
    }

    if (msgRes.status === "fulfilled") {
      const msgs = msgRes.value?.data?.data?.messages || [];
      msgs.forEach((m) => {
        const key = String(m.id);
        if (seenIds.has(key)) return;
        seenIds.add(key);
        mergedThreads.push({
          id: key,
          senderName: m.senderName || "Parent / School",
          studentName: m.studentName || (selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName}` : "Registered Ward"),
          recipientType: m.recipientType || "TEACHER",
          recipientTeacher: m.recipientName || m.recipientTeacher || (m.recipientType === "ADMIN" ? "Headmaster & School Administration" : "Classroom Faculty"),
          subject: m.subject || "Portal Message",
          content: m.content || "",
          timestamp: m.createdAt ? new Date(m.createdAt).toLocaleString() : "Recent",
          createdAt: m.createdAt || null,
          replies: Array.isArray(m.replies) ? m.replies : []
        });
      });
    }
    if (inqRes.status === "fulfilled") {
      const inquiries = inqRes.value?.data?.data?.inquiries || [];
      inquiries.forEach((inq) => {
        const key = `INQ-${inq.id}`;
        if (seenIds.has(key)) return;
        seenIds.add(key);
        mergedThreads.push({
          id: key,
          senderName: inq.parentName || `${currentUser.firstName || ""} ${currentUser.lastName || ""}`.trim(),
          studentName: inq.studentName || "Registered Ward",
          recipientType: "ADMIN",
          recipientTeacher: "Headmaster & School Administration",
          subject: inq.subject || "Headmaster Inquiry",
          content: inq.message || "",
          timestamp: inq.createdAt ? new Date(inq.createdAt).toLocaleString() : "Recent",
          createdAt: inq.createdAt || null,
          replies: inq.feedback
            ? [{ sender: inq.repliedBy || "Headmaster Office", text: inq.feedback, timestamp: inq.repliedAt ? new Date(inq.repliedAt).toLocaleString() : "Replied" }]
            : []
        });
      });
    }
    mergedThreads.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    setTeacherThread(mergedThreads);

    if (vnRes.status === "fulfilled") {
      const notes = vnRes.value?.data?.data?.voiceNotes || [];
      setUniversalVoiceNotes(Array.isArray(notes) ? notes : []);
    }
  };

  const fetchParentTranscriptRequests = async () => {
    try {
      const res = await apiClient.get("/parents/transcript-requests");
      const list = res.data?.data?.requests || [];
      setParentTranscriptRequests(Array.isArray(list) ? list : []);
    } catch (err) {
      handleSessionExpiry(err);
    }
  };

  const fetchPersistedLiveLocation = async () => {
    try {
      const [locRes, alertRes] = await Promise.allSettled([
        apiClient.get("/parents/live-location"),
        apiClient.get("/parents/emergency-alerts")
      ]);
      if (locRes.status === "fulfilled") {
        const loc = locRes.value?.data?.data?.location;
        if (loc && Number.isFinite(Number(loc.latitude)) && Number.isFinite(Number(loc.longitude))) {
          setGuardianCoords({
            lat: Number(loc.latitude),
            lng: Number(loc.longitude),
            address: loc.address || `GPS Fix: ${Number(loc.latitude).toFixed(5)}, ${Number(loc.longitude).toFixed(5)}`,
            status: "VERIFIED PERSISTED GPS BEACON",
            isLocating: false,
            updatedAt: loc.updatedAt || null
          });
        }
      }
      if (alertRes.status === "fulfilled") {
        const alerts = alertRes.value?.data?.data?.alerts || [];
        setEmergencyAlertHistory(Array.isArray(alerts) ? alerts : []);
      }
    } catch { }
  };

  const hydrateAllParentData = async () => {
    setLoadError(null);
    await Promise.allSettled([
      fetchMyChildren(),
      fetchParentMeetings(),
      fetchParentApplications(),
      fetchParentCommunications(),
      fetchParentTranscriptRequests(),
      fetchPersistedLiveLocation()
    ]);
  };

  useEffect(() => {
    hydrateAllParentData();

    const handleSchoolBrandSync = () => {
      setReportSchoolName(getActiveSchoolName());
      setCustomSchoolLogo(getActiveSchoolLogo());
    };
    const handleAdmissionEvent = () => {
      fetchParentApplications();
    };
    const handleTranscriptEvent = () => {
      fetchParentTranscriptRequests();
    };
    const handleStorageEvent = () => {
      handleSchoolBrandSync();
    };

    window.addEventListener("gbs_school_name_updated", handleSchoolBrandSync);
    window.addEventListener("gbs_transcript_released", handleTranscriptEvent);
    window.addEventListener("gbs_admission_status_changed", handleAdmissionEvent);
    window.addEventListener("storage", handleStorageEvent);
    return () => {
      window.removeEventListener("gbs_school_name_updated", handleSchoolBrandSync);
      window.removeEventListener("gbs_transcript_released", handleTranscriptEvent);
      window.removeEventListener("gbs_admission_status_changed", handleAdmissionEvent);
      window.removeEventListener("storage", handleStorageEvent);
    };
  }, []);

  const fetchParentApplications = async () => {
    try {
      const res = await apiClient.get("/admissions");
      const list = res.data?.data?.applications || res.data?.data || [];
      const safeList = Array.isArray(list) ? list : [];
      setParentApplications(safeList);
      deriveAdmissionNoticeFromList(safeList);
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      console.warn("Could not fetch parent admission applications:", err?.response?.data?.message || err.message);
      setParentApplications([]);
    }
  };

  const handleParentAdmissionSubmit = async (e) => {
    e.preventDefault();
    const gate = checkDemoEntryLimit("admissions", "admission applications", parentApplications.length);
    if (!gate.allowed) {
      setFeedback({ type: "error", message: gate.message });
      return;
    }
    if (!admissionForm.studentFirstName.trim() || !admissionForm.studentLastName.trim()) {
      setFeedback({ type: "error", message: "Student first and last names are mandatory." });
      return;
    }

    setAdmissionSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiClient.post("/admissions", {
        studentFirstName: admissionForm.studentFirstName.trim(),
        studentLastName: admissionForm.studentLastName.trim(),
        dateOfBirth: admissionForm.dateOfBirth,
        targetGradeLevel: parseInt(admissionForm.targetGradeLevel, 10) || 1,
        guardianName: admissionForm.guardianName || `${currentUser.firstName || ""} ${currentUser.lastName || ""}`.trim(),
        guardianEmail: currentUser.email || admissionForm.guardianEmail,
        guardianPhone: admissionForm.guardianPhone,
        guardianRelationship: admissionForm.guardianRelationship,
        previousSchool: admissionForm.previousSchool,
        notes: `[Application Type: ${admissionForm.applicationType} | Class Tier: ${admissionForm.targetClassTier} | Prev GPA: ${admissionForm.previousGpa || "N/A"} | Res: ${admissionForm.residentialAddress || "N/A"}]: ${admissionForm.notes || ""}`
      });

      const createdApp = res.data?.data?.application || res.data?.data;
      trackDemoEntryCreated("admissions");
      if (createdApp) {
        setParentApplications((prev) => [createdApp, ...prev]);
      } else {
        await fetchParentApplications();
      }
      setFeedback({
        type: "success",
        message: `Admission application for ${admissionForm.studentFirstName.trim()} ${admissionForm.studentLastName.trim()} has been submitted directly to the Headmaster pipeline.`
      });

      setAdmissionForm((prev) => ({
        ...prev,
        studentFirstName: "",
        studentLastName: "",
        notes: ""
      }));
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setFeedback({
        type: "error",
        message: err.response?.data?.message || err.message || "Failed to submit admission application."
      });
    } finally {
      setAdmissionSubmitting(false);
    }
  };

  // Live HTML5 Geolocation to acquire genuine physical coordinates & persist to backend
  const handleDetectLiveGPS = () => {
    if (!navigator.geolocation) {
      setFeedback({ type: "error", message: "Geolocation is not supported by your browser." });
      return;
    }
    setGuardianCoords((prev) => ({ ...prev, isLocating: true }));
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const addressText = `Live GPS Beacon: ${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E (Accuracy: ±${Math.round(pos.coords.accuracy)}m)`;
        const beaconData = {
          phone: currentUser.phone || selectedChild?.emergencyPhone || "",
          email: currentUser.email || "",
          latitude: lat,
          longitude: lng,
          address: addressText,
          guardianName: `${currentUser.firstName || "Parent"} ${currentUser.lastName || "Guardian"}`.trim()
        };
        try {
          const res = await apiClient.post("/parents/live-location", beaconData);
          const saved = res.data?.data || beaconData;
          setGuardianCoords({
            lat: Number(saved.latitude ?? lat),
            lng: Number(saved.longitude ?? lng),
            address: saved.address || addressText,
            status: "AUTHENTIC LIVE DEVICE GPS BEACON SYNCED",
            isLocating: false,
            updatedAt: saved.updatedAt || new Date().toISOString()
          });
          setFeedback({
            type: "success",
            message: `Live Device GPS acquired (${lat.toFixed(4)}, ${lng.toFixed(4)}) and synchronized across devices with the Headmaster Emergency Locator.`
          });
        } catch (err) {
          if (handleSessionExpiry(err)) return;
          setGuardianCoords((prev) => ({ ...prev, lat, lng, address: addressText, status: "GPS ACQUIRED (SYNC FAILED)", isLocating: false }));
          setFeedback({
            type: "error",
            message: err.response?.data?.message || "GPS was acquired on your device, but server synchronization failed. Please retry."
          });
        }
      },
      (err) => {
        setGuardianCoords((prev) => ({ ...prev, isLocating: false }));
        setFeedback({ type: "error", message: `Could not acquire device GPS (${err.message}). Please allow browser location permissions and retry.` });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleTriggerEmergencyAlert = async () => {
    setEmergencyDispatching(true);
    setFeedback(null);
    try {
      const res = await apiClient.post("/parents/emergency-alert", {
        latitude: guardianCoords.lat,
        longitude: guardianCoords.lng,
        address: guardianCoords.address,
        phone: selectedChild?.emergencyPhone || currentUser?.phone || "",
        studentId: selectedChild?.id || selectedChild?.studentId || null,
        studentName: selectedChild ? `${selectedChild.firstName || ""} ${selectedChild.lastName || ""}`.trim() : "",
        message: "Urgent Guardian Security & Student Handover Alert dispatched from Parent Portal."
      });
      const created = res.data?.data?.alert;
      setEmergencyAlertSent(true);
      if (created) {
        setEmergencyAlertHistory((prev) => [created, ...prev]);
      }
      setFeedback({
        type: "success",
        message: res.data?.message || `Emergency security alert transmitted to Campus Security Command & Headmaster${guardianCoords.lat !== null ? ` (${guardianCoords.lat.toFixed(4)}, ${guardianCoords.lng.toFixed(4)})` : ""}.`
      });
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setFeedback({
        type: "error",
        message: err.response?.data?.message || err.message || "Failed to dispatch security alert to server."
      });
    } finally {
      setEmergencyDispatching(false);
    }
  };

  const fetchMyChildren = async () => {
    try {
      const res = await apiClient.get("/parents/my-children");
      const list = Array.isArray(res.data?.data?.children) ? res.data.data.children : [];
      setChildren(list);
      if (list.length > 0) {
        setSelectedChild(list[0]);
        setChildGrades(Array.isArray(list[0].grades) ? list[0].grades : []);
        loadChildDetails(list[0].id || list[0].studentId, list[0]);
      } else {
        setSelectedChild(null);
        setChildGrades([]);
        setChildAttendance([]);
        setChildInvoices([]);
        setWardFeeStatement(null);
      }
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setLoadError(err.response?.data?.message || err.message || "Unable to load linked children from server.");
      setChildren([]);
      setSelectedChild(null);
    }
  };

  const loadChildDetails = async (studentId, childObj = null) => {
    if (!studentId) return;
    const [ovRes, attRes, invRes, stmtRes, gradesRes] = await Promise.allSettled([
      apiClient.get(`/parents/children/${encodeURIComponent(studentId)}/overview`),
      apiClient.get(`/attendance/students/${encodeURIComponent(studentId)}`),
      apiClient.get(`/finance/invoices?studentId=${encodeURIComponent(studentId)}`),
      apiClient.get(`/payments/student-statement?studentId=${encodeURIComponent(studentId)}`),
      apiClient.get("/teacher-ops/published-grades")
    ]);

    for (const r of [ovRes, attRes, invRes, stmtRes, gradesRes]) {
      if (r.status === "rejected" && handleSessionExpiry(r.reason)) return;
    }

    const overviewData = ovRes.status === "fulfilled" ? ovRes.value?.data?.data?.overview || null : null;
    setChildOverview(overviewData);

    if (attRes.status === "fulfilled") {
      const records = attRes.value?.data?.data?.records || [];
      setChildAttendance(Array.isArray(records) ? records : []);
    } else if (overviewData?.attendance?.recentRecords) {
      setChildAttendance(overviewData.attendance.recentRecords);
    } else {
      setChildAttendance([]);
    }

    let resolvedInvoices = [];
    if (invRes.status === "fulfilled") {
      const list = invRes.value?.data?.data?.invoices || invRes.value?.data?.data || [];
      resolvedInvoices = Array.isArray(list) ? list : [];
    }

    if (stmtRes.status === "fulfilled" && stmtRes.value?.data?.data) {
      const stmt = stmtRes.value.data.data;
      setWardFeeStatement(stmt);
      if (resolvedInvoices.length === 0 && Array.isArray(stmt.invoices) && stmt.invoices.length > 0) {
        resolvedInvoices = stmt.invoices;
      }
    } else {
      setWardFeeStatement(null);
    }
    setChildInvoices(resolvedInvoices);

    // Merge real published grades strictly for this selected child
    const sidStr = String(studentId);
    const childEmail = String(childObj?.email || overviewData?.student?.email || "").trim().toLowerCase();
    const seen = new Set();
    const mergedGrades = [];
    const pushGrade = (g) => {
      const key = String(g.id || `${g.subject || g.subjectName}_${g.examTitle || ""}_${g.totalMark ?? g.score}`);
      if (seen.has(key)) return;
      seen.add(key);
      const total = Number(g.totalMark ?? g.score ?? g.percentage);
      mergedGrades.push({
        id: g.id || key,
        subject: g.subject || g.subjectName || g.courseName || g.examTitle || "Subject Assessment",
        instructor: g.instructor || g.teacherName || "Faculty Instructor",
        caScore: g.caScore ?? "—",
        examScore: g.examScore ?? g.rawMark ?? "—",
        totalMark: Number.isFinite(total) ? Math.round(total * 10) / 10 : null,
        letterGrade: g.letterGrade || g.grade || "—",
        teacherFeedback: g.teacherFeedback || g.remarks || "Published by course instructor.",
        term: g.term || "Current Term"
      });
    };
    (overviewData?.grades || childObj?.grades || []).forEach(pushGrade);
    if (gradesRes.status === "fulfilled") {
      const allWardGrades = gradesRes.value?.data?.data?.grades || [];
      allWardGrades.forEach((g) => {
        const gid = String(g?.studentId ?? "");
        const gEmail = String(g?.studentEmail || g?.email || "").trim().toLowerCase();
        if (gid === sidStr || (childEmail && gEmail === childEmail)) {
          pushGrade(g);
        }
      });
    }
    setChildGrades(mergedGrades);
  };

  const handleSelectChild = (child) => {
    setSelectedChild(child);
    setChildGrades(Array.isArray(child.grades) ? child.grades : []);
    loadChildDetails(child.id || child.studentId, child);
  };

  const formatMeetingUrl = (url, passcode = "", meetingId = "") => {
    const rawUrl = String(url || "").trim();
    if (/^https?:\/\//i.test(rawUrl)) {
      return rawUrl;
    }
    const cleanId = String(meetingId || "").replace(/[^0-9]/g, "");
    if (!cleanId) return "";
    const cleanPass = String(passcode || "").trim();
    const userName = `${currentUser.firstName || ""} ${currentUser.lastName || ""} (Parent/Guardian)`.trim();
    return `https://zoom.us/wc/${cleanId}/join?prefer=1${cleanPass ? `&pwd=${encodeURIComponent(cleanPass)}` : ""}&uname=${encodeURIComponent(userName)}`;
  };

  const fetchParentMeetings = async () => {
    const [mRes, archRes] = await Promise.allSettled([
      apiClient.get("/meetings"),
      apiClient.get("/parents/archived-meetings")
    ]);
    if (mRes.status === "rejected" && handleSessionExpiry(mRes.reason)) return;

    const archivedList = archRes.status === "fulfilled" && Array.isArray(archRes.value?.data?.data?.meetings)
      ? archRes.value.data.data.meetings
      : [];
    setArchivedMeetings(archivedList);
    const archivedIds = new Set(archivedList.map((a) => String(a.id)));

    let list = mRes.status === "fulfilled"
      ? (mRes.value?.data?.data?.meetings || mRes.value?.data?.meetings || [])
      : [];
    list = Array.isArray(list) ? list.filter((m) => !archivedIds.has(String(m.id))) : [];

    if (list.length === 0 && isDemoTenant) {
      list = [
        {
          id: 101,
          title: "Term 1 Academic Progress Review (Demo Preview)",
          platform: "ZOOM",
          startTime: new Date(Date.now() + 3600000 * 24).toISOString(),
          durationMinutes: 45,
          meetingUrl: "",
          meetingId: "",
          passcode: "",
          hostName: "Demo Faculty Host",
          status: "SCHEDULED",
          agenda: "Sample Parent-Teacher progress conference in Demo Sandbox mode."
        }
      ].filter((m) => !archivedIds.has(String(m.id)));
    }
    setMeetings(list);
  };

  const handleArchiveMeeting = async (meeting) => {
    try {
      const res = await apiClient.post(`/parents/archived-meetings/${encodeURIComponent(meeting.id)}/archive`, {
        id: meeting.id,
        title: meeting.title,
        platform: meeting.platform,
        hostName: meeting.hostName,
        startTime: meeting.startTime,
        durationMinutes: meeting.durationMinutes,
        agenda: meeting.agenda,
        meetingUrl: meeting.meetingUrl,
        meetingId: meeting.meetingId,
        passcode: meeting.passcode
      });
      const saved = res.data?.data?.meeting || { ...meeting, archivedAt: new Date().toISOString(), status: "CONCLUDED_ARCHIVED" };
      setMeetings((prev) => prev.filter((m) => String(m.id) !== String(meeting.id)));
      setArchivedMeetings((prev) => [saved, ...prev.filter((m) => String(m.id) !== String(meeting.id))]);
      setFeedback({ type: "success", message: `Meeting "${meeting.title}" archived across all devices.` });
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setFeedback({ type: "error", message: err.response?.data?.message || "Failed to archive meeting on server." });
    }
  };

  const handleRestoreMeeting = async (meeting) => {
    try {
      const res = await apiClient.delete(`/parents/archived-meetings/${encodeURIComponent(meeting.id)}`);
      const restored = res.data?.data?.meeting || { ...meeting, status: "SCHEDULED" };
      setArchivedMeetings((prev) => prev.filter((m) => String(m.id) !== String(meeting.id)));
      setMeetings((prev) => [restored, ...prev.filter((m) => String(m.id) !== String(meeting.id))]);
      setFeedback({ type: "success", message: `Meeting "${meeting.title}" restored to active schedule.` });
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setFeedback({ type: "error", message: err.response?.data?.message || "Failed to restore archived meeting." });
    }
  };

  // Direct Communication to Class Teacher or Headmaster / Administration
  const handleSendTeacherMessage = async (e) => {
    e.preventDefault();
    if (!teacherMsg.trim()) return;

    const gate = checkDemoEntryLimit("communication", "messages", teacherThread.length);
    if (!gate.allowed) {
      setFeedback({ type: "error", message: gate.message });
      return;
    }

    setLoading(true);
    setFeedback(null);

    const isToAdmin = messageRecipientType === "ADMIN";
    const targetRecipientName = isToAdmin
      ? "Headmaster & School Administration"
      : (facultyList.find((f) => String(f.id) === String(selectedTeacherId))?.name || facultyList[0]?.name || "Classroom Faculty");
    const childDisplayName = selectedChild?.firstName
      ? `${selectedChild.firstName} ${selectedChild.lastName || ""}`.trim()
      : "Registered Ward";

    try {
      if (isToAdmin) {
        await apiClient.post("/headmaster-ops/parent-inquiries", {
          studentName: childDisplayName,
          subject: teacherMsgSubject.trim() || `Parent Inquiry regarding ${childDisplayName}`,
          message: teacherMsg.trim(),
          parentPhone: currentUser.phone || selectedChild?.emergencyPhone || ""
        });
      } else {
        await apiClient.post("/teacher-ops/parent-messages", {
          recipientId: selectedTeacherId || null,
          recipientTeacher: targetRecipientName,
          studentId: selectedChild?.id || selectedChild?.studentId || null,
          studentName: childDisplayName,
          subject: teacherMsgSubject.trim() || `Inquiry regarding ${childDisplayName}`,
          message: teacherMsg.trim()
        });
      }

      trackDemoEntryCreated("communication");
      setTeacherMsg("");
      setTeacherMsgSubject("");
      await fetchParentCommunications();
      setFeedback({
        type: "success",
        message: `Message persisted and delivered directly to ${targetRecipientName}. Replies will sync here across all devices.`
      });
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setFeedback({
        type: "error",
        message: err.response?.data?.message || err.message || "Failed to dispatch message."
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSendParentVoiceNote = async (voiceNoteData) => {
    const gate = checkDemoEntryLimit("communication", "voice notes", teacherThread.length);
    if (!gate.allowed) {
      setFeedback({ type: "error", message: gate.message });
      return;
    }
    const isToAdmin = messageRecipientType === "ADMIN";
    const targetRecipientName = isToAdmin
      ? "Headmaster & School Administration"
      : (facultyList.find((f) => String(f.id) === String(selectedTeacherId))?.name || facultyList[0]?.name || "Classroom Faculty");
    const childDisplayName = selectedChild?.firstName
      ? `${selectedChild.firstName} ${selectedChild.lastName || ""}`.trim()
      : "Registered Ward";

    const payload = {
      senderName: `${currentUser.firstName || ""} ${currentUser.lastName || ""} (Parent / Guardian)`.trim(),
      studentName: `${childDisplayName} (${selectedChild?.grade || "Enrolled"})`,
      recipientType: messageRecipientType,
      recipientTeacher: targetRecipientName,
      subject: teacherMsgSubject.trim() || `Voice Inquiry regarding ${childDisplayName}`,
      content: `Audio Voice Message (${voiceNoteData.durationLabel || `${voiceNoteData.duration || 1}s`})`,
      voiceNote: voiceNoteData
    };

    try {
      const res = await apiClient.post("/communication/voice-notes", payload);
      const saved = res.data?.data || payload;
      setUniversalVoiceNotes((prev) => [saved, ...prev]);
      trackDemoEntryCreated("communication");
      setTeacherMsgSubject("");
      setFeedback({
        type: "success",
        message: `Voice Note (${voiceNoteData.durationLabel || `${voiceNoteData.duration || 1}s`}) persisted and delivered to ${targetRecipientName}.`
      });
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setFeedback({
        type: "error",
        message: err.response?.data?.message || "Failed to upload voice note to server."
      });
    }
  };

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout");
    } catch { }
    clearAuthStorage();
    sessionStorage.clear();
    navigate("/login/parent");
  };

  const totalDueSum = wardFeeStatement?.feeSummary?.outstandingBalance !== undefined
    ? Number(wardFeeStatement.feeSummary.outstandingBalance)
    : (childInvoices || []).reduce(
        (acc, inv) => acc + Math.max(0, Number(inv.balanceDue ?? (Number(inv.netAmount || inv.amount || 0) - Number(inv.paidAmount || 0)))),
        0
      );

  const attendancePctValue = childAttendance.length > 0
    ? Math.round((childAttendance.filter((a) => ["PRESENT", "LATE"].includes(String(a.status || "").toUpperCase())).length / childAttendance.length) * 1000) / 10
    : (selectedChild?.metrics?.attendanceRate ?? childOverview?.attendance?.attendanceRate ?? null);

  const attendancePctLabel = attendancePctValue !== null && attendancePctValue !== undefined
    ? `${attendancePctValue}%`
    : "No Records Yet";

  const computedGpa = (() => {
    if (selectedChild?.gpa !== undefined && selectedChild?.gpa !== null) return Number(selectedChild.gpa).toFixed(2);
    if (childOverview?.gpa !== undefined && childOverview?.gpa !== null) return Number(childOverview.gpa).toFixed(2);
    const nums = (childGrades || []).map((g) => Number(g.totalMark)).filter((n) => Number.isFinite(n) && n >= 0);
    if (nums.length === 0) return null;
    const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
    return Math.min(4.0, Math.max(0, (avg / 100) * 4.0)).toFixed(2);
  })();

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredAttendance = normalizedSearch
    ? childAttendance.filter((r) => `${r.date || ""} ${r.status || ""} ${r.remarks || ""}`.toLowerCase().includes(normalizedSearch))
    : childAttendance;
  const filteredGrades = normalizedSearch
    ? childGrades.filter((g) => `${g.subject || ""} ${g.instructor || ""} ${g.letterGrade || ""} ${g.teacherFeedback || ""}`.toLowerCase().includes(normalizedSearch))
    : childGrades;
  const filteredInvoices = normalizedSearch
    ? childInvoices.filter((inv) => `${inv.invoiceNumber || ""} ${inv.title || ""} ${inv.academicTerm || inv.term || ""} ${inv.status || ""}`.toLowerCase().includes(normalizedSearch))
    : childInvoices;
  const filteredApplications = normalizedSearch
    ? parentApplications.filter((a) => `${a.applicationNumber || ""} ${a.studentFirstName || ""} ${a.studentLastName || ""} ${a.stage || a.status || ""}`.toLowerCase().includes(normalizedSearch))
    : parentApplications;
  const filteredThreads = normalizedSearch
    ? teacherThread.filter((t) => `${t.subject || ""} ${t.content || ""} ${t.recipientTeacher || ""} ${t.studentName || ""}`.toLowerCase().includes(normalizedSearch))
    : teacherThread;
  const filteredMeetings = normalizedSearch
    ? meetings.filter((m) => `${m.title || ""} ${m.hostName || ""} ${m.agenda || ""}`.toLowerCase().includes(normalizedSearch))
    : meetings;

  // Group real server invoices by Academic Term for honest Term-by-Term cards
  const termFeeSummaries = (() => {
    const groups = new Map();
    (childInvoices || []).forEach((inv) => {
      const termKey = inv.academicTerm || inv.term || "Current Academic Term";
      const gross = Number(inv.netAmount ?? inv.amount ?? 0);
      const paid = Number(inv.paidAmount ?? 0);
      const due = Math.max(0, Number(inv.balanceDue ?? (gross - paid)));
      if (!groups.has(termKey)) {
        groups.set(termKey, { term: termKey, totalBilled: 0, totalPaid: 0, balanceDue: 0, items: [] });
      }
      const g = groups.get(termKey);
      g.totalBilled += gross;
      g.totalPaid += paid;
      g.balanceDue += due;
      g.items.push(inv);
    });
    return Array.from(groups.values());
  })();

  const parentMenuItems = [
    { id: "children", label: "Child Profile & Overview", icon: "👨‍👩‍👧", group: "Ward Academics & Care", badge: children.length || null, description: "Switch wards & inspect overall scholar standing" },
    { id: "attendance", label: "Attendance & Punctuality", icon: "📋", group: "Ward Academics & Care", description: "Daily gate & classroom attendance logs" },
    { id: "grades", label: "Grades & Report Cards", icon: "📄", group: "Ward Academics & Care", description: "Verified scores, transcripts & printable report cards" },
    { id: "clinic", label: "Child Health & Clinic Alerts", icon: "🏥", group: "Ward Academics & Care", description: "Ward sickbay visits & hospital referral notices" },

    { id: "fees", label: "School Fees & Billing", icon: "💳", group: "Fees, Admissions & Campus", description: `Pay ward fees & download receipts (${currencyCode} ${currencySymbol})` },
    { id: "admissions", label: "Admissions & Enquiries", icon: "📝", group: "Fees, Admissions & Campus", badge: parentApplications.length || null, description: "Submit sibling applications & download admission letters" },
    { id: "locator", label: "Live Bus & GPS Locator", icon: "📍", group: "Fees, Admissions & Campus", description: "Bus route tracking & emergency pickup GPS" },
    { id: "stationery", label: "School Stationery & Prices", icon: "🎒", group: "Fees, Admissions & Campus", description: "Approved textbooks, uniforms & supplies" },

    { id: "communications", label: "Teacher Direct Chat", icon: "💬", group: "School Communication", description: "Direct messages & teacher voice notes" },
    { id: "meetings", label: "Parent-Teacher Meetings", icon: "💻", group: "School Communication", badge: meetings.length || null, description: "Scheduled PTA conferences & two-way video/voice calls" }
  ];

  const parentKpis = [
    {
      label: "Linked Children",
      value: `${children.length} Linked`,
      meta: selectedChild ? `Active: ${selectedChild.firstName || "Ward"}` : "No ward linked yet",
      icon: "👨‍👩‍👧",
      onClick: () => setActiveTab("children")
    },
    {
      label: "Term Attendance",
      value: attendancePctLabel,
      meta: childAttendance.length > 0 ? `${childAttendance.length} verified session(s)` : "Awaiting teacher roll-call",
      icon: "📊",
      onClick: () => setActiveTab("attendance")
    },
    {
      label: `Tuition Balance (${currencyCode})`,
      value: `${currencySymbol} ${totalDueSum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      meta: totalDueSum > 0 ? "Settle via MoMo / Card / Bank" : "No unpaid balance",
      icon: "💳",
      onClick: () => setActiveTab("fees")
    },
    {
      label: "Child Academic GPA",
      value: computedGpa ? `${computedGpa} / 4.0` : "Pending",
      meta: childGrades.length > 0 ? `${childGrades.length} published score(s)` : "Awaiting published results",
      icon: "⭐",
      onClick: () => setActiveTab("grades")
    }
  ];

  return (
    <div className="role-theme-parent gbs-bp-light-surface">
      <GBSDashboardBlueprintShell
        role="PARENT"
        roleLabel="Parent / Guardian"
        currentUser={currentUser}
        schoolNameOverride={reportSchoolName || getActiveSchoolName()}
        schoolLogoOverride={customSchoolLogo}
        heroSubtitle={`Official Guardian Hub • Linked Wards: ${children.length} • Attendance, Report Cards, Fees (${currencyCode}), Bus GPS & Guardian ID`}
        kpis={parentKpis}
        menuItems={parentMenuItems}
        blueprintOverview={{
          analyticsTitle: "Ward Progress, Attendance & Fee Overview",
          primarySeriesLabel: "Live Family Metrics",
          secondarySeriesLabel: "Verified Baseline",
          analyticsSeries: [
            { label: "Linked Wards", current: children.length, baseline: children.length },
            { label: "Attendance", current: childAttendance.length, baseline: childAttendance.filter((a) => String(a.status || "").toUpperCase() === "PRESENT").length },
            { label: "Grades", current: childGrades.length, baseline: childGrades.length },
            { label: "Admissions", current: parentApplications.length, baseline: parentApplications.length },
            { label: "Meetings", current: meetings.length, baseline: meetings.length }
          ],
          quickActions: [
            { id: "pq_ch", label: "Child Profile", icon: "👨‍👩‍👧", targetTab: "children" },
            { id: "pq_at", label: "Attendance", icon: "📋", targetTab: "attendance" },
            { id: "pq_gr", label: "Report Cards", icon: "📄", targetTab: "grades" },
            { id: "pq_fe", label: "Pay School Fees", icon: "💳", targetTab: "fees" },
            { id: "pq_cl", label: "Clinic Alerts", icon: "🏥", targetTab: "clinic" },
            { id: "pq_gp", label: "Bus GPS Map", icon: "📍", targetTab: "locator" }
          ],
          activitiesViewAllTab: "grades",
          recentActivities: [
            ...(childGrades.slice(0, 2).map((g, i) => ({
              id: g.id || `pg_${i}`,
              icon: "⭐",
              tone: "gold",
              text: `${g.subject || g.courseName || "Subject"}: ${g.totalMark !== null && g.totalMark !== undefined ? `${g.totalMark}%` : (g.score ?? g.marks ?? "Published")} (${g.letterGrade || g.grade || "Graded"})`,
              time: "Published",
              targetTab: "grades"
            }))),
            ...(childAttendance.slice(0, 2).map((a, i) => ({
              id: a.id || `pa_${i}`,
              icon: "📋",
              tone: String(a.status || "").toUpperCase() === "PRESENT" ? "green" : "maroon",
              text: `Attendance: ${a.status || "Recorded"} (${a.date ? new Date(a.date).toLocaleDateString() : "Term"})`,
              time: "Verified",
              targetTab: "attendance"
            }))),
            ...(childGrades.length === 0 && childAttendance.length === 0
              ? [{ id: "p_sync", icon: "✅", tone: "green", text: `${children.length} linked ward(s) synced with school portal`, time: "Live", targetTab: "children" }]
              : [])
          ].slice(0, 5),
          calendarViewAllTab: "meetings",
          calendarItems: (meetings.length > 0
            ? meetings.slice(0, 3).map((m, i) => ({
                id: m.id || `pm_${i}`,
                time: m.startTime ? new Date(m.startTime).toLocaleDateString() : "Upcoming PTA",
                title: m.title || "Parent-Teacher Meeting",
                dotColor: i === 0 ? "#DC2626" : i === 1 ? "#2563EB" : "#D97706",
                targetTab: "meetings"
              }))
            : [
                { id: "pc1", time: "Daily Roll Call", title: `Ward Attendance: ${attendancePctLabel}`, dotColor: "#DC2626", targetTab: "attendance" },
                { id: "pc2", time: "Term Billing", title: totalDueSum > 0 ? `Fee Balance: ${currencySymbol} ${totalDueSum.toLocaleString()}` : "All Term Fees Settled", dotColor: "#2563EB", targetTab: "fees" },
                { id: "pc3", time: "PTA & Calls", title: "Direct Teacher Chat & Meetings", dotColor: "#D97706", targetTab: "communications" }
              ]),
          notificationsViewAllTab: "admissions",
          notificationBadgeCount: (admissionStatusNotice ? 1 : 0) + (totalDueSum > 0 ? 1 : 0),
          notifications: [
            { id: "pn1", tone: totalDueSum > 0 ? "gold" : "green", icon: totalDueSum > 0 ? "!" : "✓", title: totalDueSum > 0 ? `Outstanding Tuition: ${currencySymbol} ${totalDueSum.toLocaleString()}` : "No Outstanding Tuition Balance", subtitle: totalDueSum > 0 ? "Pay securely via MoMo, Card or Bank" : "Receipts available anytime", targetTab: "fees" },
            { id: "pn2", tone: "blue", icon: "i", title: `${childGrades.length} Published Subject Grade(s)`, subtitle: computedGpa ? `Computed Ward GPA: ${computedGpa} / 4.0` : "Awaiting end-of-term results", targetTab: "grades" },
            { id: "pn3", tone: "green", icon: "✓", title: `${parentApplications.length} Family Admission Application(s)`, subtitle: "Track status & download admission letters", targetTab: "admissions" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search children, attendance, grades, fees, applications, messages..."
        notificationCount={admissionStatusNotice ? 1 : 0}
        onNotificationsClick={() => setActiveTab("admissions")}
        onMessagesClick={() => setActiveTab("communications")}
        onOpenOperatingGuide={() => setShowParentGuideModal(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={handleLogout}
        testId="parent-blueprint-dashboard"
        extraTopActions={
          <button
            type="button"
            className="gbs-bp-top-btn maroon"
            onClick={() => setActiveTab("fees")}
          >
            💳 Pay School Fees
          </button>
        }
        topNoticeBanner={
          <LiveCallLauncherAndReceiver
            variant="GLOBAL_RECEIVER"
            userRole="PARENT"
            currentUser={currentUser}
            onFeedback={handleChildFeedback}
          />
        }
      >
        <main className="role-main" style={{ padding: 0, maxWidth: "100%" }}>

          {/* Live Global Parent Search Quick-Jump Panel */}
          {normalizedSearch && (
            <div
              style={{
                padding: "12px 18px",
                borderRadius: "12px",
                marginBottom: "1rem",
                background: "rgba(15, 23, 42, 0.9)",
                border: "1px solid rgba(212, 175, 55, 0.45)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "10px"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "0.84rem", color: "#f8fafc" }}>
                <strong style={{ color: "#fbbf24" }}>🔍 Global Parent Search ("{searchQuery.trim()}"):</strong>
                {[
                  { tab: "attendance", label: "Attendance", count: filteredAttendance.length },
                  { tab: "grades", label: "Grades", count: filteredGrades.length },
                  { tab: "fees", label: "Invoices", count: filteredInvoices.length },
                  { tab: "admissions", label: "Applications", count: filteredApplications.length },
                  { tab: "communications", label: "Messages", count: filteredThreads.length },
                  { tab: "meetings", label: "Meetings", count: filteredMeetings.length }
                ].map((item) => (
                  <button
                    key={item.tab}
                    type="button"
                    className="btn-secondary"
                    style={{
                      padding: "4px 10px",
                      fontSize: "0.75rem",
                      borderColor: item.count > 0 ? "#38bdf8" : "rgba(148,163,184,0.25)",
                      color: item.count > 0 ? "#38bdf8" : "#94a3b8"
                    }}
                    onClick={() => setActiveTab(item.tab)}
                  >
                    {item.label} ({item.count})
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: "4px 10px", fontSize: "0.75rem" }}
                onClick={() => setSearchQuery("")}
              >
                ✕ Clear Search
              </button>
            </div>
          )}

          {/* Server Load Error Banner with Retry */}
          {loadError && (
            <div
              style={{
                padding: "12px 18px",
                borderRadius: "10px",
                marginBottom: "1rem",
                backgroundColor: "rgba(239, 68, 68, 0.15)",
                border: "1px solid rgba(239, 68, 68, 0.45)",
                color: "#fca5a5",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap"
              }}
            >
              <span>⚠️ {loadError}</span>
              <button type="button" className="btn-secondary" style={{ padding: "5px 12px", fontSize: "0.8rem" }} onClick={hydrateAllParentData}>
                🔄 Retry Sync
              </button>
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

          {/* Headmaster Official Admission Status Notice (Approved or Denied) */}
          {admissionStatusNotice && (
            <div
              className="gbs-overview-only"
              style={{
                padding: "18px 24px",
                borderRadius: "14px",
                marginBottom: "1.5rem",
                backgroundColor: admissionStatusNotice.status === "APPROVED" ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                border: `2px solid ${admissionStatusNotice.status === "APPROVED" ? "#10b981" : "#ef4444"}`,
                display: "flex",
                alignItems: "flex-start",
                gap: "16px",
                boxShadow: admissionStatusNotice.status === "APPROVED"
                  ? "0 4px 25px rgba(16, 185, 129, 0.25)"
                  : "0 4px 25px rgba(239, 68, 68, 0.25)"
              }}
            >
              <span style={{ fontSize: "2.2rem", lineHeight: 1 }}>
                {admissionStatusNotice.status === "APPROVED" ? "🎉" : "⚠️"}
              </span>
              <div style={{ flex: 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px", flexWrap: "wrap", gap: "8px" }}>
                  <strong style={{ color: admissionStatusNotice.status === "APPROVED" ? "#34d399" : "#f87171", fontSize: "1.05rem", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                    {admissionStatusNotice.status === "APPROVED"
                      ? "HEADMASTER OFFICIAL NOTICE: APPLICATION APPROVED"
                      : "HEADMASTER OFFICIAL NOTICE: APPLICATION DECLINED"}
                  </strong>
                  <span style={{
                    fontSize: "0.75rem",
                    background: admissionStatusNotice.status === "APPROVED" ? "#10b981" : "#ef4444",
                    color: "#fff",
                    padding: "3px 10px",
                    borderRadius: "999px",
                    fontWeight: "800"
                  }}>
                    {admissionStatusNotice.status === "APPROVED" ? "CAMPUS VERIFICATION REQUIRED" : "APPLICATION DECLINED"}
                  </span>
                </div>
                <p style={{ margin: 0, color: "#f8fafc", fontSize: "0.95rem", lineHeight: "1.6" }}>
                  {admissionStatusNotice.message || (admissionStatusNotice.status === "APPROVED"
                    ? `Congratulations! Your ward ${admissionStatusNotice.studentName || "student"}'s application to ${reportSchoolName || getActiveSchoolName()} has been approved by the Headmaster.`
                    : `Your ward ${admissionStatusNotice.studentName || "student"}'s application has been declined by the Headmaster.`)}
                </p>
                <div style={{ marginTop: "12px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
                  {admissionStatusNotice.status === "APPROVED" && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = admissionStatusNotice.application || parentApplications.find((a) => ["APPROVED", "ENROLLED"].includes(String(a.stage || a.status || "").toUpperCase()));
                        if (!target) {
                          setFeedback({ type: "error", message: "No formally approved admission application is currently on file." });
                          return;
                        }
                        setSelectedAdmissionForLetter(target);
                        setShowAdmissionLetterModal(true);
                      }}
                      style={{ background: "linear-gradient(135deg, #0284c7, #0369a1)", color: "#fff", border: "none", padding: "7px 16px", borderRadius: "8px", fontWeight: "800", cursor: "pointer", fontSize: "0.85rem", boxShadow: "0 2px 10px rgba(2, 132, 199, 0.4)" }}
                    >
                      📄 Download Official Admission Letter
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab("admissions")}
                    style={{ background: admissionStatusNotice.status === "APPROVED" ? "#10b981" : "rgba(255, 255, 255, 0.1)", color: admissionStatusNotice.status === "APPROVED" ? "#022c22" : "#cbd5e1", border: "1px solid rgba(255, 255, 255, 0.2)", padding: "7px 16px", borderRadius: "8px", fontWeight: "800", cursor: "pointer", fontSize: "0.85rem" }}
                  >
                    📋 View Applications & Intake Files
                  </button>
                  <span style={{ fontSize: "0.8rem", color: admissionStatusNotice.status === "APPROVED" ? "#a7f3d0" : "#fca5a5" }}>
                    📍 Admissions Office Contact: Mon-Fri 8:00 AM - 4:30 PM (Administration Block)
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Linked Children Selector Pill Row */}
          <div className="child-selector-pill-row">
            {children.map((ch) => {
              const chFirst = ch?.firstName || ch?.student?.firstName || "Student";
              const chLast = ch?.lastName || ch?.student?.lastName || "";
              const chGrade = ch?.grade || ch?.class?.name || "Class Assigned by Headmaster";
              const chInitial = chFirst.charAt(0) || "S";

              return (
                <div
                  key={ch.id || ch.studentId}
                  className={`child-selector-card ${selectedChild?.id === ch.id ? "active" : ""}`}
                  onClick={() => handleSelectChild(ch)}
                >
                  <div className="child-avatar">{chInitial}</div>
                  <div>
                    <strong style={{ display: "block", color: "#f8fafc", fontSize: "0.9rem" }}>{chFirst} {chLast}</strong>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>{chGrade}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Workspace Tabs managed cleanly via Left-Side Blueprint Sidebar */}

          {/* ======================================================== */}
          {/* TAB: ADMISSIONS FORMS, APPLICATIONS & ENQUIRIES           */}
          {/* ======================================================== */}
          {activeTab === "admissions" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📝</span> NEW STUDENT ADMISSIONS & ENQUIRIES DESK</h2>
                  <p>Apply for new student admission or submit prospective inquiries directly to the Headmaster's intake pipeline.</p>
                </div>
                <div style={{ display: "flex", gap: "10px" }}>
                  <span className="role-portal-badge" style={{ color: "#f59e0b" }}>
                    PIPELINE: HEADMASTER RECONCILED
                  </span>
                </div>
              </div>

              {/* Admission Application Form */}
              <form onSubmit={handleParentAdmissionSubmit} style={{ background: "rgba(15, 23, 42, 0.65)", padding: "1.5rem", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "2rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", borderBottom: "1px solid rgba(255, 255, 255, 0.06)", paddingBottom: "0.75rem" }}>
                  <h3 style={{ margin: 0, color: "#f59e0b", fontSize: "1.1rem" }}>🎓 Student Intake Application Form</h3>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.85rem", color: "#e2e8f0", cursor: "pointer" }}>
                      <input
                        type="radio"
                        name="appType"
                        value="FULL_ADMISSION"
                        checked={admissionForm.applicationType === "FULL_ADMISSION"}
                        onChange={() => setAdmissionForm({ ...admissionForm, applicationType: "FULL_ADMISSION" })}
                      />
                      Full Admission Application
                    </label>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.85rem", color: "#e2e8f0", cursor: "pointer", marginLeft: "12px" }}>
                      <input
                        type="radio"
                        name="appType"
                        value="GENERAL_ENQUIRY"
                        checked={admissionForm.applicationType === "GENERAL_ENQUIRY"}
                        onChange={() => setAdmissionForm({ ...admissionForm, applicationType: "GENERAL_ENQUIRY" })}
                      />
                      Admission Enquiry Only
                    </label>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px", marginBottom: "14px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Student First Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Christian"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.studentFirstName}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, studentFirstName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Student Last Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Doe"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.studentLastName}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, studentLastName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Date of Birth *</label>
                    <input
                      type="date"
                      required
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.dateOfBirth}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, dateOfBirth: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Gender *</label>
                    <select
                      className="filter-select"
                      style={{ width: "100%" }}
                      value={admissionForm.gender}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, gender: e.target.value })}
                    >
                      <option value="MALE">Male</option>
                      <option value="FEMALE">Female</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                </div>

                {/* Target Class Selection: Lower Primary 1 to University Level 400 */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", marginBottom: "14px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#38bdf8", fontWeight: "700", marginBottom: "4px" }}>
                      🎯 Target Class / Level (Lower Primary 1 to University Level 400) *
                    </label>
                    <select
                      className="filter-select"
                      style={{ width: "100%", borderColor: "#38bdf8" }}
                      value={admissionForm.targetClassTier}
                      onChange={(e) => {
                        const val = e.target.value;
                        let gradeLvl = 1;
                        if (val.includes("Primary 1")) gradeLvl = 1;
                        else if (val.includes("Primary 2")) gradeLvl = 2;
                        else if (val.includes("Primary 3")) gradeLvl = 3;
                        else if (val.includes("Primary 4")) gradeLvl = 4;
                        else if (val.includes("Primary 5")) gradeLvl = 5;
                        else if (val.includes("Primary 6")) gradeLvl = 6;
                        else if (val.includes("JHS 1")) gradeLvl = 7;
                        else if (val.includes("JHS 2")) gradeLvl = 8;
                        else if (val.includes("JHS 3")) gradeLvl = 9;
                        else if (val.includes("SHS 1")) gradeLvl = 10;
                        else if (val.includes("SHS 2")) gradeLvl = 11;
                        else if (val.includes("SHS 3")) gradeLvl = 12;
                        else if (val.includes("Level 100")) gradeLvl = 13;
                        else if (val.includes("Level 200")) gradeLvl = 14;
                        else if (val.includes("Level 300")) gradeLvl = 15;
                        else if (val.includes("Level 400")) gradeLvl = 16;
                        setAdmissionForm({ ...admissionForm, targetClassTier: val, targetGradeLevel: gradeLvl });
                      }}
                    >
                      <optgroup label="LOWER PRIMARY (Grades 1 - 3)">
                        <option value="Primary 1 (Lower Primary) - Code: PRI-01">Primary 1 (Lower Primary) — Registration Code: PRI-01</option>
                        <option value="Primary 2 (Lower Primary) - Code: PRI-02">Primary 2 (Lower Primary) — Registration Code: PRI-02</option>
                        <option value="Primary 3 (Lower Primary) - Code: PRI-03">Primary 3 (Lower Primary) — Registration Code: PRI-03</option>
                      </optgroup>
                      <optgroup label="UPPER PRIMARY (Grades 4 - 6)">
                        <option value="Primary 4 (Upper Primary) - Code: PRI-04">Primary 4 (Upper Primary) — Registration Code: PRI-04</option>
                        <option value="Primary 5 (Upper Primary) - Code: PRI-05">Primary 5 (Upper Primary) — Registration Code: PRI-05</option>
                        <option value="Primary 6 (Upper Primary) - Code: PRI-06">Primary 6 (Upper Primary) — Registration Code: PRI-06</option>
                      </optgroup>
                      <optgroup label="JUNIOR HIGH SCHOOL (JHS 1 - 3)">
                        <option value="JHS 1 (Junior High - Grade 7) - Code: JHS-01">JHS 1 (Grade 7) — Registration Code: JHS-01</option>
                        <option value="JHS 2 (Junior High - Grade 8) - Code: JHS-02">JHS 2 (Grade 8) — Registration Code: JHS-02</option>
                        <option value="JHS 3 (BECE Candidates - Grade 9) - Code: JHS-03">JHS 3 (Grade 9) — Registration Code: JHS-03</option>
                      </optgroup>
                      <optgroup label="SENIOR HIGH SCHOOL (SHS 1 - 3)">
                        <option value="SHS 1 / Grade 10 - STEM & Arts - Code: SHS-01">SHS 1 / Grade 10 (STEM & Arts) — Registration Code: SHS-01</option>
                        <option value="SHS 2 / Grade 11 - Advanced - Code: SHS-02">SHS 2 / Grade 11 (Advanced Secondary) — Registration Code: SHS-02</option>
                        <option value="SHS 3 / Grade 12 - Senior WASSCE - Code: SHS-03">SHS 3 / Grade 12 (Baccalaureate & WASSCE) — Registration Code: SHS-03</option>
                      </optgroup>
                      <optgroup label="TERTIARY / UNIVERSITY (Levels 100 - 400)">
                        <option value="University Level 100 - Freshman Year - Code: UNI-100">University Level 100 (Freshman Year) — Registration Code: UNI-100</option>
                        <option value="University Level 200 - Sophomore Year - Code: UNI-200">University Level 200 (Sophomore Year) — Registration Code: UNI-200</option>
                        <option value="University Level 300 - Junior Year - Code: UNI-300">University Level 300 (Junior Year) — Registration Code: UNI-300</option>
                        <option value="University Level 400 - Final Senior Year - Code: UNI-400">University Level 400 (Senior Degree Year) — Registration Code: UNI-400</option>
                      </optgroup>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Previous School Attended</label>
                    <input
                      type="text"
                      placeholder="e.g. St. Jude Preparatory Academy"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.previousSchool}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, previousSchool: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Previous Average GPA / Score</label>
                    <input
                      type="text"
                      placeholder="e.g. 3.92 / 4.0 or 88%"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.previousGpa}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, previousGpa: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px", marginBottom: "14px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Guardian Full Name</label>
                    <input
                      type="text"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.guardianName}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, guardianName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Guardian Phone Number</label>
                    <input
                      type="text"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.guardianPhone}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, guardianPhone: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Residential Home Address</label>
                    <input
                      type="text"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.residentialAddress}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, residentialAddress: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Emergency Contact</label>
                    <input
                      type="text"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={admissionForm.emergencyContact}
                      onChange={(e) => setAdmissionForm({ ...admissionForm, emergencyContact: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: "14px" }}>
                  <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                    Admission Statement, Specific Enquiries & Health / Dietary Notes
                  </label>
                  <textarea
                    rows={3}
                    className="filter-input"
                    style={{ width: "100%", lineHeight: "1.5" }}
                    placeholder="Enter any particular academic goals, sports preferences, medical conditions, or specific questions for the Headmaster..."
                    value={admissionForm.notes}
                    onChange={(e) => setAdmissionForm({ ...admissionForm, notes: e.target.value })}
                  />
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.85rem", color: "#94a3b8" }}>
                    <span>📎 Portfolio Attachment:</span>
                    <strong style={{ color: "#38bdf8" }}>
                      {admissionForm.documentAttached || "Optional — documents may be verified at the Admissions Office"}
                    </strong>
                  </div>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={admissionSubmitting}
                    style={{ padding: "10px 24px", fontSize: "0.95rem", background: "linear-gradient(135deg, #f59e0b, #d97706)" }}
                  >
                    {admissionSubmitting ? "Submitting Application..." : "🚀 Submit Application to Headmaster Pipeline"}
                  </button>
                </div>
              </form>

              {/* Submitted Applications Status Ledger */}
              <div className="workspace-title-row" style={{ marginTop: "1rem", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <h3 style={{ margin: "0 0 4px", color: "#f8fafc" }}>📂 My Submitted Applications & Enquiries Status</h3>
                  <p style={{ margin: 0, fontSize: "0.85rem", color: "#94a3b8" }}>
                    Live status tracking: Applications are reviewed and approved or rejected directly on the Headmaster Dashboard.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: "linear-gradient(135deg, #0284c7, #0369a1)", fontSize: "0.85rem", padding: "6px 14px" }}
                  onClick={() => {
                    const approvedApp = parentApplications.find((a) => ["APPROVED", "ENROLLED"].includes(String(a.stage || a.status || "").toUpperCase()));
                    if (!approvedApp) {
                      setFeedback({ type: "error", message: "An official admission letter becomes available once the Headmaster approves a submitted application." });
                      return;
                    }
                    setSelectedAdmissionForLetter(approvedApp);
                    setShowAdmissionLetterModal(true);
                  }}
                >
                  📄 Download Ward Admission Acceptance Letter
                </button>
              </div>

              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>App Ref #</th>
                      <th>Student Candidate</th>
                      <th>Target Class / Level</th>
                      <th>Date Submitted</th>
                      <th>Review Status</th>
                      <th>Headmaster Remarks</th>
                      <th>Official Document</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredApplications.length === 0 ? (
                      <tr>
                        <td colSpan="7" style={{ textAlign: "center", padding: "1.5rem", color: "#94a3b8" }}>
                          No admission applications submitted yet. Use the intake form above to apply.
                        </td>
                      </tr>
                    ) : (
                      filteredApplications.map((app) => {
                        const rawSt = String(app.stage || app.status || "PENDING_REVIEW").toUpperCase();
                        const isApproved = rawSt === "APPROVED" || rawSt === "ENROLLED";
                        const isRejected = rawSt === "REJECTED" || rawSt === "DENIED";
                        return (
                          <tr key={app.id}>
                            <td>
                              <span style={{ fontFamily: "monospace", color: "#f59e0b", fontWeight: "700" }}>
                                {app.applicationNumber || `ADM-${app.id}`}
                              </span>
                            </td>
                            <td>
                              <strong>{app.studentFirstName} {app.studentLastName}</strong>
                            </td>
                            <td>
                              <span className="role-portal-badge" style={{ color: "#38bdf8" }}>
                                {app.targetClass?.name || app.targetClassTier || `Grade Level ${app.targetGradeLevel || "—"}`}
                              </span>
                            </td>
                            <td>{app.createdAt ? new Date(app.createdAt).toLocaleDateString() : "—"}</td>
                            <td>
                              <span className={`badge-status ${isApproved ? "badge-present" : isRejected ? "badge-absent" : "badge-late"}`}>
                                {isApproved ? rawSt : isRejected ? "DENIED" : rawSt}
                              </span>
                            </td>
                            <td style={{ fontSize: "0.85rem", color: isRejected ? "#fca5a5" : "#cbd5e1" }}>
                              {app.rejectionReason || app.reviewerNotes || app.notes || (isApproved ? "Formally admitted. Class placement verified." : isRejected ? "Application declined by Headmaster executive board." : "Under administrative review by Headmaster.")}
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: "4px 8px", fontSize: "0.72rem", borderColor: "#38bdf8", color: "#38bdf8", fontWeight: "700", cursor: "pointer" }}
                                  onClick={() => navigateToDetail(navigate, "admission", app.applicationNumber || app.id, app, { returnTab: activeTab })}
                                >
                                  📁 View Intake File
                                </button>
                                {isApproved ? (
                                  <button
                                    type="button"
                                    className="btn-primary"
                                    style={{ padding: "4px 10px", fontSize: "0.72rem", background: "linear-gradient(135deg, #10b981, #059669)", fontWeight: "800" }}
                                    onClick={() => {
                                      setSelectedAdmissionForLetter(app);
                                      setShowAdmissionLetterModal(true);
                                    }}
                                  >
                                    📥 Download Admission Letter
                                  </button>
                                ) : isRejected ? (
                                  <span style={{ fontSize: "0.75rem", color: "#f87171", fontWeight: "700" }}>✕ Declined</span>
                                ) : (
                                  <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Pending Approval</span>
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

          {/* ======================================================== */}
          {/* TAB: EMERGENCY GUARDIAN LOCATOR (LIVE GOOGLE MAP)         */}
          {/* ======================================================== */}
          {activeTab === "locator" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📍</span> EMERGENCY GUARDIAN LOCATOR & LIVE GOOGLE MAP</h2>
                  <p>Real-time authentic Google Map GPS coordinate tracking for emergency response and student safety.</p>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className="role-action-btn"
                    style={{ background: "#38bdf8", color: "#0f172a", fontWeight: "700" }}
                    onClick={handleDetectLiveGPS}
                    disabled={guardianCoords.isLocating}
                  >
                    {guardianCoords.isLocating ? "📡 Acquiring GPS..." : "📡 Locate My Real GPS Beacon"}
                  </button>
                  <button
                    type="button"
                    className="role-action-btn logout"
                    onClick={handleTriggerEmergencyAlert}
                    disabled={emergencyDispatching}
                  >
                    {emergencyDispatching ? "🚨 Transmitting Alert..." : emergencyAlertSent ? "🚨 Send Follow-Up Alert" : "🚨 Dispatch Security Alert"}
                  </button>
                </div>
              </div>

              <GBSLiveMapMobileTracker systemContext="GBS Parent Guardian Live Map" compact={true} />

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.5rem" }}>
                {/* Left: Live Google Maps Embed (Rendered only from genuine device/persisted GPS coordinates) */}
                <div style={{ background: "rgba(15, 23, 42, 0.7)", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.08)", overflow: "hidden" }}>
                  <div style={{ padding: "12px 16px", background: "rgba(2, 6, 23, 0.8)", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span className="ticker-dot"></span>
                      <strong style={{ fontSize: "0.85rem", color: "#f8fafc" }}>LIVE GOOGLE MAP INTERACTIVE FEED</strong>
                    </div>
                    <span style={{ fontSize: "0.75rem", color: guardianCoords.lat !== null ? "#34d399" : "#fbbf24", fontWeight: "700" }}>
                      {guardianCoords.lat !== null ? "VERIFIED GPS LOCK" : "AWAITING GPS FIX"}
                    </span>
                  </div>

                  {guardianCoords.lat !== null && guardianCoords.lng !== null ? (
                    <>
                      <div style={{ position: "relative", width: "100%", height: "420px" }}>
                        <iframe
                          aria-label="Google Map Live Guardian Locator"
                          width="100%"
                          height="100%"
                          style={{ border: 0 }}
                          loading="lazy"
                          allowFullScreen
                          referrerPolicy="no-referrer-when-downgrade"
                          src={`https://maps.google.com/maps?q=${guardianCoords.lat},${guardianCoords.lng}&hl=en&z=15&output=embed`}
                        ></iframe>
                      </div>

                      <div style={{ padding: "12px 16px", background: "rgba(2, 6, 23, 0.9)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                        <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                          Lat: <strong>{Number(guardianCoords.lat).toFixed(4)}</strong>, Lng: <strong>{Number(guardianCoords.lng).toFixed(4)}</strong>
                        </span>
                        <div style={{ display: "flex", gap: "8px" }}>
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${guardianCoords.lat},${guardianCoords.lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-secondary"
                            style={{ padding: "4px 10px", fontSize: "0.75rem", textDecoration: "none" }}
                          >
                            🗺️ Open in Google Maps
                          </a>
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${guardianCoords.lat},${guardianCoords.lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-secondary"
                            style={{ padding: "4px 10px", fontSize: "0.75rem", textDecoration: "none", borderColor: "#38bdf8", color: "#38bdf8" }}
                          >
                            🧭 Get Route Directions
                          </a>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div style={{ padding: "3rem 1.5rem", textAlign: "center", color: "#94a3b8" }}>
                      <div style={{ fontSize: "2.4rem", marginBottom: "10px" }}>📡</div>
                      <strong style={{ display: "block", color: "#f8fafc", marginBottom: "6px" }}>No Device GPS Coordinates Shared Yet</strong>
                      <p style={{ fontSize: "0.85rem", maxWidth: "420px", margin: "0 auto 1rem" }}>
                        Click <strong>"Locate My Real GPS Beacon"</strong> above to share your genuine device GPS fix with the Headmaster Emergency Locator.
                      </p>
                      <button type="button" className="btn-primary" onClick={handleDetectLiveGPS} disabled={guardianCoords.isLocating}>
                        {guardianCoords.isLocating ? "📡 Acquiring GPS..." : "📡 Acquire Live Device GPS"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Right: Location Details & Guardian Metadata */}
                <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                  <div className="item-card" style={{ height: "auto" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px", gap: "8px", flexWrap: "wrap" }}>
                      <span className="role-portal-badge" style={{ color: "#38bdf8" }}>{guardianCoords.status}</span>
                      <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                        {guardianCoords.updatedAt ? `Synced: ${new Date(guardianCoords.updatedAt).toLocaleString()}` : "Not yet synced"}
                      </span>
                    </div>
                    <h3 style={{ margin: "4px 0", color: "#f8fafc" }}>{currentUser.firstName} {currentUser.lastName}</h3>
                    <p style={{ fontSize: "0.85rem", color: "#94a3b8", marginBottom: "12px" }}>Primary Verified Guardian / Registered Parent</p>

                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.85rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255, 255, 255, 0.05)", paddingBottom: "6px", gap: "10px" }}>
                        <span style={{ color: "#94a3b8" }}>📍 Physical Address / GPS:</span>
                        <strong style={{ color: "#f8fafc", textAlign: "right" }}>{guardianCoords.address}</strong>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255, 255, 255, 0.05)", paddingBottom: "6px" }}>
                        <span style={{ color: "#94a3b8" }}>📞 Emergency Mobile:</span>
                        <strong style={{ color: "#34d399" }}>{selectedChild?.emergencyPhone || currentUser?.phone || "Not provided on profile"}</strong>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255, 255, 255, 0.05)", paddingBottom: "6px" }}>
                        <span style={{ color: "#94a3b8" }}>🎓 Linked Ward / Student:</span>
                        <strong style={{ color: "#f8fafc" }}>
                          {selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName} (${selectedChild.grade || "Enrolled"})` : "No ward linked yet"}
                        </strong>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255, 255, 255, 0.05)", paddingBottom: "6px" }}>
                        <span style={{ color: "#94a3b8" }}>🛡️ Institution Campus:</span>
                        <strong style={{ color: "#38bdf8" }}>{reportSchoolName || getActiveSchoolName()}</strong>
                      </div>
                    </div>

                    {emergencyAlertHistory.length > 0 && (
                      <div style={{ marginTop: "1rem", padding: "10px", background: "rgba(239, 68, 68, 0.1)", borderRadius: "8px", border: "1px solid rgba(239, 68, 68, 0.3)", fontSize: "0.8rem", color: "#fca5a5" }}>
                        <strong>🚨 Logged Security Alerts ({emergencyAlertHistory.length}):</strong>
                        <div style={{ marginTop: "4px", color: "#f8fafc" }}>
                          Latest: {emergencyAlertHistory[0].id} — {new Date(emergencyAlertHistory[0].dispatchedAt).toLocaleString()} ({emergencyAlertHistory[0].status})
                        </div>
                      </div>
                    )}

                    <div style={{ marginTop: "1.25rem", padding: "10px", background: "rgba(56, 189, 248, 0.1)", borderRadius: "8px", border: "1px solid rgba(56, 189, 248, 0.2)", fontSize: "0.8rem", color: "#7dd3fc" }}>
                      ℹ️ <strong>Guardian GPS Transparency Notice:</strong> Live Google Map location is shared strictly when authorized and is accessible during campus emergency incidents by the Headmaster and Security Command for student handover protocols.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CHILD OVERVIEW */}
          {activeTab === "children" && !selectedChild && (
            <div className="role-workspace-card" style={{ textAlign: "center", padding: "3rem 1.5rem" }}>
              <div style={{ fontSize: "2.6rem", marginBottom: "0.75rem" }}>👨‍👩‍👧</div>
              <h2 style={{ margin: "0 0 8px", color: "#f8fafc" }}>No Linked Ward Found Yet</h2>
              <p style={{ color: "#94a3b8", maxWidth: "560px", margin: "0 auto 1.25rem", fontSize: "0.92rem" }}>
                Your parent account is active for <strong>{reportSchoolName || getActiveSchoolName()}</strong>, but no enrolled student has been formally linked by the Admissions Office yet. Submit a new student admission application or ask the School Secretary / Headmaster to link your existing ward.
              </p>
              <div style={{ display: "flex", justifyContent: "center", gap: "10px", flexWrap: "wrap" }}>
                <button type="button" className="btn-primary" onClick={() => setActiveTab("admissions")}>
                  📝 Submit Admission Application
                </button>
                <button type="button" className="btn-secondary" onClick={() => setActiveTab("communications")}>
                  💬 Message School Administration
                </button>
              </div>
            </div>
          )}

          {activeTab === "children" && selectedChild && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>👨‍👩‍👧</span> ACADEMIC RECORD: {String(selectedChild.firstName || "").toUpperCase()} {String(selectedChild.lastName || "").toUpperCase()}</h2>
                  <p>Comprehensive enrollment record, current class, and verified academic standing</p>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1rem" }}>
                <div className="item-card" style={{ display: "flex", gap: "16px", alignItems: "center" }}>
                  <div style={{
                    width: "84px",
                    height: "84px",
                    borderRadius: "12px",
                    overflow: "hidden",
                    border: "2px solid #a855f7",
                    flexShrink: 0,
                    boxShadow: "0 0 15px rgba(168, 85, 247, 0.35)",
                    background: "linear-gradient(135deg, #6366f1, #a855f7)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#fff",
                    fontSize: "1.9rem",
                    fontWeight: 900
                  }}>
                    {selectedChild.photo ? (
                      <img
                        src={selectedChild.photo}
                        alt={`${selectedChild.firstName} ${selectedChild.lastName}`}
                        style={{ width: "100%", height: "100%", objectFit: "cover" }}
                      />
                    ) : (
                      <span>{`${(selectedChild.firstName || "W").charAt(0)}${(selectedChild.lastName || "").charAt(0)}`.toUpperCase()}</span>
                    )}
                  </div>
                  <div>
                    <span className="role-portal-badge" style={{ color: "#34d399" }}>Verified Linked Ward</span>
                    <h3 style={{ margin: "4px 0" }}>{selectedChild.firstName} {selectedChild.lastName}</h3>
                    <p style={{ fontSize: "0.85rem", color: "#94a3b8", margin: "2px 0" }}>Class: <strong>{selectedChild.grade || selectedChild.class?.name || "Unassigned"}</strong></p>
                    <p style={{ fontSize: "0.85rem", color: "#94a3b8", margin: "2px 0" }}>Student ID: <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{wardFeeStatement?.student?.studentCode || `STU-${selectedChild.id || selectedChild.studentId}`}</strong></p>
                    <p style={{ fontSize: "0.85rem", color: "#94a3b8", margin: "2px 0" }}>Relationship: <strong style={{ color: "#10b981" }}>{selectedChild.relationship || "GUARDIAN"}</strong></p>
                  </div>
                </div>

                <div className="item-card">
                  <span className="role-portal-badge" style={{ color: "#3b82f6" }}>Classroom Faculty</span>
                  <h3 style={{ margin: "4px 0" }}>
                    {selectedChild.classTeacher?.name || facultyList[0]?.name || "Assigned Class Faculty"}
                  </h3>
                  <p style={{ fontSize: "0.85rem", color: "#94a3b8" }}>
                    Assigned Class: <strong>{selectedChild.grade || selectedChild.class?.name || "Pending Class Assignment"}</strong>
                  </p>
                  <p style={{ fontSize: "0.85rem", color: "#94a3b8" }}>
                    Faculty Contact: <strong>{selectedChild.classTeacher?.email || `${facultyList.length} Active Teacher(s) in Directory`}</strong>
                  </p>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ marginTop: "auto" }}
                    onClick={() => setActiveTab("communications")}
                  >
                    Send Teacher Direct Message →
                  </button>
                </div>

                <div className="item-card">
                  <span className="role-portal-badge" style={{ color: "#f59e0b" }}>Billing Snapshot ({currencyCode})</span>
                  <h3 style={{ margin: "4px 0" }}>
                    {totalDueSum > 0
                      ? `Balance Due: ${currencySymbol} ${totalDueSum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : `Cleared (${currencySymbol} 0.00)`}
                  </h3>
                  <p style={{ fontSize: "0.85rem", color: "#94a3b8" }}>
                    {childInvoices.length > 0
                      ? `${childInvoices.length} official invoice(s) on file${childInvoices[0]?.dueDate ? ` • Latest due: ${new Date(childInvoices[0].dueDate).toLocaleDateString()}` : ""}`
                      : "No outstanding invoices issued for this ward."}
                  </p>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ marginTop: "auto" }}
                    onClick={() => setActiveTab("fees")}
                  >
                    View Invoices & Pay →
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: ATTENDANCE & PUNCTUALITY */}
          {activeTab === "attendance" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📋</span> DAILY ATTENDANCE & PUNCTUALITY LOG</h2>
                  <p>Daily classroom check-in records for {selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName}` : "your linked ward"}</p>
                </div>
                <span className="badge-status badge-present">Attendance Rate: {attendancePctLabel}</span>
              </div>

              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Class Period</th>
                      <th>Status</th>
                      <th>Marked By</th>
                      <th>Notes / Excuses</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAttendance.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: "center", padding: "2.5rem", color: "#94a3b8" }}>
                          <div style={{ fontSize: "1.8rem", marginBottom: "0.4rem" }}>📅</div>
                          <strong style={{ display: "block", color: "#f8fafc" }}>No Attendance Records Found</strong>
                          <span style={{ fontSize: "0.85rem" }}>Daily attendance logs recorded by homeroom and course teachers will appear here.</span>
                        </td>
                      </tr>
                    ) : (
                      filteredAttendance.map((r) => (
                        <tr key={r.id}>
                          <td><strong>{r.date ? new Date(r.date).toLocaleDateString() : "—"}</strong></td>
                          <td>{r.subject?.name || "Full Day Roster"}</td>
                          <td><span className={`badge-status badge-${String(r.status || "present").toLowerCase()}`}>{r.status || "PRESENT"}</span></td>
                          <td>{r.markedBy ? `${r.markedBy.firstName || ""} ${r.markedBy.lastName || ""}`.trim() : "Faculty"}</td>
                          <td>{r.remarks || "Regular session"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: ACADEMIC GRADES & RESULTS SLIP DOWNLOAD */}
          {activeTab === "grades" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📄</span> SUBJECT GRADES, PERFORMANCE & OFFICIAL RESULTS SLIP</h2>
                  <p>Official verified term grades, cumulative GPA, and authenticated results slip for {selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName}` : "your linked ward"}</p>
                </div>
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontSize: "0.85rem", padding: "6px 14px" }}
                    onClick={() => setShowResultSlipModal(true)}
                  >
                    📥 Download Official Ward Results Slip (PDF/Print View)
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ borderColor: "#8b5cf6", color: "#c084fc", fontSize: "0.85rem", padding: "6px 14px" }}
                    onClick={() => setShowTranscriptModal(true)}
                  >
                    📜 Request Official Academic Transcript
                  </button>
                </div>
              </div>

              {/* Term Summary Strip */}
              <div style={{ background: "rgba(15, 23, 42, 0.65)", padding: "12px 18px", borderRadius: "10px", marginBottom: "1.25rem", border: "1px solid rgba(255, 255, 255, 0.08)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Class Enrolled (Headmaster Assigned):</span>
                  <div style={{ fontWeight: "700", color: "#34d399", fontSize: "0.95rem" }}>
                    {selectedChild?.grade || selectedChild?.class?.name || "Unassigned (Pending Placement)"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "20px", fontSize: "0.85rem", flexWrap: "wrap" }}>
                  <span>Term Status: <strong style={{ color: "#38bdf8" }}>{selectedChild?.termStatus || "CURRENT TERM ACTIVE"}</strong></span>
                  <span>Cumulative GPA: <strong style={{ color: "#34d399" }}>{computedGpa ? `${computedGpa} / 4.00` : "—"}</strong></span>
                  <span>Published Subjects: <strong style={{ color: "#fbbf24" }}>{childGrades.length}</strong></span>
                </div>
              </div>

              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Course Subject</th>
                      <th>Instructor</th>
                      <th>Classwork / CA</th>
                      <th>Exam Score</th>
                      <th>Total Mark</th>
                      <th>Letter Grade</th>
                      <th>Teacher Feedback</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGrades.length > 0 ? (
                      filteredGrades.map((g, idx) => (
                        <tr key={g.id || idx}>
                          <td><strong>{g.subject || g.courseName}</strong></td>
                          <td>{g.instructor || "Faculty Instructor"}</td>
                          <td>{g.caScore ?? "—"}</td>
                          <td>{g.examScore ?? "—"}</td>
                          <td><strong>{g.totalMark !== null && g.totalMark !== undefined ? `${g.totalMark}%` : "—"}</strong></td>
                          <td><strong style={{ color: "#10b981" }}>{g.letterGrade || "—"}</strong></td>
                          <td>{g.teacherFeedback || "Term performance logged."}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="7" style={{ textAlign: "center", padding: "2.5rem", color: "#94a3b8" }}>
                          <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>📊</div>
                          <strong style={{ display: "block", color: "#f8fafc", fontSize: "1rem" }}>No Terminal Exam Records Available Yet</strong>
                          <span style={{ fontSize: "0.85rem" }}>Official continuous assessment and end-of-term examination scores uploaded and published by teachers will appear here automatically.</span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Ward Official Academic Transcripts & Releases Section */}
              <div style={{ marginTop: "1.75rem", borderTop: "1px solid rgba(255, 255, 255, 0.1)", paddingTop: "1.25rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem", flexWrap: "wrap", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "1.2rem" }}>📜</span>
                    <h3 style={{ margin: 0, fontSize: "1rem", color: "#c084fc" }}>Official Academic Transcripts (Head of Academics Routing)</h3>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #8b5cf6, #7c3aed)", fontSize: "0.8rem", padding: "5px 12px" }}
                    onClick={() => setShowTranscriptModal(true)}
                  >
                    + Request Official Transcript
                  </button>
                </div>

                {parentTranscriptRequests.length === 0 ? (
                  <div style={{ background: "rgba(15, 23, 42, 0.5)", padding: "14px", borderRadius: "8px", border: "1px dashed rgba(255, 255, 255, 0.15)", textAlign: "center", color: "#94a3b8", fontSize: "0.85rem" }}>
                    No transcript requests placed yet. Click <strong>"Request Official Transcript"</strong> to route an authenticated request to the Head of Academics.
                  </div>
                ) : (
                  <div className="role-table-responsive">
                    <table className="role-table" style={{ fontSize: "0.83rem" }}>
                      <thead>
                        <tr>
                          <th>Tracking #</th>
                          <th>Ward</th>
                          <th>Purpose & Institution</th>
                          <th>Format</th>
                          <th>Status</th>
                          <th>Digital Release / Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parentTranscriptRequests.map((req) => (
                          <tr key={req.id}>
                            <td style={{ fontFamily: "monospace", color: "#38bdf8" }}>{req.trackingNumber || `GBS-TRN-${req.id}`}</td>
                            <td><strong>{req.studentName}</strong></td>
                            <td>
                              <div>{req.purpose}</div>
                              <small style={{ color: "#94a3b8" }}>{req.institutionName}</small>
                            </td>
                            <td><span className="role-badge role-badge-secondary">{req.deliveryType || "DIGITAL_SEALED"}</span></td>
                            <td>
                              {req.status === "RELEASED_TO_PARENT" ? (
                                <span className="role-badge" style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", border: "1px solid #10b981" }}>
                                  ✓ RELEASED BY HEAD OF ACADEMICS
                                </span>
                              ) : (
                                <span className="role-badge" style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fbbf24", border: "1px solid #f59e0b" }}>
                                  ⏳ PENDING HEAD OF ACADEMICS RELEASE
                                </span>
                              )}
                            </td>
                            <td>
                              {req.status === "RELEASED_TO_PARENT" ? (
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontSize: "0.78rem", padding: "4px 10px", cursor: "pointer" }}
                                  onClick={() => navigateToDetail(navigate, "report", req.id || req.purpose, req, { returnTab: activeTab })}
                                >
                                  📜 View & Print Sealed Transcript
                                </button>
                              ) : (
                                <span style={{ fontSize: "0.75rem", color: "#94a3b8", fontStyle: "italic" }}>
                                  Awaiting Academic Directorate Seal
                                </span>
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

          {/* TAB 4: FEES & BILLING (TUITION + HOSTEL FEES INTEGRATED & TERM-BY-TERM BREAKDOWN) */}
          {activeTab === "fees" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>💳</span> SCHOOL TUITION, HOSTEL FEES & TERM-BY-TERM BILLING</h2>
                  <p>Itemized academic breakdown showing exact terms and semesters with cleared, overdue, or pending fees.</p>
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Institutional Currency:</span>
                  <span className="role-portal-badge" style={{ color: "#38bdf8", fontWeight: "800" }}>{currencySymbol}</span>
                </div>
              </div>

              {/* Exact Unpaid Term / Semester Advisory Notice */}
              <div
                style={{
                  background: childInvoices.some((i) => i.status !== "PAID") ? "rgba(239, 68, 68, 0.12)" : "rgba(16, 185, 129, 0.1)",
                  border: `2px solid ${childInvoices.some((i) => i.status !== "PAID") ? "#ef4444" : "#10b981"}`,
                  borderRadius: "12px",
                  padding: "16px 20px",
                  marginBottom: "1.5rem",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "14px"
                }}
              >
                <span style={{ fontSize: "1.8rem", lineHeight: 1 }}>{childInvoices.some((i) => i.status !== "PAID") ? "⚠️" : "✅"}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px", flexWrap: "wrap", gap: "6px" }}>
                    <strong style={{ color: childInvoices.some((i) => i.status !== "PAID") ? "#f87171" : "#34d399", fontSize: "0.95rem", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                      {childInvoices.some((i) => i.status !== "PAID") ? "UNPAID TERMS & SEMESTERS ADVISORY NOTICE" : "INSTITUTIONAL FINANCIAL CLEARANCE VERIFIED"}
                    </strong>
                    <span style={{ background: childInvoices.some((i) => i.status !== "PAID") ? "#ef4444" : "#10b981", color: "#fff", padding: "2px 8px", borderRadius: "4px", fontSize: "0.75rem", fontWeight: "800" }}>
                      {childInvoices.some((i) => i.status !== "PAID") ? "ACTION REQUIRED" : "100% CLEARED"}
                    </span>
                  </div>
                  <p style={{ margin: "4px 0", color: "#f1f5f9", fontSize: "0.88rem", lineHeight: "1.5" }}>
                    {childInvoices.some((i) => i.status !== "PAID") ? (
                      <>Student <strong>{selectedChild?.firstName} {selectedChild?.lastName}</strong> has outstanding term fee balances. Please settle to ensure uninterrupted student portal and examination clearance.</>
                    ) : (
                      <>Account is currently in good financial standing for <strong>{selectedChild?.firstName || "your registered ward"} {selectedChild?.lastName || ""}</strong>. All terminal examination results slips and promotion dossiers are unlocked.</>
                    )}
                  </p>
                </div>
              </div>

              {/* Dynamic Term-by-Term Fee Breakdown (Strictly computed from real server invoices — zero hardcoded arrears) */}
              {termFeeSummaries.length > 0 ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem", marginBottom: "1.75rem" }}>
                  {termFeeSummaries.map((tg) => {
                    const isCleared = tg.balanceDue <= 0;
                    return (
                      <div
                        key={tg.term}
                        style={{
                          background: isCleared ? "rgba(16, 185, 129, 0.08)" : "rgba(239, 68, 68, 0.08)",
                          border: `1.5px solid ${isCleared ? "rgba(16, 185, 129, 0.45)" : "rgba(239, 68, 68, 0.65)"}`,
                          borderRadius: "12px",
                          padding: "1.25rem",
                          position: "relative"
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", gap: "8px", flexWrap: "wrap" }}>
                          <span style={{ fontWeight: "800", color: isCleared ? "#34d399" : "#f87171", fontSize: "0.95rem" }}>{tg.term}</span>
                          <span style={{ background: isCleared ? "#10b981" : "#ef4444", color: isCleared ? "#022c22" : "#ffffff", padding: "3px 10px", borderRadius: "999px", fontSize: "0.72rem", fontWeight: "800" }}>
                            {isCleared ? "✅ CLEARED" : "⚠️ BALANCE DUE"}
                          </span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", color: "#cbd5e1", marginBottom: "4px" }}>
                          <span>Total Billed ({tg.items.length} invoice{tg.items.length === 1 ? "" : "s"}):</span>
                          <strong>{currencySymbol}{tg.totalBilled.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", color: "#cbd5e1", marginBottom: "8px" }}>
                          <span>Total Paid:</span>
                          <strong style={{ color: "#34d399" }}>{currencySymbol}{tg.totalPaid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                        </div>
                        <hr style={{ borderColor: isCleared ? "rgba(16, 185, 129, 0.2)" : "rgba(239, 68, 68, 0.3)", margin: "8px 0" }} />
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: isCleared ? "0" : "10px" }}>
                          <span style={{ fontSize: "0.85rem", color: isCleared ? "#94a3b8" : "#fca5a5" }}>Term Balance Due:</span>
                          <strong style={{ fontSize: "1.15rem", color: isCleared ? "#34d399" : "#f87171" }}>
                            {currencySymbol}{tg.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </strong>
                        </div>
                        {!isCleared && (
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ width: "100%", padding: "8px 14px", fontSize: "0.85rem", background: "linear-gradient(135deg, #ef4444, #dc2626)", border: "none" }}
                            onClick={() => {
                              const openInv = tg.items.find((i) => Number(i.balanceDue || 0) > 0) || tg.items[0];
                              if (openInv) setGatewayPaymentTarget(openInv);
                            }}
                          >
                            💳 Settle {tg.term} Balance ({currencySymbol}{tg.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ background: "rgba(15, 23, 42, 0.5)", border: "1px dashed rgba(148, 163, 184, 0.3)", borderRadius: "12px", padding: "1.25rem", marginBottom: "1.5rem", textAlign: "center", color: "#94a3b8", fontSize: "0.88rem" }}>
                  No term invoices have been issued yet for <strong>{selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName}` : "your linked ward"}</strong>. Official bills issued by the School Accountant will appear here automatically.
                </div>
              )}

              {/* Official School Receiving Account & School MoMo Banner */}
              {wardFeeStatement?.schoolReceivingAccounts && (
                <div style={{ background: "rgba(16, 185, 129, 0.08)", border: "1.5px solid rgba(16, 185, 129, 0.38)", borderRadius: "12px", padding: "14px 16px", marginBottom: "1.25rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                    <strong style={{ color: "#34d399", fontSize: "0.88rem" }}>
                      🏛️ OFFICIAL SCHOOL RECEIVING ACCOUNT &amp; MOMO (VERIFIED FOR PARENT &amp; STUDENT SELF-PAYMENTS)
                    </strong>
                    <span style={{ fontSize: "0.75rem", color: "#a7f3d0", fontWeight: 700 }}>
                      Ward Payee: {wardFeeStatement.student?.fullName} ({wardFeeStatement.student?.studentCode})
                    </span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "10px" }}>
                    <div style={{ background: "rgba(2, 6, 23, 0.55)", borderRadius: "10px", padding: "10px 12px", border: "1px solid rgba(250, 204, 21, 0.35)" }}>
                      <div style={{ fontSize: "0.7rem", color: "#fbbf24", fontWeight: 800, textTransform: "uppercase" }}>📱 Official School Mobile Money (MoMo)</div>
                      {wardFeeStatement.schoolReceivingAccounts.momo?.configured ? (
                        <>
                          <div style={{ fontSize: "0.96rem", fontWeight: 900, color: "#fff", fontFamily: "monospace", marginTop: "3px" }}>{wardFeeStatement.schoolReceivingAccounts.momo.number}</div>
                          <div style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>
                            {wardFeeStatement.schoolReceivingAccounts.momo.network} • {wardFeeStatement.schoolReceivingAccounts.momo.accountName}
                          </div>
                        </>
                      ) : (
                        <div style={{ fontSize: "0.78rem", color: "#cbd5e1", marginTop: "3px" }}>Processed via verified school MoMo gateway.</div>
                      )}
                    </div>
                    <div style={{ background: "rgba(2, 6, 23, 0.55)", borderRadius: "10px", padding: "10px 12px", border: "1px solid rgba(56, 189, 248, 0.35)" }}>
                      <div style={{ fontSize: "0.7rem", color: "#38bdf8", fontWeight: 800, textTransform: "uppercase" }}>🏦 Official School Bank Account</div>
                      {wardFeeStatement.schoolReceivingAccounts.bank?.configured ? (
                        <>
                          <div style={{ fontSize: "0.96rem", fontWeight: 900, color: "#fff", fontFamily: "monospace", marginTop: "3px" }}>{wardFeeStatement.schoolReceivingAccounts.bank.bankAccountNumber}</div>
                          <div style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>
                            {wardFeeStatement.schoolReceivingAccounts.bank.bankName}{wardFeeStatement.schoolReceivingAccounts.bank.bankBranch ? ` (${wardFeeStatement.schoolReceivingAccounts.bank.bankBranch})` : ""} • {wardFeeStatement.schoolReceivingAccounts.bank.bankAccountName}
                          </div>
                        </>
                      ) : (
                        <div style={{ fontSize: "0.78rem", color: "#cbd5e1", marginTop: "3px" }}>Configured by School Accountant Office.</div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Comprehensive Invoice Ledger */}
              <div style={{ marginBottom: "1rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <h3 style={{ fontSize: "1rem", color: "#f8fafc", margin: 0 }}>📋 Detailed Invoices & Receipts Ledger</h3>
                <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                  Filtered for: {selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName} (${selectedChild.grade || "Enrolled"})` : "Registered Ward"}
                </span>
              </div>

              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Invoice #</th>
                      <th>Term / Semester</th>
                      <th>Fee Category & Description</th>
                      <th>Gross Amount</th>
                      <th>Amount Paid</th>
                      <th>Balance Due</th>
                      <th>Due Date</th>
                      <th>Payment Status</th>
                      <th>Settle Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvoices.length === 0 ? (
                      <tr>
                        <td colSpan="9" style={{ textAlign: "center", padding: "2.5rem 1rem", color: "#94a3b8" }}>
                          <div style={{ fontSize: "1.5rem", marginBottom: "0.5rem" }}>💳</div>
                          <div style={{ fontWeight: 700 }}>No Outstanding Invoices Issued</div>
                          <div style={{ fontSize: "0.82rem", color: "#64748b" }}>Official tuition bills and hostel fee statements issued by the school will appear here.</div>
                        </td>
                      </tr>
                    ) : (
                      filteredInvoices.map((inv) => {
                        const grossAmt = Number(inv.netAmount ?? inv.amount ?? 0);
                        const paidAmt = Number(inv.paidAmount ?? 0);
                        const balDue = Math.max(0, Number(inv.balanceDue ?? (grossAmt - paidAmt)));
                        return (
                        <tr key={inv.id}>
                          <td><strong style={{ fontFamily: "monospace" }}>{inv.invoiceNumber || `INV-${inv.id}`}</strong></td>
                          <td><span className="role-portal-badge">{inv.academicTerm || inv.term || "Current Term"}</span></td>
                          <td>{inv.title || "School Tuition & Fees"}</td>
                          <td>{currencySymbol}{grossAmt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td style={{ color: "#10b981" }}>{currencySymbol}{paidAmt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td style={{ color: balDue > 0 ? "#f87171" : "#94a3b8", fontWeight: "800" }}>
                            {currencySymbol}{balDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td>{inv.dueDate ? new Date(inv.dueDate).toLocaleDateString() : "—"}</td>
                          <td>
                            <span className={`badge-status ${balDue === 0 ? "badge-present" : "badge-absent"}`} style={{ fontWeight: 800, fontSize: "0.78rem" }}>
                              {inv.status || (balDue === 0 ? `PAID` : `UNPAID`)}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: "6px 10px", fontSize: "0.75rem", borderColor: "#38bdf8", color: "#38bdf8", cursor: "pointer" }}
                                onClick={() => navigateToDetail(navigate, "invoice", inv.invoiceNumber || inv.id, inv, { returnTab: activeTab })}
                              >
                                🔍 View
                              </button>
                              {balDue > 0 ? (
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                  onClick={() => setGatewayPaymentTarget({ ...inv, balanceDue: balDue })}
                                >
                                  💳 Settle Balance
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                  onClick={() => navigateToDetail(navigate, "receipt", inv.invoiceNumber || inv.id, inv, { returnTab: activeTab })}
                                >
                                  📥 Receipt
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
              {/* Live Verified Payments & Receipts History (Parent + Student Self-Payments) */}
              <div style={{ marginTop: "1.75rem", marginBottom: "0.75rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <h3 style={{ fontSize: "1rem", color: "#f8fafc", margin: 0 }}>🧾 Verified Payments &amp; Receipts Ledger (Parent &amp; Ward Self-Payments)</h3>
                <span style={{ fontSize: "0.78rem", color: "#a7f3d0", fontWeight: 700 }}>
                  {(wardFeeStatement?.transactions || []).length} Verified Record(s) Synced with Accountant
                </span>
              </div>
              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Receipt # &amp; Ref</th>
                      <th>Date</th>
                      <th>Paid By</th>
                      <th>Student Payee Reference</th>
                      <th>School Account / MoMo</th>
                      <th>Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(wardFeeStatement?.transactions || []).length === 0 ? (
                      <tr>
                        <td colSpan="7" style={{ textAlign: "center", padding: "18px", color: "#94a3b8" }}>
                          No verified online/bank fee payments recorded yet. Payments made by you or by your ward from the Student Dashboard appear here automatically.
                        </td>
                      </tr>
                    ) : (
                      (wardFeeStatement?.transactions || []).map((tx) => {
                        const isSelf = tx.paidByRole === "STUDENT";
                        const isParent = tx.paidByRole === "PARENT";
                        return (
                          <tr key={tx.id || tx.reference}>
                            <td>
                              <strong style={{ fontFamily: "monospace", color: "#38bdf8", display: "block" }}>{tx.receiptNumber || "—"}</strong>
                              <span style={{ fontFamily: "monospace", fontSize: "0.72rem", color: "#94a3b8" }}>{tx.reference || tx.transactionRef}</span>
                            </td>
                            <td style={{ fontSize: "0.78rem", color: "#cbd5e1", whiteSpace: "nowrap" }}>
                              {new Date(tx.paidAt || tx.createdAt || Date.now()).toLocaleString()}
                            </td>
                            <td>
                              <span style={{
                                display: "inline-block",
                                padding: "3px 8px",
                                borderRadius: "6px",
                                fontSize: "0.72rem",
                                fontWeight: 800,
                                background: isSelf ? "rgba(56, 189, 248, 0.2)" : isParent ? "rgba(168, 85, 247, 0.2)" : "rgba(16, 185, 129, 0.2)",
                                color: isSelf ? "#38bdf8" : isParent ? "#c084fc" : "#34d399"
                              }}>
                                {isSelf ? "🎓 Student (Self)" : isParent ? "👨‍👩‍👧 Parent" : (tx.paidByLabel || "Finance Office")}
                              </span>
                              <div style={{ fontSize: "0.74rem", color: "#e2e8f0", marginTop: "2px" }}>{tx.paidByName || "Verified Payer"}</div>
                            </td>
                            <td style={{ fontSize: "0.78rem", color: "#fbbf24", fontWeight: 700 }}>{tx.payeeReference || "—"}</td>
                            <td style={{ fontSize: "0.76rem", color: "#a7f3d0" }}>{tx.destinationAccountSummary || "Official School Account"}</td>
                            <td style={{ color: "#34d399", fontWeight: 900 }}>{tx.currency || currencyCode} {Number(tx.amountPaid || 0).toFixed(2)}</td>
                            <td>
                              <span className={`badge-status ${tx.gatewayStatus === "SUCCESSFUL" ? "badge-present" : "badge-absent"}`}>
                                {tx.gatewayStatus === "SUCCESSFUL" ? "✓ Confirmed" : tx.gatewayStatus}
                              </span>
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

          {/* TAB 5: COMMUNICATIONS - DIRECT CONVERSATIONS WITH EDUCATORS */}
          {activeTab === "communications" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>💬</span> DIRECT COMMUNICATION WITH EDUCATORS</h2>
                  <p>Send direct messages to class teachers and receive synchronized replies regarding {selectedChild?.firstName || "your ward"}.</p>
                </div>
                <span className="role-portal-badge" style={{ color: "#10b981" }}>
                  🟢 LIVE BI-DIRECTIONAL DISPATCH
                </span>
              </div>

              {/* Message Composer */}
              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "1.5rem", borderRadius: "14px", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "2rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", gap: "10px" }}>
                  <h3 style={{ fontSize: "1rem", color: "#f8fafc", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>✉️</span> Compose Dispatch to Educator
                  </h3>

                  {/* Mode Selector Tabs */}
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="button"
                      onClick={() => setParentCommMode("TEXT")}
                      style={{
                        padding: "6px 14px",
                        borderRadius: "8px",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        background: parentCommMode === "TEXT" ? "rgba(56, 189, 248, 0.2)" : "rgba(15, 23, 42, 0.6)",
                        border: `1px solid ${parentCommMode === "TEXT" ? "#38bdf8" : "rgba(255, 255, 255, 0.1)"}`,
                        color: parentCommMode === "TEXT" ? "#38bdf8" : "#cbd5e1"
                      }}
                    >
                      ✍️ Written Inquiry
                    </button>
                    <button
                      type="button"
                      onClick={() => setParentCommMode("VOICE")}
                      style={{
                        padding: "6px 14px",
                        borderRadius: "8px",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        background: parentCommMode === "VOICE" ? "rgba(236, 72, 153, 0.2)" : "rgba(15, 23, 42, 0.6)",
                        border: `1px solid ${parentCommMode === "VOICE" ? "#ec4899" : "rgba(255, 255, 255, 0.1)"}`,
                        color: parentCommMode === "VOICE" ? "#f472b6" : "#cbd5e1"
                      }}
                    >
                      🎙️ Voice Note to Teacher
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "8px", marginBottom: "1rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => setMessageRecipientType("TEACHER")}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "8px",
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      background: messageRecipientType === "TEACHER" ? "rgba(16, 185, 129, 0.2)" : "rgba(15, 23, 42, 0.6)",
                      border: `1px solid ${messageRecipientType === "TEACHER" ? "#10b981" : "rgba(255, 255, 255, 0.12)"}`,
                      color: messageRecipientType === "TEACHER" ? "#34d399" : "#cbd5e1"
                    }}
                  >
                    👨‍🏫 Class Teacher / Faculty
                  </button>
                  <button
                    type="button"
                    onClick={() => setMessageRecipientType("ADMIN")}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "8px",
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      background: messageRecipientType === "ADMIN" ? "rgba(245, 158, 11, 0.2)" : "rgba(15, 23, 42, 0.6)",
                      border: `1px solid ${messageRecipientType === "ADMIN" ? "#f59e0b" : "rgba(255, 255, 255, 0.12)"}`,
                      color: messageRecipientType === "ADMIN" ? "#fbbf24" : "#cbd5e1"
                    }}
                  >
                    🏛️ Headmaster &amp; School Admin Desk
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
                  {messageRecipientType === "TEACHER" && (
                    <div>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Select Educator / Faculty Member *
                      </label>
                      <select
                        className="filter-select"
                        style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                        value={selectedTeacherId}
                        onChange={(e) => setSelectedTeacherId(e.target.value)}
                      >
                        {facultyList.length === 0 ? (
                          <option value="">School Faculty Inbox</option>
                        ) : (
                          facultyList.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} — {f.role}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>
                      Message Subject *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Mathematics Progress, Homework Support, Zoom PTA request"
                      className="filter-input"
                      style={{ width: "100%", padding: "9px 12px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px" }}
                      value={teacherMsgSubject}
                      onChange={(e) => setTeacherMsgSubject(e.target.value)}
                    />
                  </div>
                </div>

                {parentCommMode === "VOICE" ? (
                  <div>
                    <VoiceNoteRecorder
                      role="PARENT"
                      onSendVoiceNote={handleSendParentVoiceNote}
                    />
                  </div>
                ) : (
                  <form onSubmit={handleSendTeacherMessage}>
                    <div style={{ marginBottom: "1rem" }}>
                      <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>
                        Message Content regarding {selectedChild?.firstName || "your ward"} *
                      </label>
                      <textarea
                        rows={4}
                        required
                        placeholder={`Write your inquiry or question regarding ${selectedChild?.firstName || "your ward"}...`}
                        className="filter-input"
                        style={{ width: "100%", padding: "10px 14px", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#f8fafc", borderRadius: "8px", resize: "vertical" }}
                        value={teacherMsg}
                        onChange={(e) => setTeacherMsg(e.target.value)}
                      />
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                      <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                        🔒 Messages are persisted on the server and synced across all devices.
                      </span>
                      <button type="submit" className="btn-primary" disabled={loading} style={{ padding: "9px 22px", fontSize: "0.9rem" }}>
                        {messageRecipientType === "ADMIN" ? "📤 Dispatch Inquiry to Headmaster" : "📤 Dispatch Message to Teacher"}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Universal Institutional Voice Bulletins & Broadcasts */}
              {universalVoiceNotes.length > 0 && (
                <div style={{ marginBottom: "2rem", background: "rgba(15, 23, 42, 0.7)", borderRadius: "14px", padding: "1.25rem", border: "1px solid rgba(236, 72, 153, 0.3)" }}>
                  <h3 style={{ margin: "0 0 10px", color: "#f472b6", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>🎙️</span> OFFICIAL INSTITUTIONAL AUDIO BULLETINS ({universalVoiceNotes.length})
                  </h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    {universalVoiceNotes.slice(0, 4).map((vn, vIdx) => (
                      <div key={vn.id || vIdx} style={{ background: "rgba(2, 6, 23, 0.5)", borderRadius: "10px", padding: "12px", border: "1px solid rgba(255, 255, 255, 0.08)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                          <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#38bdf8" }}>
                            {vn.subject || vn.senderName || "School Bulletin"}
                          </span>
                          <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>{vn.timestamp || vn.sentAt || "Recent"}</span>
                        </div>
                        {vn.voiceNote && (
                          <VoiceNotePlayer
                            voiceNote={vn.voiceNote}
                            senderName={vn.senderName || "Office of the Headmaster"}
                            senderRole={vn.senderRole || "ADMIN"}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Conversation Threads History */}
              <div>
                <h3 style={{ fontSize: "1.05rem", color: "#f8fafc", margin: "0 0 1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>📬</span> Message History & Responses ({filteredThreads.length})
                </h3>

                {filteredThreads.length === 0 ? (
                  <div style={{ padding: "2rem", textAlign: "center", background: "rgba(15, 23, 42, 0.4)", borderRadius: "10px", color: "#94a3b8" }}>
                    No messages sent yet. Use the composer above to communicate directly with your ward's teachers or the Headmaster.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                    {filteredThreads.map((thread) => (
                      <div
                        key={thread.id}
                        style={{
                          background: "rgba(15, 23, 42, 0.8)",
                          border: "1px solid rgba(255, 255, 255, 0.1)",
                          borderRadius: "12px",
                          padding: "1.25rem",
                          boxShadow: "0 4px 15px rgba(0, 0, 0, 0.2)"
                        }}
                      >
                        {/* Thread Header */}
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
                          <div>
                            <span style={{ fontSize: "0.75rem", background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", padding: "2px 8px", borderRadius: "4px", fontWeight: "700" }}>
                              TO: {thread.recipientTeacher}
                            </span>
                            <h4 style={{ margin: "6px 0 2px", color: "#f8fafc", fontSize: "1rem" }}>
                              {thread.subject}
                            </h4>
                            <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                              Ward: <strong>{thread.studentName}</strong> • Sent: {thread.timestamp}
                            </span>
                          </div>

                          <span
                            style={{
                              fontSize: "0.75rem",
                              fontWeight: "700",
                              padding: "4px 10px",
                              borderRadius: "999px",
                              background: thread.replies && thread.replies.length > 0 ? "rgba(16, 185, 129, 0.2)" : "rgba(245, 158, 11, 0.2)",
                              color: thread.replies && thread.replies.length > 0 ? "#34d399" : "#fbbf24"
                            }}
                          >
                            {thread.replies && thread.replies.length > 0
                              ? (thread.recipientType === "ADMIN" ? "✅ REPLIED BY HEADMASTER" : "✅ REPLIED BY TEACHER")
                              : "⏳ AWAITING REPLY"}
                          </span>
                        </div>

                        {/* Parent Initial Message */}
                        <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "12px 16px", borderRadius: "8px", marginBottom: "12px" }}>
                          <div style={{ fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px", display: "flex", justifyContent: "space-between" }}>
                            <span><strong>You (Parent)</strong> wrote:</span>
                          </div>
                          {thread.voiceNote ? (
                            <VoiceNotePlayer
                              voiceNote={thread.voiceNote}
                              senderName="You (Parent)"
                              senderRole="PARENT"
                              isSender={true}
                            />
                          ) : (
                            <p style={{ margin: 0, color: "#e2e8f0", fontSize: "0.9rem", lineHeight: "1.5" }}>
                              {thread.content}
                            </p>
                          )}
                        </div>

                        {/* Educator / Administration Replies */}
                        {thread.replies && thread.replies.length > 0 ? (
                          <div style={{ marginLeft: "1.5rem", borderLeft: "3px solid #10b981", paddingLeft: "1rem" }}>
                            <span style={{ fontSize: "0.75rem", color: "#34d399", fontWeight: "700", textTransform: "uppercase" }}>
                              {thread.recipientType === "ADMIN" ? "Headmaster / School Admin Response:" : "Teacher Response:"}
                            </span>
                            {thread.replies.map((rep, rIdx) => (
                              <div key={rIdx} style={{ background: "rgba(16, 185, 129, 0.08)", border: "1px solid rgba(16, 185, 129, 0.25)", padding: "12px 14px", borderRadius: "8px", marginTop: "6px" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "#a7f3d0", marginBottom: "4px" }}>
                                  <strong>{rep.sender}</strong>
                                  <span>{rep.timestamp}</span>
                                </div>
                                <p style={{ margin: 0, color: "#f8fafc", fontSize: "0.9rem", lineHeight: "1.5" }}>
                                  {rep.text}
                                </p>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div style={{ padding: "8px 12px", background: "rgba(245, 158, 11, 0.05)", borderRadius: "6px", fontSize: "0.78rem", color: "#fbbf24" }}>
                            ⏳ {thread.recipientType === "ADMIN" ? "The Headmaster's Office" : "The teacher"} has received your message and will reply shortly. Check back here for synchronized updates.
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: SCHEDULED PARENT-TEACHER CONFERENCES & LIVE VOICE / VIDEO CALLS */}
          {activeTab === "meetings" && (
            <div className="role-workspace-card">
              <LiveCallLauncherAndReceiver
                variant="FULL_STUDIO"
                userRole="PARENT"
                currentUser={currentUser}
                onFeedback={handleChildFeedback}
              />
              <div className="workspace-title-row">
                <div>
                  <h2><span>💻</span> PARENT-TEACHER VIRTUAL CONFERENCES & ARCHIVES</h2>
                  <p>Direct virtual meeting rooms for parent-teacher progress evaluations, counseling, and historical meeting archives.</p>
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", background: "rgba(15, 23, 42, 0.8)", padding: "3px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.1)" }}>
                    <button
                      type="button"
                      className={`role-tab-btn ${meetingViewMode === "ACTIVE" ? "active" : ""}`}
                      style={{ padding: "5px 12px", fontSize: "0.8rem", borderRadius: "6px" }}
                      onClick={() => setMeetingViewMode("ACTIVE")}
                    >
                      📅 Active Conferences ({meetings.length})
                    </button>
                    <button
                      type="button"
                      className={`role-tab-btn ${meetingViewMode === "ARCHIVED" ? "active" : ""}`}
                      style={{ padding: "5px 12px", fontSize: "0.8rem", borderRadius: "6px" }}
                      onClick={() => setMeetingViewMode("ARCHIVED")}
                    >
                      📁 Concluded & Archived ({archivedMeetings.length})
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "6px 14px", fontSize: "0.8rem" }}
                    onClick={fetchParentMeetings}
                  >
                    🔄 Refresh Scheduled Links
                  </button>
                </div>
              </div>

              {/* Working Zoom Links Guidance Banner */}
              <div style={{ background: "rgba(56, 189, 248, 0.1)", border: "1px solid rgba(56, 189, 248, 0.3)", borderRadius: "10px", padding: "12px 16px", marginBottom: "1.5rem", display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "1.4rem" }}>ℹ️</span>
                <span style={{ fontSize: "0.85rem", color: "#bae6fd" }}>
                  All Zoom conference links open directly in a new secure window. You may join directly via your browser or the Zoom Desktop/Mobile client using the Meeting ID and Passcode provided. Concluded meetings can be archived for institutional record-keeping.
                </span>
              </div>

              {meetingViewMode === "ACTIVE" ? (
                filteredMeetings.length === 0 ? (
                  <div style={{ padding: "2.5rem", textAlign: "center", background: "rgba(15, 23, 42, 0.4)", borderRadius: "12px", color: "#94a3b8" }}>
                    <p style={{ margin: 0, fontSize: "0.95rem" }}>No active conferences currently scheduled. Check back or view archived sessions.</p>
                  </div>
                ) : (
                  <div className="card-grid-3">
                    {filteredMeetings.map((m) => {
                      const safeUrl = formatMeetingUrl(m.meetingUrl, m.passcode, m.meetingId);
                      return (
                        <div
                          key={m.id}
                          className="item-card"
                          style={{
                            background: "rgba(15, 23, 42, 0.8)",
                            border: "1px solid rgba(56, 189, 248, 0.2)",
                            borderRadius: "12px",
                            padding: "1.25rem",
                            display: "flex",
                            flexDirection: "column",
                            gap: "10px"
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span className="role-portal-badge" style={{ color: "#38bdf8", fontWeight: "800" }}>
                              📹 {m.platform || "ZOOM"}
                            </span>
                            <span style={{ fontSize: "0.72rem", background: "rgba(16, 185, 129, 0.15)", color: "#34d399", padding: "2px 8px", borderRadius: "4px", fontWeight: "700" }}>
                              {m.status || "CONFIRMED"}
                            </span>
                          </div>

                          <h3 style={{ margin: "2px 0", fontSize: "1rem", color: "#f8fafc" }}>{m.title}</h3>

                          <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                            <div><strong>Host:</strong> {m.hostName || "Classroom Teacher"}</div>
                            <div><strong>Date & Time:</strong> {new Date(m.startTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</div>
                            <div><strong>Duration:</strong> {m.durationMinutes || 45} minutes</div>
                          </div>

                          {m.agenda && (
                            <p style={{ fontSize: "0.8rem", color: "#cbd5e1", margin: 0, background: "rgba(255, 255, 255, 0.03)", padding: "8px 10px", borderRadius: "6px" }}>
                              {m.agenda}
                            </p>
                          )}

                          <div style={{ background: "rgba(0, 0, 0, 0.3)", padding: "8px 12px", borderRadius: "6px", fontSize: "0.78rem", color: "#94a3b8" }}>
                            <div>Meeting ID: <strong style={{ color: "#f8fafc", fontFamily: "monospace" }}>{m.meetingId || "Provided via direct link"}</strong></div>
                            <div>Passcode: <strong style={{ color: "#f8fafc", fontFamily: "monospace" }}>{m.passcode || "None required"}</strong></div>
                          </div>

                          <div style={{ display: "flex", gap: "8px", marginTop: "auto", paddingTop: "8px", flexWrap: "wrap" }}>
                            {safeUrl ? (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-primary"
                                style={{
                                  flex: 1,
                                  textDecoration: "none",
                                  textAlign: "center",
                                  padding: "8px 12px",
                                  fontSize: "0.85rem",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  gap: "6px"
                                }}
                              >
                                <span>🚀</span> Join Conference
                              </a>
                            ) : (
                              <span style={{ flex: 1, fontSize: "0.78rem", color: "#fbbf24", alignSelf: "center" }}>Link pending host publish</span>
                            )}

                            {safeUrl && (
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: "8px 12px", fontSize: "0.8rem" }}
                                onClick={() => {
                                  copyTextSafely(safeUrl);
                                  setFeedback({ type: "success", message: `Conference URL copied to clipboard.` });
                                }}
                              >
                                📋 Copy
                              </button>
                            )}

                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "8px 12px", fontSize: "0.8rem", color: "#fbbf24", borderColor: "#f59e0b" }}
                              onClick={() => handleArchiveMeeting(m)}
                            >
                              📁 Archive
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                /* ARCHIVED MEETINGS LIST */
                archivedMeetings.length === 0 ? (
                  <div style={{ padding: "2.5rem", textAlign: "center", background: "rgba(15, 23, 42, 0.4)", borderRadius: "12px", color: "#94a3b8" }}>
                    <div style={{ fontSize: "2rem", marginBottom: "8px" }}>📁</div>
                    <p style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: "700", color: "#f8fafc" }}>No Concluded Meetings in Archive</p>
                    <p style={{ margin: 0, fontSize: "0.85rem" }}>When a scheduled parent-teacher meeting is completed, click <strong>"Archive"</strong> to move it into this repository for your historical records.</p>
                  </div>
                ) : (
                  <div className="card-grid-3">
                    {archivedMeetings.map((m) => (
                      <div
                        key={m.id}
                        className="item-card"
                        style={{
                          background: "rgba(15, 23, 42, 0.6)",
                          border: "1px solid rgba(255, 255, 255, 0.1)",
                          borderRadius: "12px",
                          padding: "1.25rem",
                          display: "flex",
                          flexDirection: "column",
                          gap: "10px",
                          opacity: 0.9
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <span className="role-portal-badge" style={{ color: "#94a3b8" }}>
                            📁 ARCHIVED SESSION
                          </span>
                          <span style={{ fontSize: "0.72rem", background: "rgba(148, 163, 184, 0.15)", color: "#cbd5e1", padding: "2px 8px", borderRadius: "4px", fontWeight: "700" }}>
                            HELD / CONCLUDED
                          </span>
                        </div>

                        <h3 style={{ margin: "2px 0", fontSize: "1rem", color: "#e2e8f0" }}>{m.title}</h3>

                        <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                          <div><strong>Host:</strong> {m.hostName || "Classroom Teacher"}</div>
                          <div><strong>Conducted On:</strong> {new Date(m.startTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</div>
                          <div><strong>Archived On:</strong> {m.archivedAt ? new Date(m.archivedAt).toLocaleDateString() : "Prior Session"}</div>
                        </div>

                        {m.agenda && (
                          <p style={{ fontSize: "0.8rem", color: "#94a3b8", margin: 0, background: "rgba(255, 255, 255, 0.02)", padding: "8px 10px", borderRadius: "6px" }}>
                            {m.agenda}
                          </p>
                        )}

                        <div style={{ display: "flex", gap: "8px", marginTop: "auto", paddingTop: "8px" }}>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ flex: 1, padding: "8px 12px", fontSize: "0.8rem", borderColor: "#38bdf8", color: "#38bdf8" }}
                            onClick={() => handleRestoreMeeting(m)}
                          >
                            🔄 Restore to Active Schedule
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          )}

          {activeTab === "stationery" && (
            <div className="role-workspace-card">
              <SchoolStationeryHubPanel
                mode="PARENT"
                currentUser={currentUser}
                externalSearchQuery={searchQuery}
              />
            </div>
          )}

          {activeTab === "clinic" && (
            <SchoolClinicHubPanel
              mode="PARENT"
              searchQuery={searchQuery}
              onFeedback={handleChildFeedback}
              onUnauthorized={handleSessionExpiry}
            />
          )}
        </main>
      </GBSDashboardBlueprintShell>

      <OfficialPaymentGatewayModal
        isOpen={Boolean(gatewayPaymentTarget)}
        onClose={() => setGatewayPaymentTarget(null)}
        tenantId={currentUser?.tenantId || 1}
        studentId={selectedChild?.id || selectedChild?.studentId || children[0]?.id || ""}
        studentIdentifier={String(selectedChild?.studentCode || selectedChild?.id || children[0]?.id || "")}
        studentName={selectedChild ? `${selectedChild.firstName || ""} ${selectedChild.lastName || ""}`.trim() : "Ward"}
        invoiceId={/^\d+$/.test(String(gatewayPaymentTarget?.id || "")) ? Number(gatewayPaymentTarget.id) : null}
        amount={gatewayPaymentTarget?.balanceDue || null}
        currency={currencyCode}
        title={gatewayPaymentTarget?.title || "School Tuition & Fee Settlement"}
        onSuccess={({ transaction, receipt }) => {
          const sid = selectedChild?.id || selectedChild?.studentId || children[0]?.id;
          if (sid) loadChildDetails(sid, selectedChild);
          setFeedback({
            type: "success",
            message: `Verified payment confirmed & reflected on Accountant Ledger! Receipt ${receipt?.receiptNumber || transaction?.receiptNumber} (${transaction?.payeeReference || "Parent Payment"}). Remaining balance: ${receipt?.currency || currencyCode} ${Number(receipt?.balanceAfter ?? 0).toFixed(2)}.`
          });
        }}
      />

      {/* REQUIREMENT: Parent must be able to print receipt if needed from the portal */}
      {showReceiptModal && currentReceipt && (
        <div className="invoice-pay-modal-overlay">
          <div className="invoice-pay-modal" style={{ maxWidth: "620px", background: "#0f172a", border: "2px solid #10b981", borderRadius: "16px", padding: "2rem", boxShadow: "0 25px 60px rgba(0, 0, 0, 0.85)" }}>
            <div style={{ textAlign: "center", borderBottom: "2px solid rgba(255, 255, 255, 0.1)", paddingBottom: "1rem", marginBottom: "1.25rem" }}>
              <img src={customSchoolLogo || "/assets/gbs_crest_badge.jpg"} alt="School Crest" style={{ width: "64px", height: "64px", borderRadius: "14px", margin: "0 auto 8px", display: "block", border: "2px solid #38bdf8", objectFit: "contain", background: "rgba(15, 23, 42, 0.85)", padding: "2px" }} />
              <h2 style={{ margin: "4px 0", color: "#f8fafc", fontSize: "1.3rem", fontWeight: "900", letterSpacing: "1px" }}>
                {reportSchoolName.toUpperCase()}
              </h2>
              <span style={{ fontSize: "0.85rem", color: "#38bdf8", fontWeight: "700", textTransform: "uppercase", letterSpacing: "1px" }}>
                OFFICIAL BURSARY FEE PAYMENT RECEIPT
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.85rem", background: "rgba(255, 255, 255, 0.03)", padding: "12px", borderRadius: "10px", marginBottom: "1rem" }}>
              <div><span style={{ color: "#94a3b8" }}>Receipt No:</span> <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{currentReceipt.receiptNumber}</strong></div>
              <div><span style={{ color: "#94a3b8" }}>Date & Time:</span> <strong style={{ color: "#f8fafc" }}>{currentReceipt.paidAt}</strong></div>
              <div><span style={{ color: "#94a3b8" }}>Student Name:</span> <strong style={{ color: "#f8fafc" }}>{currentReceipt.studentName}</strong></div>
              <div><span style={{ color: "#94a3b8" }}>Index Number:</span> <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{currentReceipt.indexNumber}</strong></div>
              <div><span style={{ color: "#94a3b8" }}>Class / Grade:</span> <strong style={{ color: "#f8fafc" }}>{currentReceipt.studentClass}</strong></div>
              <div><span style={{ color: "#94a3b8" }}>Payment Channel:</span> <strong style={{ color: "#34d399" }}>{currentReceipt.paymentMethod}</strong></div>
            </div>

            <div style={{ background: "rgba(16, 185, 129, 0.08)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "10px", padding: "1rem", marginBottom: "1.25rem", textAlign: "center" }}>
              <span style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block" }}>Amount Paid:</span>
              <div style={{ fontSize: "2rem", fontWeight: "900", color: "#34d399", margin: "4px 0" }}>
                {currencySymbol}{currentReceipt.amountPaid?.toFixed(2)}
              </div>
              <div style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>
                Channel Details: <strong>{currentReceipt.accountDetails}</strong>
              </div>
              <div style={{ marginTop: "8px", display: "inline-block", background: "rgba(16, 185, 129, 0.2)", color: "#10b981", padding: "4px 12px", borderRadius: "999px", fontWeight: "800", fontSize: "0.75rem" }}>
                ✓ {currentReceipt.clearanceStatus}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid rgba(255, 255, 255, 0.1)", paddingTop: "1rem" }}>
              <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                Certified Official Electronic Receipt • Verified by Bursar's Office
              </span>
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowReceiptModal(false)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: "linear-gradient(135deg, #059669, #10b981)", fontWeight: "800" }}
                  onClick={() => window.print()}
                >
                  🖨️ Print Receipt (PDF)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official Ward Results Slip Modal */}
      {showResultSlipModal && (
        <div className="invoice-pay-modal-overlay">
          <div className="invoice-pay-modal" style={{ maxWidth: "680px", background: "#0b1329", border: "1px solid rgba(16, 185, 129, 0.4)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1px solid rgba(255, 255, 255, 0.1)", paddingBottom: "12px", marginBottom: "16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <img src={customSchoolLogo || "/assets/gbs_crest_badge.jpg"} alt="School Crest" style={{ width: "52px", height: "52px", borderRadius: "10px", objectFit: "contain", border: "2px solid #34d399", background: "rgba(15, 23, 42, 0.85)", padding: "2px" }} />
                <div>
                  <h3 style={{ margin: 0, color: "#34d399", fontSize: "1.1rem", fontWeight: "800" }}>{reportSchoolName.toUpperCase()}</h3>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>OFFICIAL ACADEMIC REPORT & RESULTS SLIP</span>
                </div>
              </div>
              <button type="button" className="btn-secondary" style={{ padding: "4px 8px" }} onClick={() => setShowResultSlipModal(false)}>✕</button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", fontSize: "0.85rem", background: "rgba(15, 23, 42, 0.6)", padding: "12px", borderRadius: "8px", marginBottom: "16px" }}>
              <div>Student Name: <strong style={{ color: "#f8fafc" }}>{selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName}` : "Registered Ward"}</strong></div>
              <div>Student ID: <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{wardFeeStatement?.student?.studentCode || (selectedChild?.id ? `STU-${selectedChild.id}` : "—")}</strong></div>
              <div>Class Enrolled: <strong style={{ color: "#f8fafc" }}>{selectedChild?.grade || selectedChild?.class?.name || "Unassigned"}</strong></div>
              <div>Issued Date: <strong style={{ color: "#fbbf24" }}>{new Date().toLocaleDateString()}</strong></div>
            </div>

            <table className="role-table" style={{ fontSize: "0.82rem", marginBottom: "16px" }}>
              <thead>
                <tr>
                  <th>Course Subject</th>
                  <th>CA</th>
                  <th>Exam</th>
                  <th>Total</th>
                  <th>Grade</th>
                  <th>Remark</th>
                </tr>
              </thead>
              <tbody>
                {childGrades.length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{ textAlign: "center", padding: "1.5rem", color: "#94a3b8" }}>
                      No published subject marks recorded yet for this ward. Published grades from course teachers appear here automatically.
                    </td>
                  </tr>
                ) : (
                  childGrades.map((g, idx) => (
                    <tr key={g.id || idx}>
                      <td>{g.subject || g.courseName}</td>
                      <td>{g.caScore ?? "—"}</td>
                      <td>{g.examScore ?? "—"}</td>
                      <td><strong>{g.totalMark !== null && g.totalMark !== undefined ? `${g.totalMark}%` : "—"}</strong></td>
                      <td><strong style={{ color: "#10b981" }}>{g.letterGrade || "—"}</strong></td>
                      <td>{g.teacherFeedback || "Verified"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "rgba(2, 6, 23, 0.7)", padding: "12px", borderRadius: "8px", marginBottom: "16px", fontSize: "0.85rem", flexWrap: "wrap", gap: "8px" }}>
              <div>Cumulative GPA: <strong style={{ color: "#34d399", fontSize: "1rem" }}>{computedGpa ? `${computedGpa} / 4.00` : "Pending Published Grades"}</strong></div>
              <div style={{ color: "#94a3b8" }}>Official Stamp: <strong style={{ color: "#38bdf8" }}>✓ {reportSchoolName.toUpperCase()} REGISTRY</strong></div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" className="btn-secondary" onClick={() => setShowResultSlipModal(false)}>Close</button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: "linear-gradient(135deg, #10b981, #059669)" }}
                onClick={() => window.print()}
              >
                🖨️ Print / Save as PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Official Academic Transcript Request Modal */}
      {showTranscriptModal && (
        <div className="invoice-pay-modal-overlay">
          <div className="invoice-pay-modal" style={{ maxWidth: "540px", background: "#0b1329", border: "1px solid rgba(139, 92, 246, 0.4)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255, 255, 255, 0.1)", paddingBottom: "12px", marginBottom: "16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "1.2rem" }}>📜</span>
                <h3 style={{ margin: 0, color: "#c084fc", fontSize: "1.1rem" }}>REQUEST OFFICIAL ACADEMIC TRANSCRIPT</h3>
              </div>
              <button type="button" className="btn-secondary" style={{ padding: "4px 8px" }} onClick={() => setShowTranscriptModal(false)}>✕</button>
            </div>

            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!selectedChild?.id && !selectedChild?.studentId) {
                setFeedback({ type: "error", message: "A linked ward is required before requesting an official academic transcript." });
                return;
              }
              if (!transcriptForm.institutionName.trim()) {
                setFeedback({ type: "error", message: "Recipient institution / address is required." });
                return;
              }
              setTranscriptSubmitting(true);
              setFeedback(null);
              try {
                const res = await apiClient.post("/parents/transcript-requests", {
                  studentId: selectedChild?.id || selectedChild?.studentId || null,
                  studentName: selectedChild ? `${selectedChild.firstName || ""} ${selectedChild.lastName || ""}`.trim() : "Registered Ward",
                  studentGrade: selectedChild?.grade || selectedChild?.class?.name || "Enrolled Class",
                  purpose: transcriptForm.purpose || "University Admission",
                  institutionName: transcriptForm.institutionName.trim(),
                  deliveryType: transcriptForm.deliveryType || "DIGITAL_SEALED",
                  notes: transcriptForm.notes || "Official academic transcript requested by guardian"
                });
                const savedReq = res.data?.data?.request;
                if (savedReq) {
                  setParentTranscriptRequests((prev) => [savedReq, ...prev]);
                } else {
                  await fetchParentTranscriptRequests();
                }
                setShowTranscriptModal(false);
                setTranscriptForm((prev) => ({ ...prev, institutionName: "", notes: "" }));
                setFeedback({
                  type: "success",
                  message: res.data?.message || `Official Academic Transcript Request submitted to Head of Academics!`
                });
              } catch (err) {
                if (handleSessionExpiry(err)) return;
                setFeedback({
                  type: "error",
                  message: err.response?.data?.message || err.message || "Failed to submit transcript request."
                });
              } finally {
                setTranscriptSubmitting(false);
              }
            }}>
              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Ward / Student Name</label>
                <input
                  type="text"
                  disabled
                  className="filter-input"
                  style={{ width: "100%", opacity: 0.7 }}
                  value={selectedChild ? `${selectedChild.firstName} ${selectedChild.lastName} (${selectedChild.grade || "Enrolled"})` : "Registered Ward"}
                />
              </div>

              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Purpose of Transcript *</label>
                <select
                  className="filter-select"
                  style={{ width: "100%" }}
                  value={transcriptForm.purpose}
                  onChange={(e) => setTranscriptForm({ ...transcriptForm, purpose: e.target.value })}
                >
                  <option value="University Admission">University Admission / Higher Education</option>
                  <option value="Scholarship Application">International Scholarship Board</option>
                  <option value="School Transfer">School Transfer / Relocation</option>
                  <option value="Visa & Immigration">Embassy Visa / Immigration Verification</option>
                </select>
              </div>

              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Recipient Institution / Address *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. University Admissions Office, Oxford / MIT"
                  className="filter-input"
                  style={{ width: "100%" }}
                  value={transcriptForm.institutionName}
                  onChange={(e) => setTranscriptForm({ ...transcriptForm, institutionName: e.target.value })}
                />
              </div>

              <div style={{ marginBottom: "16px" }}>
                <label style={{ display: "block", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "4px" }}>Delivery Format</label>
                <select
                  className="filter-select"
                  style={{ width: "100%" }}
                  value={transcriptForm.deliveryType}
                  onChange={(e) => setTranscriptForm({ ...transcriptForm, deliveryType: e.target.value })}
                >
                  <option value="DIGITAL_SEALED">Digital Authenticated PDF (Cryptographically Sealed)</option>
                  <option value="PHYSICAL_SEALED">Physical Embossed Hardcopy (Courier Delivery)</option>
                </select>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button type="button" className="btn-secondary" onClick={() => setShowTranscriptModal(false)}>Cancel</button>
                <button
                  type="submit"
                  className="btn-primary"
                  style={{ background: "linear-gradient(135deg, #8b5cf6, #6d28d9)" }}
                  disabled={transcriptSubmitting}
                >
                  {transcriptSubmitting ? "Transmitting Request..." : "🚀 Submit Transcript Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official Certified Academic Transcript Modal */}
      {showViewReleasedTranscriptModal && selectedReleasedTranscript && (
        <div className="invoice-pay-modal-overlay">
          <div className="invoice-pay-modal" style={{ maxWidth: "780px", background: "#0b1329", border: "2px solid rgba(139, 92, 246, 0.6)", borderRadius: "14px", padding: "2rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid rgba(139, 92, 246, 0.3)", paddingBottom: "1rem", marginBottom: "1.25rem" }}>
              <div>
                <span className="role-portal-badge" style={{ color: "#c084fc", marginBottom: "4px", display: "inline-block" }}>
                  {reportSchoolName.toUpperCase()} • OFFICIAL TRANSCRIPT ARCHIVE
                </span>
                <h2 style={{ margin: "4px 0", color: "#f8fafc", fontSize: "1.45rem", letterSpacing: "0.5px" }}>
                  {reportSchoolName.toUpperCase()}
                </h2>
                <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                  Directorate of Academic Affairs & Records • Permanent Scholastic Dossier
                </span>
              </div>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: "4px 10px" }}
                onClick={() => setShowViewReleasedTranscriptModal(false)}
              >
                ✕
              </button>
            </div>

            <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "1.25rem", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "1.25rem" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.85rem", marginBottom: "1rem" }}>
                <div>Scholar: <strong style={{ color: "#f8fafc" }}>{selectedReleasedTranscript.studentName}</strong></div>
                <div>Grade / Class: <strong style={{ color: "#38bdf8" }}>{selectedReleasedTranscript.studentGrade || "Enrolled Class"}</strong></div>
                <div>Issued To: <strong>{selectedReleasedTranscript.institutionName || "Academic Registry"}</strong></div>
                <div>Purpose: <strong>{selectedReleasedTranscript.purpose || "Higher Education"}</strong></div>
                <div>Release Verification Seal: <strong style={{ color: "#10b981", fontFamily: "monospace" }}>{selectedReleasedTranscript.verificationSeal || "SEAL-ACAD-VERIFIED"}</strong></div>
                <div>Released At: <strong style={{ color: "#fbbf24" }}>{selectedReleasedTranscript.releasedAt || "Certified Official"}</strong></div>
              </div>

              <h4 style={{ color: "#a78bfa", margin: "1rem 0 0.5rem", fontSize: "0.95rem" }}>Cumulative Scholastic Examination Record</h4>
              <table className="role-table" style={{ fontSize: "0.82rem", marginBottom: "1rem" }}>
                <thead>
                  <tr>
                    <th>Term / Academic Year</th>
                    <th>Course Subject</th>
                    <th>Score</th>
                    <th>Grade</th>
                    <th>Academic Status</th>
                  </tr>
                </thead>
                <tbody>
                  {childGrades.length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: "center", padding: "1.25rem", color: "#94a3b8" }}>
                        No published scholastic records available yet for this scholar.
                      </td>
                    </tr>
                  ) : (
                    childGrades.map((g, idx) => (
                      <tr key={g.id || idx}>
                        <td>{g.term || "Current Term"}</td>
                        <td>{g.subject || g.courseName}</td>
                        <td>{g.totalMark !== null && g.totalMark !== undefined ? `${g.totalMark}%` : "—"}</td>
                        <td><strong style={{ color: "#10b981" }}>{g.letterGrade || "—"}</strong></td>
                        <td>{g.teacherFeedback || "Verified"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid rgba(255, 255, 255, 0.1)", paddingTop: "10px", fontSize: "0.8rem", color: "#94a3b8" }}>
                <div>Cumulative Grade Point Average (GPA): <strong style={{ color: "#34d399", fontSize: "0.95rem" }}>{computedGpa ? `${computedGpa} / 4.00` : "Pending"}</strong></div>
                <div style={{ color: "#10b981", fontWeight: "700" }}>✓ VERIFIED & DIGITALLY RELEASED BY HEAD OF ACADEMICS</div>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" className="btn-secondary" onClick={() => setShowViewReleasedTranscriptModal(false)}>Close</button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: "linear-gradient(135deg, #8b5cf6, #6d28d9)" }}
                onClick={() => window.print()}
              >
                🖨️ Print / Save Official Transcript (PDF)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Official Admission Acceptance Letter Printable / Download Modal */}
      {showAdmissionLetterModal && selectedAdmissionForLetter && (
        <div className="invoice-pay-modal-overlay">
          <div className="invoice-pay-modal" style={{ maxWidth: "750px", background: "#0b1329", border: "2px solid rgba(56, 189, 248, 0.5)", borderRadius: "16px", padding: "2rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid rgba(56, 189, 248, 0.3)", paddingBottom: "1.25rem", marginBottom: "1.5rem" }}>
              <div>
                <span className="role-portal-badge" style={{ color: "#38bdf8", marginBottom: "4px", display: "inline-block" }}>
                  {reportSchoolName.toUpperCase()} • VERIFIED INSTITUTION
                </span>
                <h2 style={{ margin: "4px 0", color: "#f8fafc", fontSize: "1.5rem", letterSpacing: "0.5px" }}>
                  {reportSchoolName.toUpperCase()}
                </h2>
                <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                  Directorate of Academic Admissions & Enrollment Governance • Accreditation Seal #GBS-ACCRED-2026
                </span>
              </div>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: "4px 10px", fontSize: "0.9rem" }}
                onClick={() => setShowAdmissionLetterModal(false)}
              >
                ✕
              </button>
            </div>

            {/* Letterhead & Formal Content */}
            <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "1.5rem", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "1.5rem", color: "#e2e8f0", lineHeight: "1.7", fontSize: "0.9rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "1rem", fontSize: "0.85rem", color: "#94a3b8" }}>
                <span><strong>Date:</strong> {new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</span>
                <span><strong>Ref No:</strong> <code style={{ color: "#38bdf8" }}>{selectedAdmissionForLetter.applicationNumber || `ADM-${selectedAdmissionForLetter.id || "VERIFIED"}`}</code></span>
              </div>

              <div style={{ marginBottom: "1rem" }}>
                <strong style={{ display: "block", color: "#f8fafc" }}>To The Parents / Legal Guardians of:</strong>
                <span style={{ fontSize: "1.1rem", color: "#38bdf8", fontWeight: "700" }}>
                  {selectedAdmissionForLetter.studentFirstName} {selectedAdmissionForLetter.studentLastName}
                </span>
              </div>

              {(() => {
                const institutionType = localStorage.getItem("gbs_institution_type") || (selectedAdmissionForLetter.classApplied?.toLowerCase().includes("university") || selectedAdmissionForLetter.classApplied?.toLowerCase().includes("level") ? "UNIVERSITY" : "SHS");
                const isUniversity = institutionType === "UNIVERSITY";
                const isSHS = institutionType === "SHS";

                return (
                  <div>
                    <h3 style={{ color: "#34d399", fontSize: "1.15rem", margin: "1rem 0 0.5rem", textAlign: "center", textDecoration: "underline", letterSpacing: "0.5px" }}>
                      {isUniversity ? "OFFICIAL OFFER OF PROVISIONAL UNDERGRADUATE ADMISSION" : isSHS ? "OFFICIAL SENIOR HIGH SCHOOL PROVISIONAL ADMISSION OFFER & HOUSE PLACEMENT" : "OFFICIAL PROVISIONAL OFFER OF BASIC ADMISSION & PLACEMENT"}
                    </h3>

                    <p>
                      We are pleased to inform you that following comprehensive evaluation of your academic records and entrance screening, the Directorate of Academic Admissions of <strong>{reportSchoolName}</strong> has offered provisional admission to candidate:
                    </p>

                    <div style={{ background: "rgba(15, 23, 42, 0.8)", padding: "14px 20px", borderRadius: "8px", margin: "1rem 0", borderLeft: "4px solid #10b981", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                      <div>Candidate Name: <strong style={{ color: "#f8fafc" }}>{selectedAdmissionForLetter.studentFirstName} {selectedAdmissionForLetter.studentLastName}</strong></div>
                      <div>Application Index: <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{selectedAdmissionForLetter.applicationNumber || `ADM-${selectedAdmissionForLetter.id}`}</strong></div>
                      <div>Assigned Class / Level: <strong style={{ color: "#38bdf8" }}>{selectedAdmissionForLetter.targetClass?.name || selectedAdmissionForLetter.classApplied || selectedAdmissionForLetter.targetClassTier || `Grade Level ${selectedAdmissionForLetter.targetGradeLevel || "—"}`}</strong></div>
                      <div>Guardian on File: <strong style={{ color: "#fbbf24" }}>{selectedAdmissionForLetter.guardianName || `${currentUser.firstName || ""} ${currentUser.lastName || ""}`.trim()}</strong></div>
                      <div>Admission Stage: <strong style={{ color: "#34d399" }}>{String(selectedAdmissionForLetter.stage || selectedAdmissionForLetter.status || "APPROVED").toUpperCase()}</strong></div>
                      <div>Issued On: <strong style={{ color: "#cbd5e1" }}>{selectedAdmissionForLetter.updatedAt ? new Date(selectedAdmissionForLetter.updatedAt).toLocaleDateString() : new Date().toLocaleDateString()}</strong></div>
                    </div>
                  </div>
                );
              })()}

              <p>
                Please present this official admission offer at the Campus Registry together with certified copies of the candidate's immunization records and birth certification. Academic clearance is subject to timely tuition schedule settlement as scheduled in your Parent Portal.
              </p>

              <div style={{ display: "flex", justifyContent: "space-between", marginTop: "2rem", paddingTop: "1rem", borderTop: "1px solid rgba(255, 255, 255, 0.1)" }}>
                <div>
                  <span style={{ display: "block", fontWeight: "700", color: "#f8fafc" }}>Office of the Registrar</span>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>{reportSchoolName}</span>
                  <div style={{ color: "#10b981", fontSize: "0.75rem", marginTop: "4px" }}>✔ Digitally Signed & Sealed</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <span style={{ display: "block", fontWeight: "700", color: "#f8fafc" }}>Headmaster / Chancellor</span>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Academic Board Governance</span>
                  <div style={{ color: "#38bdf8", fontSize: "0.75rem", marginTop: "4px" }}>GBS Central Verification System</div>
                </div>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowAdmissionLetterModal(false)}
              >
                Close
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: "linear-gradient(135deg, #10b981, #059669)", padding: "10px 20px" }}
                onClick={() => window.print()}
              >
                🖨️ Print / Download Admission Letter (PDF)
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Universal Floating Scroll Controls */}
      <div
        style={{
          position: "fixed",
          bottom: "24px",
          right: "24px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          zIndex: 9999
        }}
      >
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          style={{
            background: "linear-gradient(135deg, #0284c7, #2563eb)",
            color: "#ffffff",
            border: "1.5px solid rgba(255,255,255,0.3)",
            borderRadius: "50%",
            width: "42px",
            height: "42px",
            fontSize: "1.1rem",
            cursor: "pointer",
            boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "transform 0.2s"
          }}
          onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.1)"}
          onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1.0)"}
        >
          ⬆️
        </button>
        <button
          type="button"
          onClick={() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })}
          style={{
            background: "linear-gradient(135deg, #1e293b, #0f172a)",
            color: "#38bdf8",
            border: "1.5px solid rgba(56,189,248,0.4)",
            borderRadius: "50%",
            width: "42px",
            height: "42px",
            fontSize: "1.1rem",
            cursor: "pointer",
            boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "transform 0.2s"
          }}
          onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.1)"}
          onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1.0)"}
        >
          ⬇️
        </button>
      </div>

      {/* Universal Role Operating Guide Modal */}
      <UniversalRoleGuideModal
        role="PARENT"
        isOpen={showParentGuideModal}
        onClose={() => setShowParentGuideModal(false)}
      />

      {/* Official Digital Guardian ID Card Modal */}
      <UniversalDigitalIDCardModal
        isOpen={showMyIdCardModal}
        onClose={() => setShowMyIdCardModal(false)}
        currentUser={currentUser}
      />
    </div>
  );
}