import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../../../api/client/apiClient";
import StaffAttendanceClockWidget from "../../../../../components/common/StaffAttendanceClockWidget";
import SchoolStationeryHubPanel from "../../../../../components/common/SchoolStationeryHubPanel";
import SchoolClinicHubPanel from "../../../../../components/common/SchoolClinicHubPanel";
import LiveCallLauncherAndReceiver from "../../../../../components/common/LiveCallLauncherAndReceiver";
import DirectSMSInboxPanel from "../../../../../components/common/DirectSMSInboxPanel";
import VoiceNoteRecorder from "../../../../../components/common/VoiceNoteRecorder";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";
import { checkDemoEntryLimit, trackDemoEntryCreated } from "../../../../../utils/demoLimitGuard";
import { getDashboardTheme } from "../../../../../utils/dashboardTheme";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../../../utils/schoolBranding";
import { clearAuthStorage } from "../../../../../utils/tokenStorage";
import GBSDashboardBlueprintShell from "../../../../../components/common/GBSDashboardBlueprintShell";
import UniversalRoleGuideModal from "../../../../../components/common/UniversalRoleGuideModal";
import UniversalDigitalIDCardModal from "../../../../../components/common/UniversalDigitalIDCardModal";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../../../utils/currencyEngine";
import "../staff/StaffDashboard.css";

function normalizeSecretaryTab(tab) {
  const clean = String(tab || "visitors").trim();
  if (clean === "defaulters" || clean === "checkups") return "defaultersFollowup";
  if (clean === "correspondence" || clean === "circulars") return "letters";
  if (clean === "communications" || clean === "sms") return "calls";
  if (clean === "health") return "clinic";
  return clean;
}

function escapeHtml(raw = "") {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateTimeSafe(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}

function toDatetimeLocalValue(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function SecretaryDashboard({ initialTab = null } = {}) {
  const navigate = useNavigate();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());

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

  const currentUser = useMemo(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_user") || "null");
      if (saved && typeof saved === "object") return saved;
    } catch { }
    return {
      firstName: "School",
      lastName: "Secretary",
      email: "",
      role: "SECRETARY"
    };
  }, []);

  const secretaryDisplayName = useMemo(() => {
    const full = `${currentUser?.firstName || ""} ${currentUser?.lastName || ""}`.trim();
    return full || currentUser?.name || "School Secretary";
  }, [currentUser]);

  const { activeTab, setActiveTab } = useDashboardTabSync(
    "visitors",
    "gbs_secretary_active_tab",
    normalizeSecretaryTab,
    { initialTab }
  );
  const [isNavyMode, setIsNavyMode] = useState(() => getDashboardTheme() === "navy");
  const [schoolName, setSchoolName] = useState(() => getActiveSchoolName({ isDeveloperContext: false }));
  const [schoolLogo, setSchoolLogo] = useState(() => getActiveSchoolLogo({ isDeveloperContext: false }));
  const [searchQuery, setSearchQuery] = useState("");
  const [visitorFilter, setVisitorFilter] = useState("ALL");
  const [letterFilter, setLetterFilter] = useState("ALL");
  const [appointmentFilter, setAppointmentFilter] = useState("ALL");
  const [followupFilter, setFollowupFilter] = useState("PENDING");
  const [rescheduleTargetId, setRescheduleTargetId] = useState(null);
  const [rescheduleDateInput, setRescheduleDateInput] = useState("");
  const [rescheduleSaving, setRescheduleSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingRecordId, setDeletingRecordId] = useState(null);
  const [editingFollowupId, setEditingFollowupId] = useState(null);
  const [savingVisitor, setSavingVisitor] = useState(false);
  const [savingLetter, setSavingLetter] = useState(false);
  const [savingAppointment, setSavingAppointment] = useState(false);
  const [voiceNotes, setVoiceNotes] = useState([]);
  const [voiceRecipient, setVoiceRecipient] = useState("Headmaster & Academic Staff");

  const [overview, setOverview] = useState({
    activeVisitors: 0,
    totalVisitorsLogged: 0,
    totalLettersAndCirculars: 0,
    upcomingAppointments: 0,
    stationeryItemsCount: 0,
    pendingStationeryOrders: 0
  });
  const [records, setRecords] = useState([]);
  const [defaulterFollowups, setDefaulterFollowups] = useState([]);
  const [followupDrafts, setFollowupDrafts] = useState({});
  const [submittingFollowupId, setSubmittingFollowupId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  // Front-Office Forms State
  const [visitorForm, setVisitorForm] = useState({
    counterpartyName: "",
    phone: "",
    counterpartyRole: "Parent / Guardian",
    purpose: ""
  });
  const [letterForm, setLetterForm] = useState({
    recordType: "CIRCULAR",
    title: "",
    subject: "",
    targetAudience: "ALL_PARENTS",
    content: "",
    publishToSchoolFeed: true
  });
  const [appointmentForm, setAppointmentForm] = useState({
    title: "",
    counterpartyName: "",
    phone: "",
    scheduledAt: "",
    purpose: ""
  });

  // Real Front-Desk Direct SMS Dispatch State (zero fake presets)
  const [smsForm, setSmsForm] = useState({
    recipientName: "",
    phone: "",
    recipientRole: "PARENT",
    message: ""
  });
  const [sendingSms, setSendingSms] = useState(false);

  useEffect(() => {
    const syncTheme = () => setIsNavyMode(getDashboardTheme() === "navy");
    const syncBranding = () => {
      setSchoolName(getActiveSchoolName({ isDeveloperContext: false }));
      setSchoolLogo(getActiveSchoolLogo({ isDeveloperContext: false }));
    };
    const tabHandler = (e) => {
      if (e?.detail?.tab) setActiveTab(e.detail.tab);
    };
    const guideTabHandler = (e) => {
      const targetRole = String(e?.detail?.role || "").toUpperCase();
      if ((!targetRole || targetRole === "SECRETARY") && e?.detail?.tabId) {
        setActiveTab(e.detail.tabId);
      }
    };
    window.addEventListener("gbs_theme_changed", syncTheme);
    window.addEventListener("gbs_ui_theme_changed", syncTheme);
    window.addEventListener("gbs_school_branding_updated", syncBranding);
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("storage", syncBranding);
    window.addEventListener("gbs_open_dashboard_tab", tabHandler);
    window.addEventListener("gbs_guide_switch_tab", guideTabHandler);
    return () => {
      window.removeEventListener("gbs_theme_changed", syncTheme);
      window.removeEventListener("gbs_ui_theme_changed", syncTheme);
      window.removeEventListener("gbs_school_branding_updated", syncBranding);
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("storage", syncBranding);
      window.removeEventListener("gbs_open_dashboard_tab", tabHandler);
      window.removeEventListener("gbs_guide_switch_tab", guideTabHandler);
    };
  }, [setActiveTab]);

  const handleSessionExpired = useCallback(() => {
    try {
      clearAuthStorage();
      sessionStorage.clear();
    } catch { }
    navigate("/login/secretary", { replace: true });
  }, [navigate]);

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout").catch(() => { });
    } catch { }
    try {
      clearAuthStorage();
      sessionStorage.clear();
    } catch { }
    navigate("/login/secretary");
  };

  const fetchSecretaryData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, recRes, fupRes, vnRes] = await Promise.allSettled([
        apiClient.get("/secretary/overview"),
        apiClient.get("/secretary/records"),
        apiClient.get("/academic/defaulters-followups"),
        apiClient.get("/communication/voice-notes")
      ]);

      const errors = [];
      let hitUnauthorized = false;

      if (ovRes.status === "fulfilled" && ovRes.value?.data?.data?.summary) {
        setOverview(ovRes.value.data.data.summary);
      } else if (ovRes.status === "rejected") {
        if (ovRes.reason?.response?.status === 401) hitUnauthorized = true;
        errors.push(ovRes.reason?.response?.data?.message || "Failed to load front-office overview.");
      }

      if (recRes.status === "fulfilled" && Array.isArray(recRes.value?.data?.data?.records)) {
        setRecords(recRes.value.data.data.records);
      } else if (recRes.status === "rejected") {
        if (recRes.reason?.response?.status === 401) hitUnauthorized = true;
        errors.push(recRes.reason?.response?.data?.message || "Failed to load secretariat records.");
      }

      if (fupRes.status === "fulfilled" && Array.isArray(fupRes.value?.data?.data?.followups)) {
        setDefaulterFollowups(fupRes.value.data.data.followups);
      } else if (fupRes.status === "rejected") {
        if (fupRes.reason?.response?.status === 401) hitUnauthorized = true;
        errors.push(fupRes.reason?.response?.data?.message || "Failed to load Headmaster defaulter checkup directives.");
      }

      if (vnRes.status === "fulfilled" && Array.isArray(vnRes.value?.data?.data?.voiceNotes)) {
        setVoiceNotes(vnRes.value.data.data.voiceNotes);
      } else if (vnRes.status === "rejected" && vnRes.reason?.response?.status === 401) {
        hitUnauthorized = true;
      }

      if (hitUnauthorized) {
        handleSessionExpired();
        return;
      }

      if (errors.length > 0) {
        setFeedback({ type: "error", message: errors[0] });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Unable to load Secretary front-office workspace."
      });
    } finally {
      setLoading(false);
    }
  }, [handleSessionExpired]);

  useEffect(() => {
    fetchSecretaryData();
  }, [fetchSecretaryData]);

  const openPrefilledSms = (recipientName, phone, recipientRole = "PARENT", defaultMsg = "") => {
    setSmsForm({
      recipientName: String(recipientName || "").trim(),
      phone: String(phone || "").trim(),
      recipientRole,
      message: defaultMsg
    });
    setActiveTab("calls");
  };

  const handleSendFrontDeskSms = async (e) => {
    e.preventDefault();
    const cleanPhone = String(smsForm.phone || "").trim();
    const cleanMsg = String(smsForm.message || "").trim();
    if (!cleanPhone || !cleanMsg) {
      setFeedback({ type: "error", message: "Please provide both recipient mobile phone number and SMS message text." });
      return;
    }
    setSendingSms(true);
    setFeedback(null);
    try {
      const res = await apiClient.post("/sms/direct-send", {
        phone: cleanPhone,
        recipientPhone: cleanPhone,
        recipientName: smsForm.recipientName.trim() || "School Contact",
        recipientRole: smsForm.recipientRole || "PARENT",
        schoolName,
        message: cleanMsg
      });
      setFeedback({
        type: "success",
        message: res?.data?.message || `SMS dispatched cleanly to ${smsForm.recipientName || cleanPhone} (${cleanPhone}).`
      });
      setSmsForm({ recipientName: "", phone: "", recipientRole: "PARENT", message: "" });
      window.dispatchEvent(new Event("gbs_direct_sms_updated"));
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Failed to send SMS. Check SMS gateway configuration or recipient number."
      });
    } finally {
      setSendingSms(false);
    }
  };

  const handleSendSecretaryVoiceNote = async (voiceNoteData) => {
    setFeedback(null);
    const payload = {
      id: voiceNoteData.id,
      senderName: secretaryDisplayName,
      senderRole: "SECRETARY",
      recipient: voiceRecipient.trim() || "Headmaster & Academic Staff",
      subject: `Secretariat Voice Dispatch (${schoolName})`,
      content: `🎙️ Secretariat Voice Note (${voiceNoteData.durationLabel || `${voiceNoteData.duration || 1}s`})`,
      voiceNote: voiceNoteData,
      timestamp: voiceNoteData.timestamp
    };
    try {
      const res = await apiClient.post("/communication/voice-notes", payload);
      const saved = res?.data?.data || { ...payload, sentAt: new Date().toISOString() };
      setVoiceNotes((prev) => [saved, ...prev.filter((n) => n.id !== saved.id)].slice(0, 60));
      setFeedback({
        type: "success",
        message: res?.data?.message || `Voice note (${voiceNoteData.durationLabel}) saved and dispatched to ${payload.recipient}.`
      });
      return true;
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Failed to save voice note on server.";
      setFeedback({ type: "error", message: msg });
      throw err;
    }
  };

  const handleSubmitDefaulterCheckupReport = async (followupItem) => {
    const draft = followupDrafts[followupItem.id] || {};
    const verifiedReason = String(draft.verifiedReason || "").trim();
    if (!verifiedReason) {
      setFeedback({
        type: "error",
        message: "Please enter the verified reason given by the parent or student before reporting back to the Headmaster."
      });
      return;
    }
    setSubmittingFollowupId(followupItem.id);
    setFeedback(null);
    try {
      const res = await apiClient.patch(`/academic/defaulters-followups/${encodeURIComponent(followupItem.id)}/report`, {
        contactCalled: draft.contactCalled || (followupItem.parentPhone ? "PARENT" : "STUDENT"),
        phoneDialed: draft.phoneDialed !== undefined ? draft.phoneDialed : (followupItem.parentPhone || followupItem.studentPhone || ""),
        callOutcome: draft.callOutcome || "REACHED_VERIFIED",
        verifiedReason,
        expectedReturnDate: draft.expectedReturnDate || "",
        secretaryNotes: String(draft.secretaryNotes || "").trim()
      });
      setFeedback({
        type: "success",
        message: res?.data?.message || `Checkup report for ${followupItem.studentName} sent back to Headmaster!`
      });
      setEditingFollowupId(null);
      await fetchSecretaryData();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Failed to submit checkup feedback to Headmaster."
      });
    } finally {
      setSubmittingFollowupId(null);
    }
  };

  const handleCheckInVisitor = async (e) => {
    e.preventDefault();
    if (savingVisitor) return;
    setFeedback(null);
    const demoCheck = checkDemoEntryLimit("secretary", "Front Office Records", records.length);
    if (!demoCheck.allowed) {
      setFeedback({ type: "error", message: demoCheck.message });
      return;
    }
    setSavingVisitor(true);
    try {
      const res = await apiClient.post("/secretary/records", {
        recordType: "VISITOR_LOG",
        title: `Visitor: ${visitorForm.counterpartyName.trim()}`,
        counterpartyName: visitorForm.counterpartyName.trim(),
        counterpartyRole: visitorForm.counterpartyRole,
        phone: visitorForm.phone.trim(),
        purpose: visitorForm.purpose.trim(),
        status: "CHECKED_IN"
      });
      trackDemoEntryCreated("secretary");
      setFeedback({ type: "success", message: res.data?.message || "Visitor checked in cleanly." });
      setVisitorForm({ counterpartyName: "", phone: "", counterpartyRole: "Parent / Guardian", purpose: "" });
      fetchSecretaryData();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to log visitor." });
    } finally {
      setSavingVisitor(false);
    }
  };

  const handleSaveLetter = async (e) => {
    e.preventDefault();
    if (savingLetter) return;
    setFeedback(null);
    const demoCheck = checkDemoEntryLimit("secretary", "Front Office Records", records.length);
    if (!demoCheck.allowed) {
      setFeedback({ type: "error", message: demoCheck.message });
      return;
    }
    setSavingLetter(true);
    try {
      const res = await apiClient.post("/secretary/records", {
        recordType: letterForm.recordType,
        title: letterForm.title.trim(),
        subject: letterForm.subject.trim(),
        targetAudience: letterForm.targetAudience,
        counterpartyName: letterForm.targetAudience,
        content: letterForm.content.trim(),
        publishToSchoolFeed: letterForm.recordType === "CIRCULAR" ? Boolean(letterForm.publishToSchoolFeed) : false,
        status: "SENT"
      });
      trackDemoEntryCreated("secretary");
      setFeedback({
        type: "success",
        message:
          res.data?.message ||
          (letterForm.recordType === "CIRCULAR" && letterForm.publishToSchoolFeed
            ? "Official circular archived & published to the live school announcements feed."
            : "Official correspondence archived cleanly.")
      });
      setLetterForm({
        recordType: "CIRCULAR",
        title: "",
        subject: "",
        targetAudience: "ALL_PARENTS",
        content: "",
        publishToSchoolFeed: true
      });
      fetchSecretaryData();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to dispatch letter/circular." });
    } finally {
      setSavingLetter(false);
    }
  };

  const handleCreateAppointment = async (e) => {
    e.preventDefault();
    if (savingAppointment) return;
    setFeedback(null);
    const demoCheck = checkDemoEntryLimit("secretary", "Front Office Records", records.length);
    if (!demoCheck.allowed) {
      setFeedback({ type: "error", message: demoCheck.message });
      return;
    }
    setSavingAppointment(true);
    try {
      const res = await apiClient.post("/secretary/records", {
        recordType: "APPOINTMENT",
        title: appointmentForm.title.trim(),
        counterpartyName: appointmentForm.counterpartyName.trim(),
        phone: appointmentForm.phone.trim(),
        scheduledAt: appointmentForm.scheduledAt || null,
        purpose: appointmentForm.purpose.trim(),
        targetAudience: "HEADMASTER",
        status: "SCHEDULED"
      });
      trackDemoEntryCreated("secretary");
      setFeedback({ type: "success", message: res.data?.message || "Appointment scheduled cleanly." });
      setAppointmentForm({ title: "", counterpartyName: "", phone: "", scheduledAt: "", purpose: "" });
      fetchSecretaryData();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to save appointment." });
    } finally {
      setSavingAppointment(false);
    }
  };

  const handleUpdateRecordStatus = async (recordId, status) => {
    setFeedback(null);
    try {
      const res = await apiClient.patch(`/secretary/records/${encodeURIComponent(recordId)}/status`, { status });
      setFeedback({ type: "success", message: res.data?.message || `Updated status to ${status}.` });
      fetchSecretaryData();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Unable to update record status." });
    }
  };

  const handleSaveReschedule = async (recordId) => {
    if (!rescheduleDateInput) {
      setFeedback({ type: "error", message: "Please select a new date and time to reschedule this appointment." });
      return;
    }
    setRescheduleSaving(true);
    setFeedback(null);
    try {
      const res = await apiClient.put(`/secretary/records/${encodeURIComponent(recordId)}`, {
        scheduledAt: rescheduleDateInput,
        status: "RESCHEDULED"
      });
      setFeedback({ type: "success", message: res.data?.message || "Appointment rescheduled cleanly." });
      setRescheduleTargetId(null);
      setRescheduleDateInput("");
      fetchSecretaryData();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to reschedule appointment." });
    } finally {
      setRescheduleSaving(false);
    }
  };

  const handleDeleteRecord = async (record) => {
    if (confirmDeleteId !== record.id) {
      setConfirmDeleteId(record.id);
      return;
    }
    setDeletingRecordId(record.id);
    setFeedback(null);
    try {
      const res = await apiClient.delete(`/secretary/records/${encodeURIComponent(record.id)}`);
      setConfirmDeleteId(null);
      setFeedback({ type: "success", message: res.data?.message || `Record ${record.referenceCode} deleted.` });
      fetchSecretaryData();
    } catch (err) {
      setFeedback({ type: "error", message: err?.response?.data?.message || "Unable to delete record." });
    } finally {
      setDeletingRecordId(null);
    }
  };

  const handlePrintOfficialLetter = (record) => {
    const win = window.open("", "_blank", "width=860,height=920");
    if (!win) {
      setFeedback({ type: "error", message: "Pop-up blocked by browser. Please allow pop-ups to print the official school letterhead." });
      return;
    }
    const safeSchool = escapeHtml(schoolName || "Official Educational Institution");
    const safeLogo = escapeHtml(schoolLogo || "/assets/gbs_crest_badge.jpg");
    const safeType = escapeHtml(String(record.recordType || "OFFICIAL_LETTER").replace(/_/g, " "));
    const safeRef = escapeHtml(record.referenceCode || record.id);
    const safeTitle = escapeHtml(record.title || "Official Notice");
    const safeSubject = escapeHtml(record.subject || "");
    const safeAudience = escapeHtml(String(record.targetAudience || "GENERAL").replace(/_/g, " "));
    const safeContent = escapeHtml(record.content || "").replace(/\n/g, "<br/>");
    const safeAuthor = escapeHtml(record.handledByName || secretaryDisplayName);
    const safeDate = escapeHtml(formatDateTimeSafe(record.createdAt || Date.now()));

    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${safeRef} — ${safeSchool}</title>
  <style>
    body { font-family: 'Times New Roman', Times, Georgia, serif; color: #111827; margin: 36px; line-height: 1.6; }
    .letterhead { border-bottom: 3px solid #4A0404; padding-bottom: 14px; margin-bottom: 22px; display: flex; align-items: center; gap: 16px; }
    .letterhead img { width: 72px; height: 72px; object-fit: contain; border-radius: 10px; border: 2px solid #D4AF37; }
    .school-name { font-size: 22px; font-weight: 900; color: #4A0404; text-transform: uppercase; letter-spacing: 0.5px; margin: 0; }
    .motto { font-size: 12px; font-weight: 700; color: #92400E; letter-spacing: 1px; margin-top: 2px; }
    .meta-row { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 18px; border-bottom: 1px solid #CBD5E1; padding-bottom: 10px; }
    .doc-badge { display: inline-block; background: #4A0404; color: #FFFFFF; border: 1px solid #D4AF37; padding: 3px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; letter-spacing: 0.8px; margin-bottom: 10px; }
    h2 { margin: 4px 0 8px; color: #4A0404; font-size: 19px; }
    .subject { font-weight: 800; color: #1E293B; margin-bottom: 14px; }
    .body { font-size: 15px; min-height: 220px; white-space: normal; }
    .sig-block { margin-top: 48px; display: flex; justify-content: space-between; font-size: 13px; }
    .sig-line { border-top: 1.5px solid #111827; padding-top: 6px; width: 240px; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="text-align:right;margin-bottom:14px;">
    <button onclick="window.print()" style="background:#4A0404;color:#fff;border:1.5px solid #D4AF37;padding:8px 16px;border-radius:8px;font-weight:800;cursor:pointer;">🖨️ Print / Save PDF</button>
  </div>
  <div class="letterhead">
    <img src="${safeLogo}" alt="School Crest" onerror="this.style.display='none'" />
    <div>
      <div class="school-name">${safeSchool}</div>
      <div class="motto">OFFICE OF THE SCHOOL SECRETARIAT • INTELLIGENCE TALKS TO WISDOM</div>
    </div>
  </div>
  <div class="meta-row">
    <div><strong>Reference:</strong> ${safeRef}<br/><strong>Audience:</strong> ${safeAudience}</div>
    <div style="text-align:right;"><strong>Date Issued:</strong> ${safeDate}<br/><strong>Status:</strong> ${escapeHtml(record.status || "SENT")}</div>
  </div>
  <div class="doc-badge">${safeType}</div>
  <h2>${safeTitle}</h2>
  ${safeSubject ? `<div class="subject">RE: ${safeSubject}</div>` : ""}
  <div class="body">${safeContent}</div>
  <div class="sig-block">
    <div class="sig-line"><strong>${safeAuthor}</strong><br/>Office of the School Secretary</div>
    <div class="sig-line"><strong>Official Institutional Seal</strong><br/>${safeSchool}</div>
  </div>
</body>
</html>`);
    win.document.close();
  };

  const qLower = searchQuery.trim().toLowerCase();
  const matchesSearch = (fields = []) => {
    if (!qLower) return true;
    return fields.some((val) => String(val || "").toLowerCase().includes(qLower));
  };

  const visitorRecords = records.filter((r) => r.recordType === "VISITOR_LOG");
  const filteredVisitors = visitorRecords.filter((v) => {
    if (visitorFilter !== "ALL" && v.status !== visitorFilter) return false;
    return matchesSearch([v.referenceCode, v.counterpartyName, v.counterpartyRole, v.phone, v.purpose, v.status]);
  });

  const letterRecords = records.filter((r) => ["OFFICIAL_LETTER", "CIRCULAR", "MINUTES"].includes(r.recordType));
  const filteredLetters = letterRecords.filter((l) => {
    if (letterFilter !== "ALL" && l.recordType !== letterFilter) return false;
    return matchesSearch([l.referenceCode, l.recordType, l.title, l.subject, l.targetAudience, l.content, l.status]);
  });

  const appointmentRecords = records.filter((r) => r.recordType === "APPOINTMENT");
  const filteredAppointments = appointmentRecords.filter((a) => {
    if (appointmentFilter === "UPCOMING" && (a.status === "COMPLETED" || a.status === "CANCELLED")) return false;
    if (appointmentFilter === "COMPLETED" && a.status !== "COMPLETED") return false;
    if (appointmentFilter === "CANCELLED" && a.status !== "CANCELLED") return false;
    return matchesSearch([a.referenceCode, a.title, a.counterpartyName, a.phone, a.purpose, a.status]);
  });

  const pendingFollowupsCount = defaulterFollowups.filter((f) => f.status === "PENDING_SECRETARY_CALL").length;
  const filteredFollowups = defaulterFollowups.filter((f) => {
    if (followupFilter === "PENDING" && f.status !== "PENDING_SECRETARY_CALL") return false;
    if (followupFilter === "REPORTED" && f.status !== "REPORTED_TO_HEADMASTER") return false;
    return matchesSearch([f.studentName, f.classOrLevel, f.category, f.issueDetail, f.parentName, f.parentPhone, f.studentPhone, f.headmasterNote]);
  });

  const secretaryMenuItems = [
    { id: "visitors", label: "Visitor Front-Desk Log", icon: "🪪", group: "Front Office & Correspondence", badge: visitorRecords.length || null, description: "Campus visitor sign-in, badge pass & check-out register" },
    { id: "letters", label: "Letters, Circulars & Minutes", icon: "✉️", group: "Front Office & Correspondence", badge: letterRecords.length || null, description: "Official institutional correspondence, parent circulars & printable letterhead" },
    { id: "appointments", label: "Headmaster Appointments", icon: "📅", group: "Front Office & Correspondence", badge: appointmentRecords.length || null, description: "Executive calendar bookings, rescheduling & stakeholder visits" },

    { id: "defaultersFollowup", label: "Defaulters Call Checkups", icon: "📞", group: "Headmaster Directives & Supplies", badge: pendingFollowupsCount || null, description: "Parent/student phone follow-ups & checkup feedback to Headmaster" },
    { id: "stationery", label: "Stationery Price List", icon: "🎒", group: "Headmaster Directives & Supplies", badge: overview.stationeryItemsCount || null, description: `Approved school stationery & uniform prices (${activeCurrency.code} ${activeCurrency.symbol})` },

    { id: "calls", label: "Video / Voice Calls & SMS", icon: "🎙️", group: "Communication & Welfare", description: "Office intercom, live two-way calls, direct SMS dispatch & voice notes" },
    { id: "clinic", label: "My Health Status", icon: "🩺", group: "Communication & Welfare", description: "Confidential personal health record & referral notice" }
  ];

  const secretaryKpis = [
    {
      label: "Active Visitors",
      value: `${overview.activeVisitors}`,
      meta: `${visitorRecords.length} logged on front desk`,
      icon: "🪪",
      onClick: () => setActiveTab("visitors")
    },
    {
      label: "Letters & Circulars",
      value: `${overview.totalLettersAndCirculars}`,
      meta: "Official school correspondence",
      icon: "✉️",
      onClick: () => setActiveTab("letters")
    },
    {
      label: "Appointments",
      value: `${overview.upcomingAppointments}`,
      meta: "Headmaster office calendar",
      icon: "📅",
      onClick: () => setActiveTab("appointments")
    },
    {
      label: "Pending Call Checkups",
      value: `${pendingFollowupsCount}`,
      meta: `${overview.stationeryItemsCount} stationery items synced`,
      icon: "📞",
      onClick: () => setActiveTab("defaultersFollowup")
    }
  ];

  return (
    <div
      className="staff-theme gbs-bp-light-surface"
      data-testid="secretary-dashboard-root"
    >
      <GBSDashboardBlueprintShell
        role="SECRETARY"
        roleLabel="School Secretary"
        currentUser={currentUser}
        schoolNameOverride={schoolName}
        schoolLogoOverride={schoolLogo}
        heroSubtitle={`Front Office & Secretariat Desk • Visitors, Official Correspondence, Headmaster Appointments, Defaulters Checkups (${activeCurrency.code}) & Staff ID`}
        kpis={secretaryKpis}
        menuItems={secretaryMenuItems}
        blueprintOverview={{
          analyticsTitle: "Front Office & Secretariat Operations Overview",
          primarySeriesLabel: "Live Secretariat Volume",
          secondarySeriesLabel: "Daily Baseline",
          analyticsSeries: [
            { label: "Visitors", current: visitorRecords.length, baseline: overview.activeVisitors || 0 },
            { label: "Circulars", current: letterRecords.length, baseline: Math.max(0, Math.round(letterRecords.length * 0.75)) },
            { label: "Appointments", current: appointmentRecords.length, baseline: overview.upcomingAppointments || 0 },
            { label: "Follow-ups", current: defaulterFollowups.length, baseline: Math.max(0, defaulterFollowups.length - pendingFollowupsCount) },
            { label: "Stationery", current: overview.stationeryItemsCount || 0, baseline: overview.stationeryItemsCount || 0 }
          ],
          quickActions: [
            { id: "sq_vis", label: "Log Visitor", icon: "🪪", targetTab: "visitors" },
            { id: "sq_let", label: "Draft Circular", icon: "✉️", targetTab: "letters" },
            { id: "sq_app", label: "Book Visit", icon: "📅", targetTab: "appointments" },
            { id: "sq_def", label: "Defaulters", icon: "📞", targetTab: "defaultersFollowup" },
            { id: "sq_sta", label: "Stationery", icon: "🎒", targetTab: "stationery" },
            { id: "sq_cal", label: "Calls & SMS", icon: "🎙️", targetTab: "calls" }
          ],
          activitiesViewAllTab: "visitors",
          recentActivities: [
            ...(visitorRecords.slice(0, 2).map((v, i) => ({
              id: v.id || `sv_${i}`,
              icon: "🪪",
              tone: "green",
              text: `Visitor: ${v.counterpartyName || v.title || "Campus Guest"} (${v.purpose || "Front Desk"})`,
              time: formatDateTimeSafe(v.checkedInAt || v.createdAt),
              targetTab: "visitors"
            }))),
            ...(letterRecords.slice(0, 2).map((l, i) => ({
              id: l.id || `sl_${i}`,
              icon: "✉️",
              tone: "blue",
              text: `${String(l.recordType || "CIRCULAR").replace(/_/g, " ")}: ${l.title || l.subject || "Official Dispatch"}`,
              time: formatDateTimeSafe(l.createdAt),
              targetTab: "letters"
            }))),
            ...(visitorRecords.length === 0 && letterRecords.length === 0
              ? [{ id: "sec_ready", icon: "✅", tone: "green", text: "Secretariat front-office desk active & synchronized", time: "Live", targetTab: "visitors" }]
              : [])
          ].slice(0, 5),
          calendarViewAllTab: "appointments",
          calendarItems: (appointmentRecords.length > 0
            ? appointmentRecords.slice(0, 3).map((a, i) => ({
                id: a.id || `sapp_${i}`,
                time: formatDateTimeSafe(a.scheduledAt || a.createdAt),
                title: `${a.counterpartyName || a.title || "Stakeholder"} — ${a.purpose || a.title || "Headmaster Office"}`,
                dotColor: i === 0 ? "#DC2626" : i === 1 ? "#2563EB" : "#D97706",
                targetTab: "appointments"
              }))
            : [
                { id: "sc1", time: "Front Desk", title: `Visitor Register (${overview.activeVisitors} active)`, dotColor: "#DC2626", targetTab: "visitors" },
                { id: "sc2", time: "Headmaster Calls", title: `${pendingFollowupsCount} Defaulter Call Checkup(s) Pending`, dotColor: "#2563EB", targetTab: "defaultersFollowup" },
                { id: "sc3", time: "Correspondence", title: `${letterRecords.length} Official Circular(s) Logged`, dotColor: "#D97706", targetTab: "letters" }
              ]),
          notificationsViewAllTab: "defaultersFollowup",
          notificationBadgeCount: pendingFollowupsCount,
          notifications: [
            { id: "sn1", tone: pendingFollowupsCount > 0 ? "red" : "green", icon: pendingFollowupsCount > 0 ? "!" : "✓", title: `${pendingFollowupsCount} Defaulter Checkup Call(s) Pending`, subtitle: "Contact guardians & log Headmaster feedback", targetTab: "defaultersFollowup" },
            { id: "sn2", tone: "blue", icon: "i", title: `${overview.upcomingAppointments} Headmaster Appointment(s)`, subtitle: "Manage executive visitor schedule", targetTab: "appointments" },
            { id: "sn3", tone: "green", icon: "✓", title: `${overview.stationeryItemsCount} Approved Stationery Item(s) Synced`, subtitle: `School currency: ${activeCurrency.code}`, targetTab: "stationery" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchPlaceholder="Search visitors, circulars, appointments, call checkups..."
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        notificationCount={pendingFollowupsCount}
        onNotificationsClick={() => setActiveTab("defaultersFollowup")}
        onMessagesClick={() => setActiveTab("calls")}
        onOpenOperatingGuide={() => setShowGuideModal(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={handleLogout}
        testId="secretary-blueprint-dashboard"
        extraTopActions={
          <button
            type="button"
            className="gbs-bp-top-btn maroon"
            onClick={() => setActiveTab("visitors")}
          >
            🪪 Visitor Check-In
          </button>
        }
        topNoticeBanner={
          <LiveCallLauncherAndReceiver
            variant="GLOBAL_RECEIVER"
            userRole="SECRETARY"
            currentUser={currentUser}
            onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
          />
        }
      >
        <main className="role-main" style={{ padding: 0, maxWidth: "100%" }}>

          {feedback && (
            <div
              data-testid="secretary-feedback-banner"
              style={{
                padding: "12px 18px",
                borderRadius: "10px",
                marginBottom: "1.25rem",
                fontSize: "0.9rem",
                fontWeight: "700",
                backgroundColor: feedback.type === "success" ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                border: `1px solid ${feedback.type === "success" ? "#10b981" : "#ef4444"}`,
                color: feedback.type === "success" ? "#047857" : "#b91c1c"
              }}
            >
              {feedback.type === "success" ? "✅ " : "⚠️ "}
              {feedback.message}
            </div>
          )}

          {/* Headmaster Defaulters Parent/Student Phone Checkup Alert */}
          {pendingFollowupsCount > 0 && (
            <div
              className="gbs-overview-only"
              data-testid="secretary-defaulters-alert-banner"
              style={{
                padding: "13px 16px",
                borderRadius: "12px",
                marginBottom: "1rem",
                background: "linear-gradient(135deg, #4A0404, #2D0303)",
                border: "2px solid #D4AF37",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "10px",
                color: "#FFFFFF"
              }}
            >
              <div>
                <strong style={{ color: "#FDE68A", fontSize: "0.94rem", display: "block" }}>
                  📞 HEADMASTER DIRECTIVE: {pendingFollowupsCount} Student / Parent Phone Checkup(s) Assigned
                </strong>
                <span style={{ fontSize: "0.82rem", color: "#F8FAFC" }}>
                  Please call the listed students or their parents via mobile phone to verify why they missed exams, school attendance, or assignments, then submit your checkup report back to the Headmaster.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("defaultersFollowup")}
                style={{
                  background: "#D4AF37",
                  color: "#2D0303",
                  border: "1px solid #FEF3C7",
                  borderRadius: "8px",
                  padding: "8px 14px",
                  fontWeight: 900,
                  cursor: "pointer",
                  fontSize: "0.82rem"
                }}
              >
                Open Phone Checkup List →
              </button>
            </div>
          )}

          {/* Global Staff Welcome Prompt & Duty Clock-In / Auto-Clock-Out */}
          <div className="gbs-overview-only">
            <StaffAttendanceClockWidget
              roleOverride="SECRETARY"
              currentUser={currentUser}
              onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
            />
          </div>

          {/* TAB 1: VISITOR FRONT-DESK LOG */}
          {activeTab === "visitors" && (
            <div className="role-workspace-card" data-testid="secretary-visitors-tab">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🪪</span> CAMPUS VISITOR FRONT-DESK CHECK-IN / CHECK-OUT</h2>
                  <p>Log visitors, guardians, contractors, and ministry officials visiting campus with live check-in/out timestamps</p>
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {[
                    { id: "ALL", label: `All (${visitorRecords.length})` },
                    { id: "CHECKED_IN", label: `Checked In (${visitorRecords.filter((v) => v.status === "CHECKED_IN").length})` },
                    { id: "CHECKED_OUT", label: `Checked Out (${visitorRecords.filter((v) => v.status === "CHECKED_OUT").length})` }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setVisitorFilter(f.id)}
                      className={visitorFilter === f.id ? "btn-primary" : "btn-secondary"}
                      style={{ padding: "6px 12px", fontSize: "0.8rem" }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleCheckInVisitor} data-testid="secretary-visitor-form" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", marginBottom: "1.25rem" }}>
                <input
                  type="text"
                  required
                  className="filter-input"
                  placeholder="Visitor Full Name *"
                  value={visitorForm.counterpartyName}
                  onChange={(e) => setVisitorForm({ ...visitorForm, counterpartyName: e.target.value })}
                />
                <input
                  type="tel"
                  className="filter-input"
                  placeholder="Phone Number"
                  value={visitorForm.phone}
                  onChange={(e) => setVisitorForm({ ...visitorForm, phone: e.target.value })}
                />
                <select
                  className="filter-select"
                  value={visitorForm.counterpartyRole}
                  onChange={(e) => setVisitorForm({ ...visitorForm, counterpartyRole: e.target.value })}
                >
                  <option value="Parent / Guardian">Parent / Guardian</option>
                  <option value="Education Inspector">Education Inspector / Official</option>
                  <option value="Supplier / Vendor">Supplier / Vendor</option>
                  <option value="Guest / Alumni">Guest / Alumni</option>
                </select>
                <input
                  type="text"
                  required
                  className="filter-input"
                  placeholder="Purpose / Whom to See *"
                  value={visitorForm.purpose}
                  onChange={(e) => setVisitorForm({ ...visitorForm, purpose: e.target.value })}
                />
                <button type="submit" className="btn-primary" disabled={savingVisitor}>
                  {savingVisitor ? "Checking In..." : "+ Check In Visitor"}
                </button>
              </form>

              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Ref #</th>
                      <th>Visitor Name</th>
                      <th>Category &amp; Phone</th>
                      <th>Purpose</th>
                      <th>Check-In / Out</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan="7">Loading visitor log...</td></tr>
                    ) : filteredVisitors.length === 0 ? (
                      <tr><td colSpan="7">No matching visitors logged.</td></tr>
                    ) : (
                      filteredVisitors.map((v) => (
                        <tr key={v.id}>
                          <td><strong>{v.referenceCode}</strong></td>
                          <td><strong>{v.counterpartyName || v.title}</strong></td>
                          <td>
                            <div>{v.counterpartyRole || "Visitor"}</div>
                            {v.phone && (
                              <a href={`tel:${v.phone}`} style={{ color: "#0369A1", fontWeight: 800, fontSize: "0.8rem" }}>
                                📞 {v.phone}
                              </a>
                            )}
                          </td>
                          <td>{v.purpose || "Front Desk Visit"}</td>
                          <td style={{ fontSize: "0.78rem" }}>
                            <div>In: {formatDateTimeSafe(v.checkedInAt || v.createdAt)}</div>
                            {v.checkedOutAt && <div>Out: {formatDateTimeSafe(v.checkedOutAt)}</div>}
                          </td>
                          <td>
                            <span style={{ fontWeight: 800, color: v.status === "CHECKED_IN" ? "#047857" : "#475569" }}>
                              {v.status}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              {v.status === "CHECKED_IN" && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => handleUpdateRecordStatus(v.id, "CHECKED_OUT")}
                                >
                                  Check Out
                                </button>
                              )}
                              {v.phone && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => openPrefilledSms(v.counterpartyName, v.phone, "PARENT", `Hello ${v.counterpartyName}, greetings from ${schoolName} Front Office.`)}
                                >
                                  📲 SMS
                                </button>
                              )}
                              {confirmDeleteId === v.id ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    disabled={deletingRecordId === v.id}
                                    style={{ borderColor: "#DC2626", background: "#DC2626", color: "#FFFFFF" }}
                                    onClick={() => handleDeleteRecord(v)}
                                  >
                                    {deletingRecordId === v.id ? "Deleting..." : "Confirm Delete"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ borderColor: "#DC2626", color: "#B91C1C" }}
                                  aria-label={`Delete visitor record ${v.referenceCode}`}
                                  onClick={() => handleDeleteRecord(v)}
                                >
                                  🗑️
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: OFFICIAL LETTERS, CIRCULARS & MINUTES */}
          {activeTab === "letters" && (
            <div className="role-workspace-card" data-testid="secretary-letters-tab">
              <div className="workspace-title-row">
                <div>
                  <h2><span>✉️</span> OFFICIAL LETTERS, CIRCULARS &amp; MEETING MINUTES</h2>
                  <p>Draft, print official school letterhead, archive, and publish parent/staff circulars directly to the live school announcements feed</p>
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {[
                    { id: "ALL", label: `All (${letterRecords.length})` },
                    { id: "CIRCULAR", label: "Circulars" },
                    { id: "OFFICIAL_LETTER", label: "Letters" },
                    { id: "MINUTES", label: "Minutes" }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setLetterFilter(f.id)}
                      className={letterFilter === f.id ? "btn-primary" : "btn-secondary"}
                      style={{ padding: "6px 12px", fontSize: "0.8rem" }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSaveLetter} data-testid="secretary-letter-form" style={{ display: "grid", gap: "10px", marginBottom: "1.25rem" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px" }}>
                  <select
                    className="filter-select"
                    value={letterForm.recordType}
                    onChange={(e) => setLetterForm({ ...letterForm, recordType: e.target.value })}
                  >
                    <option value="CIRCULAR">School Circular / Memo</option>
                    <option value="OFFICIAL_LETTER">Official Letter</option>
                    <option value="MINUTES">Meeting Minutes</option>
                  </select>
                  <input
                    type="text"
                    required
                    className="filter-input"
                    placeholder="Title / Heading *"
                    value={letterForm.title}
                    onChange={(e) => setLetterForm({ ...letterForm, title: e.target.value })}
                  />
                  <input
                    type="text"
                    className="filter-input"
                    placeholder="Subject / Reference Line (Optional)"
                    value={letterForm.subject}
                    onChange={(e) => setLetterForm({ ...letterForm, subject: e.target.value })}
                  />
                  <select
                    className="filter-select"
                    value={letterForm.targetAudience}
                    onChange={(e) => setLetterForm({ ...letterForm, targetAudience: e.target.value })}
                  >
                    <option value="ALL_PARENTS">All Parents &amp; Guardians</option>
                    <option value="ALL_STAFF">All Faculty &amp; Staff</option>
                    <option value="HEADMASTER">Headmaster Executive Office</option>
                    <option value="STUDENTS">Student Body</option>
                    <option value="EXTERNAL">External / Ministry</option>
                  </select>
                </div>
                <textarea
                  rows={3}
                  required
                  className="filter-input"
                  placeholder="Write official letter / circular message content *"
                  value={letterForm.content}
                  onChange={(e) => setLetterForm({ ...letterForm, content: e.target.value })}
                />
                {letterForm.recordType === "CIRCULAR" && (
                  <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.84rem", fontWeight: 700, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={letterForm.publishToSchoolFeed}
                      onChange={(e) => setLetterForm({ ...letterForm, publishToSchoolFeed: e.target.checked })}
                    />
                    Also broadcast this Circular live to the School Announcements Feed (Parents, Students, Teachers &amp; Headmaster)
                  </label>
                )}
                <div>
                  <button type="submit" className="btn-primary" disabled={savingLetter}>
                    {savingLetter ? "Publishing..." : "Publish & Archive Correspondence"}
                  </button>
                </div>
              </form>

              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <th>Type</th>
                      <th>Title &amp; Content</th>
                      <th>Audience</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLetters.length === 0 ? (
                      <tr><td colSpan="6">No matching official correspondence drafted yet.</td></tr>
                    ) : (
                      filteredLetters.map((l) => (
                        <tr key={l.id}>
                          <td>
                            <strong>{l.referenceCode}</strong>
                            <div style={{ fontSize: "0.74rem", color: "#64748B" }}>{formatDateTimeSafe(l.createdAt)}</div>
                          </td>
                          <td>{String(l.recordType || "").replace(/_/g, " ")}</td>
                          <td>
                            <strong>{l.title}</strong>
                            {l.subject && <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#4A0404" }}>RE: {l.subject}</div>}
                            {l.content && <div style={{ fontSize: "0.82rem", marginTop: "3px" }}>{l.content}</div>}
                          </td>
                          <td>{String(l.targetAudience || "GENERAL").replace(/_/g, " ")}</td>
                          <td style={{ color: l.status === "ARCHIVED" ? "#64748B" : "#047857", fontWeight: 800 }}>{l.status}</td>
                          <td>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="btn-secondary"
                                data-testid={`print-letter-${l.id}`}
                                onClick={() => handlePrintOfficialLetter(l)}
                              >
                                🖨️ Print
                              </button>
                              {l.status !== "ARCHIVED" && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => handleUpdateRecordStatus(l.id, "ARCHIVED")}
                                >
                                  📦 Archive
                                </button>
                              )}
                              {confirmDeleteId === l.id ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    disabled={deletingRecordId === l.id}
                                    style={{ borderColor: "#DC2626", background: "#DC2626", color: "#FFFFFF" }}
                                    onClick={() => handleDeleteRecord(l)}
                                  >
                                    {deletingRecordId === l.id ? "Deleting..." : "Confirm Delete"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ borderColor: "#DC2626", color: "#B91C1C" }}
                                  aria-label={`Delete correspondence ${l.referenceCode}`}
                                  onClick={() => handleDeleteRecord(l)}
                                >
                                  🗑️
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: HEADMASTER APPOINTMENTS */}
          {activeTab === "appointments" && (
            <div className="role-workspace-card" data-testid="secretary-appointments-tab">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📅</span> HEADMASTER &amp; FRONT-OFFICE APPOINTMENTS</h2>
                  <p>Schedule, confirm, reschedule, and track parent consultations, vendor briefings, and faculty meetings for the Headmaster</p>
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {[
                    { id: "ALL", label: `All (${appointmentRecords.length})` },
                    { id: "UPCOMING", label: "Upcoming" },
                    { id: "COMPLETED", label: "Completed" },
                    { id: "CANCELLED", label: "Cancelled" }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAppointmentFilter(f.id)}
                      className={appointmentFilter === f.id ? "btn-primary" : "btn-secondary"}
                      style={{ padding: "6px 12px", fontSize: "0.8rem" }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleCreateAppointment} data-testid="secretary-appointment-form" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))", gap: "10px", marginBottom: "1.25rem" }}>
                <input
                  type="text"
                  required
                  className="filter-input"
                  placeholder="Appointment Subject *"
                  value={appointmentForm.title}
                  onChange={(e) => setAppointmentForm({ ...appointmentForm, title: e.target.value })}
                />
                <input
                  type="text"
                  required
                  className="filter-input"
                  placeholder="Visitor / Meeting With *"
                  value={appointmentForm.counterpartyName}
                  onChange={(e) => setAppointmentForm({ ...appointmentForm, counterpartyName: e.target.value })}
                />
                <input
                  type="tel"
                  className="filter-input"
                  placeholder="Guest Phone Number"
                  value={appointmentForm.phone}
                  onChange={(e) => setAppointmentForm({ ...appointmentForm, phone: e.target.value })}
                />
                <input
                  type="datetime-local"
                  className="filter-input"
                  aria-label="Scheduled Appointment Date and Time"
                  value={appointmentForm.scheduledAt}
                  onChange={(e) => setAppointmentForm({ ...appointmentForm, scheduledAt: e.target.value })}
                />
                <input
                  type="text"
                  className="filter-input"
                  placeholder="Purpose / Notes"
                  value={appointmentForm.purpose}
                  onChange={(e) => setAppointmentForm({ ...appointmentForm, purpose: e.target.value })}
                />
                <button type="submit" className="btn-primary" disabled={savingAppointment}>
                  {savingAppointment ? "Scheduling..." : "+ Schedule Appointment"}
                </button>
              </form>

              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Ref #</th>
                      <th>Subject</th>
                      <th>Guest &amp; Phone</th>
                      <th>Scheduled Date &amp; Time</th>
                      <th>Purpose</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAppointments.length === 0 ? (
                      <tr><td colSpan="7">No matching appointments scheduled.</td></tr>
                    ) : (
                      filteredAppointments.map((a) => (
                        <tr key={a.id}>
                          <td><strong>{a.referenceCode}</strong></td>
                          <td><strong>{a.title}</strong></td>
                          <td>
                            <div>{a.counterpartyName || "—"}</div>
                            {a.phone && (
                              <a href={`tel:${a.phone}`} style={{ color: "#0369A1", fontWeight: 800, fontSize: "0.8rem" }}>
                                📞 {a.phone}
                              </a>
                            )}
                          </td>
                          <td>
                            {rescheduleTargetId === a.id ? (
                              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                                <input
                                  type="datetime-local"
                                  className="filter-input"
                                  style={{ padding: "5px 8px", fontSize: "0.8rem" }}
                                  value={rescheduleDateInput}
                                  onChange={(e) => setRescheduleDateInput(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="btn-primary"
                                  disabled={rescheduleSaving}
                                  style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                                  onClick={() => handleSaveReschedule(a.id)}
                                >
                                  {rescheduleSaving ? "Saving..." : "Save"}
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: "5px 8px", fontSize: "0.78rem" }}
                                  onClick={() => { setRescheduleTargetId(null); setRescheduleDateInput(""); }}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <strong>{formatDateTimeSafe(a.scheduledAt)}</strong>
                            )}
                          </td>
                          <td>{a.purpose || "—"}</td>
                          <td
                            style={{
                              fontWeight: 800,
                              color:
                                a.status === "COMPLETED" || a.status === "CONFIRMED"
                                  ? "#047857"
                                  : a.status === "CANCELLED"
                                    ? "#B91C1C"
                                    : "#0369A1"
                            }}
                          >
                            {a.status}
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              {a.status === "SCHEDULED" && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => handleUpdateRecordStatus(a.id, "CONFIRMED")}
                                >
                                  ✓ Confirm
                                </button>
                              )}
                              {a.status !== "COMPLETED" && a.status !== "CANCELLED" && (
                                <>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => {
                                      setRescheduleTargetId(a.id);
                                      setRescheduleDateInput(toDatetimeLocalValue(a.scheduledAt));
                                    }}
                                  >
                                    🗓️ Reschedule
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => handleUpdateRecordStatus(a.id, "COMPLETED")}
                                  >
                                    ✅ Complete
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => handleUpdateRecordStatus(a.id, "CANCELLED")}
                                  >
                                    ✕ Cancel
                                  </button>
                                </>
                              )}
                              {a.phone && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() =>
                                    openPrefilledSms(
                                      a.counterpartyName,
                                      a.phone,
                                      "PARENT",
                                      `Reminder from ${schoolName}: Your appointment "${a.title}" with the Headmaster is scheduled for ${formatDateTimeSafe(a.scheduledAt)}.`
                                    )
                                  }
                                >
                                  📲 SMS
                                </button>
                              )}
                              {confirmDeleteId === a.id ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    disabled={deletingRecordId === a.id}
                                    style={{ borderColor: "#DC2626", background: "#DC2626", color: "#FFFFFF" }}
                                    onClick={() => handleDeleteRecord(a)}
                                  >
                                    {deletingRecordId === a.id ? "Deleting..." : "Confirm Delete"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ borderColor: "#DC2626", color: "#B91C1C" }}
                                  aria-label={`Delete appointment ${a.referenceCode}`}
                                  onClick={() => handleDeleteRecord(a)}
                                >
                                  🗑️
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: SCHOOL STATIONERY & EXPENSE SYNC */}
          {activeTab === "stationery" && (
            <div className="role-workspace-card">
              <SchoolStationeryHubPanel
                currentUser={currentUser}
                mode="SECRETARY"
                isDark={isNavyMode}
                externalSearchQuery={searchQuery}
                onExpenseRecorded={() => fetchSecretaryData()}
              />
            </div>
          )}

          {/* TAB 4B: HEADMASTER DEFAULTERS PARENT/STUDENT MOBILE CALL CHECKUPS & FEEDBACK */}
          {activeTab === "defaultersFollowup" && (
            <div className="role-workspace-card" data-testid="secretary-defaulters-followup-panel">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📞</span> HEADMASTER DEFAULTERS PHONE CHECKUPS &amp; FEEDBACK TO HEADMASTER</h2>
                  <p>
                    Call students or parents/guardians directly via their mobile contacts to verify reasons for missed exams, absenteeism, or unsubmitted assignments, then report your verified checkup feedback back to the Headmaster.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                  {[
                    { id: "PENDING", label: `Pending (${pendingFollowupsCount})` },
                    { id: "REPORTED", label: `Reported (${defaulterFollowups.length - pendingFollowupsCount})` },
                    { id: "ALL", label: `All (${defaulterFollowups.length})` }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFollowupFilter(f.id)}
                      className={followupFilter === f.id ? "btn-primary" : "btn-secondary"}
                      style={{ padding: "6px 12px", fontSize: "0.8rem" }}
                    >
                      {f.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "6px 12px", fontSize: "0.8rem" }}
                    onClick={fetchSecretaryData}
                  >
                    🔄 Refresh
                  </button>
                </div>
              </div>

              {filteredFollowups.length === 0 ? (
                <div style={{ padding: "24px", textAlign: "center", borderRadius: "12px", border: "1.5px dashed #CBD5E1" }}>
                  No matching defaulter phone checkup directives in this view.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                  {filteredFollowups.map((item) => {
                    const draft = followupDrafts[item.id] || {};
                    const isReported = item.status === "REPORTED_TO_HEADMASTER";
                    const defaultPhone = item.parentPhone || item.studentPhone || "";
                    return (
                      <div
                        key={item.id}
                        data-testid={`secretary-followup-card-${item.id}`}
                        style={{
                          background: isNavyMode ? "rgba(15, 23, 42, 0.88)" : "#FFFFFF",
                          border: isReported ? "2px solid #047857" : "2px solid #D97706",
                          borderRadius: "12px",
                          padding: "16px",
                          color: isNavyMode ? "#F8FAFC" : "#111827",
                          display: "flex",
                          flexDirection: "column",
                          gap: "10px"
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px" }}>
                          <div>
                            <strong style={{ fontSize: "1.02rem", color: isNavyMode ? "#FFFFFF" : "#4A0404" }}>
                              {item.studentName} • <span style={{ color: isNavyMode ? "#38BDF8" : "#0369A1" }}>{item.classOrLevel}</span>
                            </strong>
                            <div style={{ fontSize: "0.84rem", color: isNavyMode ? "#FDE68A" : "#92400E", fontWeight: 800, marginTop: "3px" }}>
                              Issue: {String(item.category || "").replace(/_/g, " ")} — {item.issueDetail}
                            </div>
                            <div style={{ fontSize: "0.82rem", color: isNavyMode ? "#CBD5E1" : "#334155", marginTop: "3px" }}>
                              Headmaster Directive ({item.dispatchedByName}): {item.headmasterNote}
                            </div>
                          </div>
                          <span
                            style={{
                              padding: "4px 10px",
                              borderRadius: "999px",
                              fontSize: "0.76rem",
                              fontWeight: 800,
                              background: isReported ? "#DCFCE7" : "#FEF3C7",
                              border: `1px solid ${isReported ? "#047857" : "#D97706"}`,
                              color: isReported ? "#065F46" : "#92400E"
                            }}
                          >
                            {isReported ? "✓ Feedback Sent to Headmaster" : "⏳ Pending Mobile Phone Checkup"}
                          </span>
                        </div>

                        {/* Clickable Mobile Contacts + Direct SMS Prefill */}
                        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", background: isNavyMode ? "rgba(2, 6, 23, 0.6)" : "#F8FAFC", border: "1px solid #CBD5E1", padding: "10px 12px", borderRadius: "8px", fontSize: "0.84rem" }}>
                          <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
                            <div>
                              👨‍👩‍👧 Parent ({item.parentName || "Guardian"}):{" "}
                              {item.parentPhone ? (
                                <a href={`tel:${item.parentPhone}`} style={{ color: "#047857", fontWeight: 900, textDecoration: "underline" }}>
                                  📞 {item.parentPhone}
                                </a>
                              ) : (
                                <span style={{ color: "#64748B" }}>Not recorded</span>
                              )}
                            </div>
                            <div>
                              📱 Student Mobile:{" "}
                              {item.studentPhone ? (
                                <a href={`tel:${item.studentPhone}`} style={{ color: "#0369A1", fontWeight: 900, textDecoration: "underline" }}>
                                  📞 {item.studentPhone}
                                </a>
                              ) : (
                                <span style={{ color: "#64748B" }}>Not recorded</span>
                              )}
                            </div>
                          </div>
                          {defaultPhone && (
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                              onClick={() =>
                                openPrefilledSms(
                                  item.parentName || item.studentName,
                                  defaultPhone,
                                  item.parentPhone ? "PARENT" : "STUDENT",
                                  `Dear ${item.parentName || "Parent/Guardian"}, ${schoolName} Office is following up regarding ${item.studentName} (${String(item.category || "").replace(/_/g, " ")}). Please contact the School Secretary.`
                                )
                              }
                            >
                              📲 Send Follow-Up SMS
                            </button>
                          )}
                        </div>

                        {isReported && item.secretaryReport && editingFollowupId !== item.id ? (
                          <div style={{ background: "#ECFDF5", border: "1.5px solid #047857", borderRadius: "8px", padding: "10px 12px", fontSize: "0.84rem", color: "#064E3B" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", flexWrap: "wrap" }}>
                              <strong>
                                ✓ Checkup Report Submitted to Headmaster ({item.secretaryReport.contactCalled} • {item.secretaryReport.phoneDialed} • {String(item.secretaryReport.callOutcome || "").replace(/_/g, " ")}):
                              </strong>
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: "4px 10px", fontSize: "0.75rem" }}
                                onClick={() => {
                                  setFollowupDrafts((p) => ({
                                    ...p,
                                    [item.id]: {
                                      contactCalled: item.secretaryReport.contactCalled || (item.parentPhone ? "PARENT" : "STUDENT"),
                                      phoneDialed: item.secretaryReport.phoneDialed || defaultPhone,
                                      callOutcome: item.secretaryReport.callOutcome || "REACHED_VERIFIED",
                                      verifiedReason: item.secretaryReport.verifiedReason || "",
                                      expectedReturnDate: item.secretaryReport.expectedReturnDate || "",
                                      secretaryNotes: item.secretaryReport.secretaryNotes || ""
                                    }
                                  }));
                                  setEditingFollowupId(item.id);
                                }}
                              >
                                ✏️ Update Report
                              </button>
                            </div>
                            <div style={{ marginTop: "4px", fontWeight: 700 }}>{item.secretaryReport.verifiedReason}</div>
                            {item.secretaryReport.secretaryNotes && (
                              <div style={{ marginTop: "3px", fontSize: "0.8rem" }}>Notes: {item.secretaryReport.secretaryNotes}</div>
                            )}
                            {item.secretaryReport.expectedReturnDate && (
                              <div style={{ color: "#0369A1", marginTop: "3px", fontSize: "0.8rem", fontWeight: 700 }}>
                                Expected Return Date: {item.secretaryReport.expectedReturnDate}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))", gap: "8px" }}>
                            <div>
                              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 800, marginBottom: "3px" }}>Contact Dialed</label>
                              <select
                                className="filter-select"
                                style={{ width: "100%" }}
                                value={draft.contactCalled || (item.parentPhone ? "PARENT" : "STUDENT")}
                                onChange={(e) => setFollowupDrafts((p) => ({ ...p, [item.id]: { ...p[item.id], contactCalled: e.target.value } }))}
                              >
                                <option value="PARENT">Called Parent / Guardian</option>
                                <option value="STUDENT">Called Student Directly</option>
                                <option value="BOTH">Called Both Parent &amp; Student</option>
                              </select>
                            </div>
                            <div>
                              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 800, marginBottom: "3px" }}>Mobile Number Dialed</label>
                              <input
                                type="tel"
                                className="filter-input"
                                style={{ width: "100%" }}
                                placeholder="Mobile Number Dialed"
                                value={draft.phoneDialed !== undefined ? draft.phoneDialed : defaultPhone}
                                onChange={(e) => setFollowupDrafts((p) => ({ ...p, [item.id]: { ...p[item.id], phoneDialed: e.target.value } }))}
                              />
                            </div>
                            <div>
                              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 800, marginBottom: "3px" }}>Call Outcome</label>
                              <select
                                className="filter-select"
                                style={{ width: "100%" }}
                                value={draft.callOutcome || "REACHED_VERIFIED"}
                                onChange={(e) => setFollowupDrafts((p) => ({ ...p, [item.id]: { ...p[item.id], callOutcome: e.target.value } }))}
                              >
                                <option value="REACHED_VERIFIED">Reached — Reason Verified</option>
                                <option value="MEDICAL_EXCUSE">Medical / Illness Confirmed</option>
                                <option value="PROMISED_RETURN">Parent Promised Return / Submission</option>
                                <option value="FINANCIAL_CHALLENGE">Family / Transport Challenge</option>
                                <option value="NO_ANSWER_RETRY">No Answer — Scheduled Retry</option>
                              </select>
                            </div>
                            <div>
                              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 800, marginBottom: "3px" }}>Expected Return Date</label>
                              <input
                                type="date"
                                className="filter-input"
                                style={{ width: "100%" }}
                                value={draft.expectedReturnDate || ""}
                                onChange={(e) => setFollowupDrafts((p) => ({ ...p, [item.id]: { ...p[item.id], expectedReturnDate: e.target.value } }))}
                              />
                            </div>
                            <input
                              type="text"
                              className="filter-input"
                              style={{ gridColumn: "1 / -1" }}
                              data-testid={`secretary-verified-reason-input-${item.id}`}
                              placeholder="Enter exact verified reason given by student or parent during phone checkup *"
                              value={draft.verifiedReason || ""}
                              onChange={(e) => setFollowupDrafts((p) => ({ ...p, [item.id]: { ...p[item.id], verifiedReason: e.target.value } }))}
                            />
                            <input
                              type="text"
                              className="filter-input"
                              style={{ gridColumn: "1 / -1" }}
                              placeholder="Additional Secretariat Follow-Up Notes (Optional)"
                              value={draft.secretaryNotes || ""}
                              onChange={(e) => setFollowupDrafts((p) => ({ ...p, [item.id]: { ...p[item.id], secretaryNotes: e.target.value } }))}
                            />
                            <button
                              type="button"
                              data-testid={`secretary-submit-report-btn-${item.id}`}
                              disabled={submittingFollowupId === item.id}
                              onClick={() => handleSubmitDefaulterCheckupReport(item)}
                              style={{
                                gridColumn: "1 / -1",
                                background: "linear-gradient(135deg, #059669, #10b981)",
                                color: "#FFFFFF",
                                border: "1px solid #6EE7B7",
                                borderRadius: "8px",
                                padding: "10px 14px",
                                fontWeight: 900,
                                cursor: submittingFollowupId === item.id ? "wait" : "pointer",
                                fontSize: "0.86rem"
                              }}
                            >
                              {submittingFollowupId === item.id ? "Sending Report..." : "✅ Submit Verified Checkup Feedback to Headmaster"}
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

          {/* TAB 5: VIDEO/VOICE CALLS & DIRECT SMS DISPATCH */}
          {activeTab === "calls" && (
            <div className="role-workspace-card" data-testid="secretary-calls-tab" style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              <LiveCallLauncherAndReceiver
                variant="FULL_STUDIO"
                userRole="SECRETARY"
                currentUser={currentUser}
                onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
              />

              {/* Direct School SMS Dispatch Desk */}
              <div style={{ border: "1.5px solid #D4AF37", borderRadius: "12px", padding: "16px", background: isNavyMode ? "rgba(15, 23, 42, 0.85)" : "#FFFFFF" }}>
                <h3 style={{ margin: "0 0 6px", color: isNavyMode ? "#FDE68A" : "#4A0404", fontSize: "1.02rem", fontWeight: 900 }}>
                  📲 Front-Desk Direct School SMS Dispatch
                </h3>
                <p style={{ margin: "0 0 12px", fontSize: "0.82rem", color: isNavyMode ? "#CBD5E1" : "#475569" }}>
                  Send official secretariat SMS notices directly to parents, guardians, visitors, or staff members via the school&apos;s SMS gateway.
                </p>
                <form onSubmit={handleSendFrontDeskSms} data-testid="secretary-direct-sms-form" style={{ display: "grid", gap: "10px" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "10px" }}>
                    <input
                      type="text"
                      className="filter-input"
                      placeholder="Recipient Full Name"
                      value={smsForm.recipientName}
                      onChange={(e) => setSmsForm({ ...smsForm, recipientName: e.target.value })}
                    />
                    <input
                      type="tel"
                      required
                      className="filter-input"
                      placeholder="Recipient Mobile Number *"
                      value={smsForm.phone}
                      onChange={(e) => setSmsForm({ ...smsForm, phone: e.target.value })}
                    />
                    <select
                      className="filter-select"
                      value={smsForm.recipientRole}
                      onChange={(e) => setSmsForm({ ...smsForm, recipientRole: e.target.value })}
                    >
                      <option value="PARENT">Parent / Guardian</option>
                      <option value="STUDENT">Student</option>
                      <option value="TEACHER">Teacher / Lecturer</option>
                      <option value="STAFF">School Staff</option>
                      <option value="VISITOR">Campus Visitor</option>
                    </select>
                  </div>
                  <textarea
                    rows={3}
                    required
                    className="filter-input"
                    placeholder="Type official SMS message from School Secretariat *"
                    value={smsForm.message}
                    onChange={(e) => setSmsForm({ ...smsForm, message: e.target.value })}
                  />
                  <div>
                    <button type="submit" className="btn-primary" disabled={sendingSms}>
                      {sendingSms ? "Sending SMS..." : "📤 Send Official School SMS"}
                    </button>
                  </div>
                </form>
              </div>

              <DirectSMSInboxPanel
                currentUser={currentUser}
                onReplyToSender={(msg) =>
                  openPrefilledSms(
                    msg.senderName || "Institutional Contact",
                    msg.senderPhone || "",
                    msg.senderRole || "STAFF",
                    ""
                  )
                }
              />

              {/* Secretariat Live Voice Note Recorder & Persisted Audio Feed */}
              <div style={{ border: "1.5px solid #D4AF37", borderRadius: "12px", padding: "16px", background: isNavyMode ? "rgba(15, 23, 42, 0.85)" : "#FFFFFF", display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <h3 style={{ margin: 0, color: isNavyMode ? "#FDE68A" : "#4A0404", fontSize: "1.02rem", fontWeight: 900 }}>
                    🎙️ Official Secretariat Voice Notes Dispatch &amp; Archive
                  </h3>
                  <select
                    className="filter-select"
                    aria-label="Voice Note Recipient Audience"
                    value={voiceRecipient}
                    onChange={(e) => setVoiceRecipient(e.target.value)}
                  >
                    <option value="Headmaster & Academic Staff">To: Headmaster &amp; Academic Staff</option>
                    <option value="All Parents & Guardians">To: All Parents &amp; Guardians</option>
                    <option value="All Faculty & Teaching Staff">To: All Faculty &amp; Teaching Staff</option>
                    <option value="School Operations & Clinic Team">To: School Operations &amp; Clinic Team</option>
                  </select>
                </div>
                <VoiceNoteRecorder
                  role="SECRETARY"
                  currentUser={currentUser}
                  onSendVoiceNote={handleSendSecretaryVoiceNote}
                />
                {voiceNotes.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "4px" }}>
                    <div style={{ fontSize: "0.8rem", fontWeight: 800, color: isNavyMode ? "#CBD5E1" : "#334155" }}>
                      Recent Persisted School Voice Notes ({voiceNotes.length})
                    </div>
                    {voiceNotes.slice(0, 6).map((vn) => (
                      <div
                        key={vn.id}
                        style={{
                          padding: "10px 12px",
                          borderRadius: "10px",
                          border: "1px solid #CBD5E1",
                          background: isNavyMode ? "rgba(2, 6, 23, 0.65)" : "#F8FAFC",
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px"
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "6px", fontSize: "0.8rem" }}>
                          <strong>{vn.senderName || "School Office"} ({vn.senderRole || "STAFF"}) → {vn.recipient || "School Community"}</strong>
                          <span style={{ color: "#64748B" }}>{formatDateTimeSafe(vn.sentAt)}</span>
                        </div>
                        {vn.voiceNote?.audioUrl && (
                          <audio controls preload="none" src={vn.voiceNote.audioUrl} style={{ width: "100%", height: "34px" }} />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: OWN PERSONAL HEALTH & CLINIC DOSSIER (STRICT CONFIDENTIALITY) */}
          {activeTab === "clinic" && (
            <div className="role-workspace-card">
              <SchoolClinicHubPanel
                currentUser={currentUser}
                mode="SELF"
                searchQuery={searchQuery}
                onUnauthorized={handleSessionExpired}
                onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
              />
            </div>
          )}
        </main>
      </GBSDashboardBlueprintShell>

      <UniversalRoleGuideModal
        role="SECRETARY"
        isOpen={showGuideModal}
        onClose={() => setShowGuideModal(false)}
      />

      <UniversalDigitalIDCardModal
        isOpen={showMyIdCardModal}
        onClose={() => setShowMyIdCardModal(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
