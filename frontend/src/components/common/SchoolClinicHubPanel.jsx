import React, { useState, useEffect, useCallback } from "react";
import apiClient from "../../api/client/apiClient";
import { getTenantScopedRecord, setTenantScopedRecord } from "../../utils/institutionScope";
import { isDemoSandboxMode } from "../../utils/tokenStorage";
import { checkDemoEntryLimit, trackDemoEntryCreated } from "../../utils/demoLimitGuard";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../utils/schoolBranding";
import StaffAttendanceClockWidget from "./StaffAttendanceClockWidget";

const BLOOD_GROUPS = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-", "Pending Screening"];
const GENOTYPES = ["AA", "AS", "SS", "AC", "SC", "Pending Screening"];
const DISPOSITIONS = [
  "TREATED_AND_RETURNED_TO_CLASS",
  "ADMITTED_TO_SICKBAY",
  "SENT_HOME_TO_PARENT",
  "REFERRED_TO_HOSPITAL",
  "TEACHER_SICK_LEAVE"
];

const REFERRAL_ROLES = ["STUDENT", "TEACHER", "LECTURER", "STAFF", "ADMIN", "HR", "ACCOUNTANT", "SECRETARY"];
const REFERRAL_URGENCIES = [
  { value: "EMERGENCY_CRITICAL", label: "🚨 Emergency / Critical" },
  { value: "URGENT", label: "⚠️ Urgent Referral" },
  { value: "ROUTINE_SPECIALIST", label: "📋 Routine Specialist Reference" }
];
const REFERRAL_TRANSPORTS = [
  { value: "SCHOOL_AMBULANCE", label: "🚑 School Ambulance" },
  { value: "EXTERNAL_AMBULANCE", label: "🚑 External / National Ambulance (EMS)" },
  { value: "SCHOOL_VEHICLE", label: "🚐 Official School Vehicle" },
  { value: "PARENT_PICKUP", label: "🚗 Parent / Family Emergency Pickup" }
];
const REFERRAL_STATUS_LABELS = {
  TRANSFERRED_EN_ROUTE: "🚑 En Route / Transferred",
  ADMITTED_AT_HOSPITAL: "🏥 Admitted at Hospital",
  UNDER_SPECIALIST_CARE: "🩺 Under Specialist Care",
  STABILIZED: "💚 Stabilized",
  DISCHARGED_RETURNED_TO_CAMPUS: "✅ Discharged & Returned to Campus"
};

function formatVitalsDisplay(vitals) {
  if (!vitals || typeof vitals !== "object") return "Not recorded";
  const parts = [
    vitals.temperatureC ? `${vitals.temperatureC}°C` : null,
    vitals.bloodPressure ? `BP ${vitals.bloodPressure}` : null,
    vitals.pulseBpm ? `${vitals.pulseBpm} bpm` : null,
    vitals.weightKg ? `${vitals.weightKg} kg` : null
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" • ") : "Not recorded";
}

export default function SchoolClinicHubPanel({
  mode = "STUDENT", // Clinical operations ONLY for "CLINIC_DOCTOR" | "CLINIC_NURSE" | "DOCTOR" | "NURSE" | "CLINIC"; all other portals are strictly Read-Only Personal Health Status!
  currentUser = null,
  onFeedback = null,
  forcedSubTab = null,
  onSubTabChange = null,
  hideInternalClockWidget = false,
  searchQuery = "",
  onUnauthorized = null
}) {
  const normalizedMode = String(mode || "STUDENT").toUpperCase();
  const isClinicOperator = ["CLINIC_DOCTOR", "CLINIC_NURSE", "DOCTOR", "NURSE", "CLINIC"].includes(normalizedMode);

  const [internalSubTab, setInternalSubTab] = useState(isClinicOperator ? "DIRECTORY_PROFILES" : "MY_HEALTH");
  const resolvedForcedTab = forcedSubTab === "REFERRALS" ? "HOSPITAL_REFERRALS" : forcedSubTab;
  const activeSubTab = resolvedForcedTab || internalSubTab;
  const setActiveSubTab = (next) => {
    setInternalSubTab(next);
    if (typeof onSubTabChange === "function") onSubTabChange(next);
  };
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  const [profiles, setProfiles] = useState([]);
  const [visits, setVisits] = useState([]);
  const [summary, setSummary] = useState(null);
  const [inventory, setInventory] = useState([]);
  const [referrals, setReferrals] = useState([]);
  const [referralSummary, setReferralSummary] = useState(null);
  const [referralFilter, setReferralFilter] = useState("ALL"); // ALL | STUDENT | TEACHER_LECTURER | ACTIVE | RETURNED

  // Clinic Doctor/Nurse Cross-Portal Dossier & Staff/Student Directory Filters
  const [pullQuery, setPullQuery] = useState("");
  const [pulledDossier, setPulledDossier] = useState(null);
  const [directoryFilter, setDirectoryFilter] = useState("ALL"); // ALL | STUDENT | STAFF_TEACHER
  const [selectedPersonId, setSelectedPersonId] = useState(null);

  const callerEmail = String(currentUser?.email || "").trim().toLowerCase();
  const callerFullName = `${currentUser?.firstName || ""} ${currentUser?.lastName || ""}`.trim();

  const [visitForm, setVisitForm] = useState({
    patientName: "",
    patientRole: "STUDENT",
    patientEmail: "",
    classOrDepartment: "",
    admissionNumber: "",
    emergencyPhone: "",
    temperatureC: "",
    bloodPressure: "",
    pulseBpm: "",
    chiefComplaint: "",
    diagnosis: "",
    treatmentGiven: "",
    medicationDispensed: "",
    dosageQty: 1,
    disposition: "TREATED_AND_RETURNED_TO_CLASS",
    notifyEmergencyContact: true
  });

  const [profileForm, setProfileForm] = useState({
    fullName: isClinicOperator ? "" : (callerFullName || ""),
    personRole: isClinicOperator
      ? "STUDENT"
      : (normalizedMode === "TEACHER" ? "TEACHER" : normalizedMode === "STAFF" || normalizedMode === "HR" || normalizedMode === "ACCOUNTANT" ? "STAFF" : "STUDENT"),
    email: isClinicOperator ? "" : (currentUser?.email || ""),
    phone: isClinicOperator ? "" : (currentUser?.phone || ""),
    admissionNumber: "",
    classOrDepartment: "",
    bloodGroup: "O+",
    genotype: "AA",
    allergies: "None Reported",
    chronicConditions: "None Reported",
    nhisNumber: "",
    emergencyContactName: "",
    emergencyContactPhone: ""
  });

  const [medForm, setMedForm] = useState({
    itemName: "",
    category: "ANALGESIC",
    quantity: 50,
    reorderLevel: 15,
    unit: "tablets"
  });

  const [referralForm, setReferralForm] = useState({
    patientName: "",
    patientRole: "STUDENT",
    patientEmail: "",
    admissionOrStaffId: "",
    classOrDepartment: "",
    destinationHospital: "",
    hospitalWardUnit: "Accident & Emergency Unit",
    hospitalPhone: "",
    hospitalAddress: "",
    urgencyLevel: "URGENT",
    transportMode: "SCHOOL_AMBULANCE",
    escortOfficerName: callerFullName || "",
    escortOfficerPhone: currentUser?.phone || "",
    vitalsSummary: "",
    clinicalReason: "",
    preliminaryDiagnosis: "",
    treatmentGivenBeforeTransfer: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    guardianNotified: true
  });

  const isDemo = isDemoSandboxMode();

  const notify = (text, isError = false) => {
    setStatusMsg({ text, isError });
    if (typeof onFeedback === "function") onFeedback(text, isError);
  };

  const loadClinicData = useCallback(async () => {
    setLoading(true);
    try {
      const requests = [
        apiClient.get("/clinic/profiles"),
        apiClient.get("/clinic/visits"),
        apiClient.get("/clinic/referrals")
      ];
      if (isClinicOperator) {
        requests.push(apiClient.get("/clinic/inventory"));
      }

      const settled = await Promise.allSettled(requests);
      for (const item of settled) {
        if (item.status === "rejected" && item.reason?.response?.status === 401) {
          if (typeof onUnauthorized === "function") onUnauthorized();
          return;
        }
      }

      const firstFailed = settled.find((item) => item.status === "rejected");
      if (firstFailed && !isDemo) {
        const errMsg = firstFailed.reason?.response?.data?.message || firstFailed.reason?.message || "Failed to sync clinic data from server.";
        setStatusMsg({ text: errMsg, isError: true });
      }

      const profRes = settled[0]?.status === "fulfilled" ? settled[0].value : null;
      const visRes = settled[1]?.status === "fulfilled" ? settled[1].value : null;
      const refRes = settled[2]?.status === "fulfilled" ? settled[2].value : null;
      const invRes = isClinicOperator && settled[3]?.status === "fulfilled" ? settled[3].value : null;

      let nextProfiles = profRes?.data?.data?.profiles;
      let nextVisits = visRes?.data?.data?.visits;

      if (!Array.isArray(nextProfiles)) {
        const localProfs = isDemo ? getTenantScopedRecord("clinic_profiles", []) : [];
        nextProfiles = isClinicOperator
          ? localProfs
          : localProfs.filter((p) => {
              const e = String(p.email || "").toLowerCase();
              const g = String(p.guardianEmail || "").toLowerCase();
              return callerEmail && (e === callerEmail || g === callerEmail);
            });
      } else if (!isClinicOperator && nextProfiles.length > 1 && normalizedMode !== "PARENT") {
        // Strict medical confidentiality: non-clinic portals ONLY show the active user's own profile (never fall back to another user's slice)
        nextProfiles = nextProfiles.filter((p) => {
          const e = String(p.email || "").toLowerCase();
          const nm = String(p.fullName || "").toLowerCase();
          return (callerEmail && e === callerEmail) || (callerFullName && nm === callerFullName.toLowerCase());
        });
      }

      if (!Array.isArray(nextVisits)) {
        const localVisits = isDemo ? getTenantScopedRecord("clinic_visits", []) : [];
        nextVisits = isClinicOperator
          ? localVisits
          : localVisits.filter((v) => {
              const pe = String(v.patientEmail || "").toLowerCase();
              const ge = String(v.guardianEmail || "").toLowerCase();
              return callerEmail && (pe === callerEmail || ge === callerEmail);
            });
      } else if (!isClinicOperator && normalizedMode !== "PARENT") {
        nextVisits = nextVisits.filter((v) => {
          const pe = String(v.patientEmail || "").toLowerCase();
          const pn = String(v.patientName || "").toLowerCase();
          return (callerEmail && pe === callerEmail) || (callerFullName && pn === callerFullName.toLowerCase());
        });
      }

      setProfiles(nextProfiles);
      setVisits(nextVisits);
      const nextReferrals = Array.isArray(refRes?.data?.data?.referrals)
        ? refRes.data.data.referrals
        : (isDemo ? getTenantScopedRecord("clinic_hospital_referrals", []) : []);
      setReferrals(nextReferrals);
      setReferralSummary(isClinicOperator ? refRes?.data?.data?.summary ?? null : null);
      setSummary(isClinicOperator ? visRes?.data?.data?.summary ?? null : null);
      setInventory(isClinicOperator ? invRes?.data?.data?.inventory ?? (isDemo ? getTenantScopedRecord("clinic_inventory", []) : []) : []);
    } finally {
      setLoading(false);
    }
  }, [isClinicOperator, isDemo, callerEmail, callerFullName, normalizedMode, onUnauthorized]);

  useEffect(() => {
    loadClinicData();
  }, [loadClinicData]);

  const handleSelectDirectoryPerson = (selectedId) => {
    const matched = profiles.find((p) => String(p.id) === String(selectedId));
    if (!matched) return;
    setVisitForm((prev) => ({
      ...prev,
      patientName: matched.fullName || prev.patientName,
      patientRole: matched.personRole || "STUDENT",
      patientEmail: matched.email || "",
      classOrDepartment: matched.classOrDepartment || "",
      admissionNumber: matched.admissionNumber || "",
      emergencyPhone: matched.emergencyContactPhone || matched.phone || ""
    }));
  };

  const handlePullRecords = async (e, explicitQuery = null) => {
    if (e) e.preventDefault();
    if (!isClinicOperator) return;
    const effectiveQuery = explicitQuery !== null ? String(explicitQuery) : pullQuery.trim();
    if (explicitQuery !== null) setPullQuery(effectiveQuery);
    setLoading(true);
    try {
      const res = await apiClient.get(`/clinic/pull-record?query=${encodeURIComponent(effectiveQuery)}`);
      setPulledDossier(res?.data?.data || null);
      notify(`🔍 Pulled ${res?.data?.data?.totalProfilesMatched ?? 0} medical profile(s) & ${res?.data?.data?.totalVisitsMatched ?? 0} clinic visit(s) across all linked portals.`);
    } catch (err) {
      if (err?.response?.status === 401 && typeof onUnauthorized === "function") {
        onUnauthorized();
        return;
      }
      if (!isDemo) {
        setPulledDossier(null);
        notify(err?.response?.data?.message || err.message || "Failed to pull clinical dossier from server.", true);
        return;
      }
      const q = effectiveQuery.toLowerCase();
      const matchedProfiles = profiles.filter((p) => !q || `${p.fullName} ${p.email} ${p.admissionNumber}`.toLowerCase().includes(q));
      const matchedVisits = visits.filter((v) => !q || `${v.patientName} ${v.patientEmail} ${v.diagnosis}`.toLowerCase().includes(q));
      setPulledDossier({
        query: effectiveQuery,
        matchedProfiles,
        matchedVisits,
        clinicSmsAlerts: [],
        totalProfilesMatched: matchedProfiles.length,
        totalVisitsMatched: matchedVisits.length,
        pulledAt: new Date().toISOString()
      });
    } finally {
      setLoading(false);
    }
  };

  const handleAdmitOrTreat = async (e) => {
    e.preventDefault();
    if (!isClinicOperator) {
      return notify("Access Denied: Only School Clinic Doctors and Nurses can operate the School Clinic.", true);
    }
    if (!visitForm.patientName || !visitForm.chiefComplaint) {
      return notify("Patient Name and Symptoms / Chief Complaint are required.", true);
    }
    const demoCheck = checkDemoEntryLimit("clinic", "School Clinic Records", visits.length);
    if (!demoCheck.allowed) {
      return notify(demoCheck.message, true);
    }
    setSubmitting(true);
    try {
      const res = await apiClient.post("/clinic/visits", visitForm);
      const created = res?.data?.data?.visit;
      trackDemoEntryCreated("clinic");
      await loadClinicData();
      if (isDemo && created) {
        setTenantScopedRecord("clinic_visits", [created, ...visits]);
      }
      setVisitForm((prev) => ({ ...prev, chiefComplaint: "", diagnosis: "", treatmentGiven: "" }));
      notify(res?.data?.message || `🏥 Recorded ${created.patientRole} '${created.patientName}' in School Clinic (${created.disposition}).`);
    } catch (err) {
      if (err?.response?.status === 401 && typeof onUnauthorized === "function") return onUnauthorized();
      if (isDemo && !err?.response) {
        trackDemoEntryCreated("clinic");
        const localRec = { id: `CLV-${Date.now()}`, ...visitForm, vitals: { temperatureC: visitForm.temperatureC, bloodPressure: visitForm.bloodPressure, pulseBpm: visitForm.pulseBpm }, createdAt: new Date().toISOString() };
        const nextV = [localRec, ...visits];
        setVisits(nextV);
        setTenantScopedRecord("clinic_visits", nextV);
        return notify(`✅ [Offline Demo] Clinic consultation queued for ${localRec.patientName}.`);
      }
      notify(err?.response?.data?.message || err.message || "Failed to record Clinic visit.", true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMutationError = (err, fallbackMsg) => {
    if (err?.response?.status === 401 && typeof onUnauthorized === "function") {
      onUnauthorized();
      return;
    }
    notify(err?.response?.data?.message || err?.message || fallbackMsg, true);
  };

  const handleDischargeFromSickbay = async (visitId, nextDisposition = "TREATED_AND_RETURNED_TO_CLASS") => {
    if (!isClinicOperator || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiClient.patch(`/clinic/visits/${visitId}`, { disposition: nextDisposition, discharge: true });
      await loadClinicData();
      notify(res?.data?.message || `✅ Patient cleared from Sickbay (${nextDisposition}).`);
    } catch (err) {
      handleMutationError(err, "Failed to update disposition.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveMedicalProfile = async (e) => {
    e.preventDefault();
    if (!isClinicOperator) {
      return notify("Access Denied: Only School Clinic Doctors and Nurses can edit medical dossiers.", true);
    }
    if (!profileForm.fullName && !profileForm.email) {
      return notify("Full Name or Email is required for Admission Medical Registration.", true);
    }
    const demoCheck = checkDemoEntryLimit("clinic", "School Clinic Medical Profiles", profiles.length);
    if (!demoCheck.allowed) {
      return notify(demoCheck.message, true);
    }
    setSubmitting(true);
    try {
      const res = await apiClient.post("/clinic/profiles", profileForm);
      const saved = res?.data?.data?.profile;
      trackDemoEntryCreated("clinic");
      await loadClinicData();
      if (isDemo && saved) {
        setTenantScopedRecord("clinic_profiles", [saved, ...profiles]);
      }
      setProfileForm((prev) => ({ ...prev, fullName: "", email: "", phone: "", admissionNumber: "", nhisNumber: "" }));
      notify(res?.data?.message || `📋 Medical dossier updated cleanly for ${saved.fullName}.`);
    } catch (err) {
      handleMutationError(err, "Failed to save Medical Dossier.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddInventory = async (e) => {
    e.preventDefault();
    if (!isClinicOperator) return;
    if (!medForm.itemName.trim()) return notify("Medicine name is required.", true);
    const demoCheck = checkDemoEntryLimit("clinic", "School Clinic Pharmacy Items", inventory.length);
    if (!demoCheck.allowed) {
      return notify(demoCheck.message, true);
    }
    setSubmitting(true);
    try {
      const res = await apiClient.post("/clinic/inventory", medForm);
      trackDemoEntryCreated("clinic");
      await loadClinicData();
      setMedForm({ itemName: "", category: "ANALGESIC", quantity: 50, reorderLevel: 15, unit: "tablets" });
      notify(res?.data?.message || `💊 Updated School Clinic pharmacy stock cleanly.`);
    } catch (err) {
      handleMutationError(err, "Failed to update clinic stock.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectReferralPerson = (selectedId) => {
    const matched = profiles.find((p) => String(p.id) === String(selectedId));
    if (!matched) return;
    setReferralForm((prev) => ({
      ...prev,
      patientName: matched.fullName || prev.patientName,
      patientRole: matched.personRole || "STUDENT",
      patientEmail: matched.email || "",
      admissionOrStaffId: matched.admissionNumber || "",
      classOrDepartment: matched.classOrDepartment || "",
      emergencyContactName: matched.emergencyContactName || "Parent / Next of Kin",
      emergencyContactPhone: matched.emergencyContactPhone || matched.phone || ""
    }));
  };

  const handleCreateReferral = async (e) => {
    e.preventDefault();
    if (!isClinicOperator) {
      return notify("Access Denied: Only School Clinic Doctors and Nurses can log hospital referrals.", true);
    }
    if (!referralForm.patientName.trim() || !referralForm.destinationHospital.trim() || !referralForm.clinicalReason.trim()) {
      return notify("Patient Name, Destination Hospital, and Clinical Reason are required.", true);
    }
    setSubmitting(true);
    try {
      const res = await apiClient.post("/clinic/referrals", referralForm);
      const created = res?.data?.data?.referral;
      await loadClinicData();
      if (isDemo && created) {
        setTenantScopedRecord("clinic_hospital_referrals", [created, ...referrals]);
      }
      setReferralForm((prev) => ({
        ...prev,
        patientName: "",
        patientEmail: "",
        admissionOrStaffId: "",
        classOrDepartment: "",
        destinationHospital: "",
        hospitalPhone: "",
        hospitalAddress: "",
        clinicalReason: "",
        preliminaryDiagnosis: "",
        treatmentGivenBeforeTransfer: ""
      }));
      notify(res?.data?.message || `🚑 Hospital transfer recorded cleanly for ${created?.patientName || referralForm.patientName}.`);
    } catch (err) {
      handleMutationError(err, "Failed to record hospital transfer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateReferralStatus = async (referralId, nextStatus) => {
    if (!isClinicOperator || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiClient.patch(`/clinic/referrals/${referralId}`, { status: nextStatus });
      await loadClinicData();
      notify(res?.data?.message || `✅ Hospital transfer updated to ${REFERRAL_STATUS_LABELS[nextStatus] || nextStatus}.`);
    } catch (err) {
      handleMutationError(err, "Failed to update hospital transfer status.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintReferralSlip = (refItem) => {
    if (!refItem || typeof window === "undefined") return;
    const win = window.open("", "_blank", "width=760,height=880");
    if (!win) {
      notify("Popup blocked — please allow popups to print the Official Hospital Referral Slip.", true);
      return;
    }
    const esc = (s) => String(s || "—").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const officialSchoolName = getActiveSchoolName({ isDeveloper: false });
    const officialSchoolLogo = getActiveSchoolLogo() || "/assets/gbs_crest_badge.jpg";
    win.document.write(`<!DOCTYPE html>
<html><head><title>${esc(officialSchoolName)} — Hospital Referral Slip (${esc(refItem.referralCode)})</title>
<style>
  body { font-family: 'Times New Roman', Times, Georgia, serif; color: #000000; margin: 28px; line-height: 1.5; }
  .hdr { background: #4A0404; color: #fff; padding: 18px 22px; border-bottom: 4px solid #D4AF37; border-radius: 10px 10px 0 0; display: flex; align-items: center; gap: 14px; }
  .hdr img { width: 52px; height: 52px; border-radius: 50%; border: 2px solid #D4AF37; object-fit: cover; }
  .hdr .inst { font-size: 13px; font-weight: 900; color: #FEF3C7; letter-spacing: 0.6px; text-transform: uppercase; }
  .hdr h1 { margin: 2px 0 0; font-size: 19px; }
  .hdr p { margin: 4px 0 0; color: #FEF3C7; font-size: 12.5px; }
  .box { border: 1.5px solid #CBD5E1; border-top: none; padding: 18px 22px; border-radius: 0 0 10px 10px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
  .field { background: #F8FAFC; padding: 10px 12px; border-radius: 6px; border: 1px solid #E2E8F0; }
  .lbl { font-size: 11px; font-weight: 800; color: #4A0404; text-transform: uppercase; display: block; }
  .val { font-size: 14px; font-weight: 700; color: #161925; }
  .full { margin-bottom: 12px; background: #FFFBEB; border: 1px solid #D4AF37; padding: 12px; border-radius: 6px; }
  .sig { display: flex; justify-content: space-between; margin-top: 32px; font-size: 12px; }
  .sig div { border-top: 1px solid #334155; padding-top: 6px; width: 42%; text-align: center; }
</style></head>
<body>
  <div class="hdr">
    <img src="${esc(officialSchoolLogo)}" alt="Institution Crest" />
    <div>
      <div class="inst">${esc(officialSchoolName)}</div>
      <h1>OFFICIAL SCHOOL CLINIC HOSPITAL TRANSFER &amp; REFERRAL SLIP</h1>
      <p>Referral Code: ${esc(refItem.referralCode)} • Urgency: ${esc(refItem.urgencyLevel)} • Dispatched: ${esc(String(refItem.transferredAt || refItem.createdAt || "").replace("T", " ").slice(0, 16))}</p>
    </div>
  </div>
  <div class="box">
    <div class="grid">
      <div class="field"><span class="lbl">Patient Full Name</span><span class="val">${esc(refItem.patientName)}</span></div>
      <div class="field"><span class="lbl">Campus Role &amp; ID</span><span class="val">${esc(refItem.patientRole)} • ${esc(refItem.admissionOrStaffId)}</span></div>
      <div class="field"><span class="lbl">Class / Department</span><span class="val">${esc(refItem.classOrDepartment)}</span></div>
      <div class="field"><span class="lbl">Current Status</span><span class="val">${esc(REFERRAL_STATUS_LABELS[refItem.status] || refItem.status)}</span></div>
      <div class="field"><span class="lbl">Receiving Hospital</span><span class="val">${esc(refItem.destinationHospital)}</span></div>
      <div class="field"><span class="lbl">Ward / Specialist Unit &amp; Phone</span><span class="val">${esc(refItem.hospitalWardUnit)} ${refItem.hospitalPhone ? "• " + esc(refItem.hospitalPhone) : ""}</span></div>
      <div class="field"><span class="lbl">Transport &amp; Escort Officer</span><span class="val">${esc(refItem.transportMode)} • ${esc(refItem.escortOfficerName)} (${esc(refItem.escortOfficerPhone)})</span></div>
      <div class="field"><span class="lbl">Emergency Contact / Guardian</span><span class="val">${esc(refItem.emergencyContactName)} • ${esc(refItem.emergencyContactPhone)}</span></div>
    </div>
    <div class="full"><span class="lbl">Vitals Summary</span><div class="val">${esc(refItem.vitalsSummary)}</div></div>
    <div class="full"><span class="lbl">Clinical Reason &amp; Preliminary Diagnosis</span><div class="val">${esc(refItem.clinicalReason)} ${refItem.preliminaryDiagnosis && refItem.preliminaryDiagnosis !== refItem.clinicalReason ? " — " + esc(refItem.preliminaryDiagnosis) : ""}</div></div>
    <div class="full"><span class="lbl">First Aid / Treatment Given Before Transfer</span><div class="val">${esc(refItem.treatmentGivenBeforeTransfer)}</div></div>
    <div class="sig">
      <div>Referring School Clinician: ${esc(refItem.referringClinicianName)} (${esc(refItem.referringClinicianRole)})</div>
      <div>Receiving Hospital Officer Stamp &amp; Signature</div>
    </div>
  </div>
  <script>window.print();</script>
</body></html>`);
    win.document.close();
  };

  // STRICT READ-ONLY PERSONAL / LINKED-WARD MEDICAL HEALTH STATUS FOR ALL NON-CLINIC STAFF & USERS
  // (Headmaster, Teacher, Secretary, Accountant, HR, Non-Teaching Staff, Student, Parent)
  // They ONLY see their medical health status WITHOUT editing and CANNOT see what is happening inside the School Clinic.
  if (!isClinicOperator) {
    const isParentView = normalizedMode === "PARENT";
    const readonlyQ = String(searchQuery || "").trim().toLowerCase();
    const visibleVisits = readonlyQ
      ? visits.filter((v) => `${v.chiefComplaint || ""} ${v.diagnosis || ""} ${v.medicationDispensed || ""} ${v.disposition || ""}`.toLowerCase().includes(readonlyQ))
      : visits;
    const visibleReferrals = readonlyQ
      ? referrals.filter((r) => `${r.referralCode || ""} ${r.destinationHospital || ""} ${r.clinicalReason || ""} ${r.status || ""}`.toLowerCase().includes(readonlyQ))
      : referrals;
    const latestVisit = visits[0] || null;
    const primaryProfile = profiles[0] || null;
    const healthClearance = primaryProfile?.medicalClearanceStatus || (latestVisit && !latestVisit.dischargedAt && latestVisit.disposition === "ADMITTED_TO_SICKBAY" ? "UNDER_OBSERVATION" : "CLEARED");

    return (
      <div
        className="role-workspace-card"
        data-testid="clinic-readonly-health-status"
        style={{ padding: "22px", borderRadius: "16px", marginBottom: "24px" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "16px" }}>
          <div>
            <span style={{ fontSize: "0.75rem", fontWeight: 800, color: "#f5d061", letterSpacing: "1px", textTransform: "uppercase" }}>
              🔒 {isParentView ? "Linked Ward Medical Health Status (View Only)" : "Personal Medical Health Status (Read-Only)"}
            </span>
            <h2 style={{ margin: "4px 0 0 0", color: "#ffffff", fontSize: "1.35rem" }}>
              {isParentView ? "My Ward Medical Health Status" : "My Personal Medical Health Status"}
            </h2>
            <p style={{ margin: "4px 0 0 0", fontSize: "0.82rem", color: "#cbd5e1" }}>
              Medical confidentiality enforced: You can only view {isParentView ? "your linked child's" : "your own"} verified health status without editing. School Clinic operations are strictly restricted to School Doctors and Nurses on the separate School Clinic Dashboard.
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <span
              style={{
                background: healthClearance === "CLEARED" ? "rgba(16, 185, 129, 0.22)" : "rgba(245, 158, 11, 0.22)",
                border: `1px solid ${healthClearance === "CLEARED" ? "#34d399" : "#f59e0b"}`,
                color: healthClearance === "CLEARED" ? "#6ee7b7" : "#fde68a",
                borderRadius: "999px",
                padding: "6px 14px",
                fontWeight: 900,
                fontSize: "0.78rem"
              }}
            >
              🩺 Health Status: {healthClearance.replace(/_/g, " ")}
            </span>
            <button
              type="button"
              onClick={loadClinicData}
              disabled={loading}
              style={{
                background: "rgba(212, 175, 55, 0.2)",
                border: "1px solid #d4af37",
                color: "#f5d061",
                borderRadius: "10px",
                padding: "8px 14px",
                fontWeight: 800,
                cursor: "pointer"
              }}
            >
              {loading ? "⏳ Syncing..." : "🔄 Refresh Health Status"}
            </button>
          </div>
        </div>

        {statusMsg && (
          <div
            style={{
              padding: "10px 14px",
              borderRadius: "10px",
              marginBottom: "14px",
              fontWeight: 700,
              background: statusMsg.isError ? "rgba(220, 38, 38, 0.25)" : "rgba(16, 185, 129, 0.22)",
              border: `1px solid ${statusMsg.isError ? "#f87171" : "#34d399"}`,
              color: statusMsg.isError ? "#fecaca" : "#a7f3d0"
            }}
          >
            {statusMsg.text}
          </div>
        )}

        <div style={{ display: "grid", gap: "16px" }}>
          <div>
            <h4 style={{ margin: "0 0 10px 0", color: "#f5d061" }}>
              🪪 {isParentView ? "Linked Ward Medical Health Summary (Read-Only)" : "My Baseline Medical Health Summary (Read-Only)"}
            </h4>
            {profiles.length === 0 ? (
              <div style={{ padding: "14px", borderRadius: "10px", background: "rgba(6, 15, 30, 0.5)", color: "#cbd5e1", fontSize: "0.86rem" }}>
                No medical screening profile has been recorded yet{isParentView ? " for your linked ward" : " for your account"}. Please visit the School Clinic so a School Doctor or Nurse can update your medical status.
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "12px" }}>
                {profiles.map((p) => (
                  <div key={p.id} style={{ padding: "14px", borderRadius: "12px", background: "rgba(6, 15, 30, 0.72)", border: "1px solid rgba(212, 175, 55, 0.45)" }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 800, color: "#f5d061" }}>
                      {p.personRole} • {p.admissionNumber || "REGISTERED"} • STATUS: {p.medicalClearanceStatus || "CLEARED"}
                    </div>
                    <strong style={{ display: "block", fontSize: "1.02rem", color: "#ffffff", margin: "4px 0" }}>{p.fullName}</strong>
                    <div style={{ fontSize: "0.82rem", color: "#cbd5e1", lineHeight: 1.55 }}>
                      <div>Blood Group: <strong style={{ color: "#7dd3fc" }}>{p.bloodGroup}</strong> • Genotype: <strong>{p.genotype}</strong></div>
                      <div>Allergies: <strong>{p.allergies || "None Reported"}</strong></div>
                      <div>Chronic Conditions: <strong>{p.chronicConditions || "None Reported"}</strong></div>
                      <div>Immunization: <strong>{p.immunizationStatus || "Verified"}</strong></div>
                      <div>Emergency Contact: <strong>{p.emergencyContactPhone || p.phone || "On File"}</strong></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h4 style={{ margin: "0 0 10px 0", color: "#7dd3fc" }}>
              🩺 {isParentView ? "Linked Ward Medical Checkup Status" : "My Personal Medical Checkup History"} ({visibleVisits.length})
            </h4>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
                <thead>
                  <tr>
                    <th style={thStyle}>Date</th>
                    <th style={thStyle}>Vitals</th>
                    <th style={thStyle}>Clinical Assessment</th>
                    <th style={thStyle}>Prescribed Care</th>
                    <th style={thStyle}>Health Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleVisits.length === 0 ? (
                    <tr><td colSpan={5} style={{ padding: "14px", textAlign: "center", color: "#94a3b8" }}>{readonlyQ ? `No medical visits match "${searchQuery}".` : "No personal clinic consultations recorded yet."}</td></tr>
                  ) : visibleVisits.map((v) => (
                    <tr key={v.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                      <td style={tdStyle}>{String(v.createdAt || "").slice(0, 10) || "Recent"}</td>
                      <td style={tdStyle}>{formatVitalsDisplay(v.vitals)}</td>
                      <td style={tdStyle}>{v.chiefComplaint}<br /><strong style={{ color: "#7dd3fc" }}>{v.diagnosis || "Evaluated"}</strong></td>
                      <td style={tdStyle}>{v.medicationDispensed || "Clinical Rest"}</td>
                      <td style={tdStyle}><span style={{ color: "#6ee7b7", fontWeight: 800 }}>{v.dischargedAt ? `DISCHARGED (${v.disposition})` : v.disposition}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {visibleReferrals.length > 0 && (
            <div>
              <h4 style={{ margin: "0 0 10px 0", color: "#fbbf24" }}>
                🚑 {isParentView ? "Linked Ward External Hospital Transfer / Referral Notices" : "My External Hospital Transfer / Referral Notices"} ({visibleReferrals.length})
              </h4>
              <div style={{ display: "grid", gap: "10px" }}>
                {visibleReferrals.map((r) => (
                  <div
                    key={r.id}
                    style={{
                      padding: "13px 15px",
                      borderRadius: "12px",
                      background: "rgba(74, 4, 4, 0.35)",
                      border: "1.5px solid #D4AF37",
                      color: "#f8fafc"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "4px" }}>
                      <strong style={{ color: "#FEF3C7" }}>
                        {r.referralCode} • {r.destinationHospital} ({r.hospitalWardUnit})
                      </strong>
                      <span style={{ fontSize: "0.78rem", fontWeight: 800, color: "#6ee7b7" }}>
                        {REFERRAL_STATUS_LABELS[r.status] || r.status}
                      </span>
                    </div>
                    <div style={{ fontSize: "0.82rem", color: "#e2e8f0", lineHeight: 1.5 }}>
                      <div>Reason: <strong>{r.clinicalReason}</strong></div>
                      <div>Escort: <strong>{r.escortOfficerName}</strong> {r.escortOfficerPhone ? `(${r.escortOfficerPhone})` : ""} • Transferred: {String(r.transferredAt || r.createdAt || "").slice(0, 16).replace("T", " ")}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // SCHOOL DOCTORS & NURSES CLINICAL OPERATIONS VIEW (DEDICATED SCHOOL CLINIC DASHBOARD ONLY)
  const normSearch = String(searchQuery || "").trim().toLowerCase();
  const staffAndTeachersCount = profiles.filter((p) => String(p.personRole || "").toUpperCase() !== "STUDENT").length;
  const studentsCount = profiles.filter((p) => String(p.personRole || "").toUpperCase() === "STUDENT").length;
  const filteredDirectory = profiles.filter((p) => {
    const r = String(p.personRole || "").toUpperCase();
    if (directoryFilter === "STUDENT" && r !== "STUDENT") return false;
    if (directoryFilter === "STAFF_TEACHER" && r === "STUDENT") return false;
    if (normSearch) {
      const hay = `${p.fullName || ""} ${p.email || ""} ${p.admissionNumber || ""} ${p.classOrDepartment || ""} ${p.bloodGroup || ""} ${p.allergies || ""}`.toLowerCase();
      if (!hay.includes(normSearch)) return false;
    }
    return true;
  });
  const filteredVisits = normSearch
    ? visits.filter((v) => `${v.patientName || ""} ${v.patientRole || ""} ${v.classOrDepartment || ""} ${v.chiefComplaint || ""} ${v.diagnosis || ""} ${v.medicationDispensed || ""}`.toLowerCase().includes(normSearch))
    : visits;
  const filteredInventoryList = normSearch
    ? inventory.filter((m) => `${m.itemName || ""} ${m.category || ""}`.toLowerCase().includes(normSearch))
    : inventory;

  const selectedProfile = profiles.find((p) => String(p.id) === String(selectedPersonId)) || null;
  const selectedProfileVisits = selectedProfile
    ? visits.filter((v) =>
        (selectedProfile.email && String(v.patientEmail || "").toLowerCase() === String(selectedProfile.email).toLowerCase()) ||
        (selectedProfile.personId && String(v.patientId || "") === String(selectedProfile.personId)) ||
        String(v.patientName || "").toLowerCase() === String(selectedProfile.fullName || "").toLowerCase()
      )
    : [];

  return (
    <div className="role-workspace-card" style={{ padding: "22px", borderRadius: "16px", marginBottom: "24px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "16px" }}>
        <div>
          <span style={{ fontSize: "0.75rem", fontWeight: 800, color: "#f5d061", letterSpacing: "1px", textTransform: "uppercase" }}>
            🏥 School Clinic Clinical Operations • Doctors &amp; Nurses Only
          </span>
          <h2 style={{ margin: "4px 0 0 0", color: "#ffffff", fontSize: "1.35rem" }}>
            Complete Staff &amp; Student Medical Registry, Sickbay &amp; Pharmacy Hub
          </h2>
        </div>
        <button
          type="button"
          onClick={loadClinicData}
          disabled={loading}
          style={{
            background: "rgba(212, 175, 55, 0.2)",
            border: "1px solid #d4af37",
            color: "#f5d061",
            borderRadius: "10px",
            padding: "8px 14px",
            fontWeight: 800,
            cursor: "pointer"
          }}
        >
          {loading ? "⏳ Syncing Clinic..." : "🔄 Pull Latest Clinic Records"}
        </button>
      </div>

      {/* Live Cross-Portal KPI Summary */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px", marginBottom: "16px" }}>
        <div style={kpiCardStyle}>
          <span style={{ fontSize: "0.76rem", color: "#cbd5e1" }}>All Staff &amp; Student Profiles</span>
          <strong style={{ fontSize: "1.55rem", color: "#f5d061" }}>{summary?.totalRegisteredProfiles ?? profiles.length}</strong>
          <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>Students: {studentsCount} • Staff/Teachers: {staffAndTeachersCount}</span>
        </div>
        <div style={kpiCardStyle}>
          <span style={{ fontSize: "0.76rem", color: "#cbd5e1" }}>Clinic Consultations</span>
          <strong style={{ fontSize: "1.55rem", color: "#7dd3fc" }}>{summary?.totalClinicVisits ?? visits.length}</strong>
          <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>Student: {summary?.studentVisits ?? 0} • Teacher/Staff: {summary?.teacherAndStaffVisits ?? 0}</span>
        </div>
        <div style={kpiCardStyle}>
          <span style={{ fontSize: "0.76rem", color: "#cbd5e1" }}>Active Sickbay Occupancy</span>
          <strong style={{ fontSize: "1.55rem", color: (summary?.activeSickbayCount || 0) > 0 ? "#fb7185" : "#6ee7b7" }}>{summary?.activeSickbayCount ?? 0}</strong>
          <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>Admitted Now Across Campus</span>
        </div>
        <div style={kpiCardStyle}>
          <span style={{ fontSize: "0.76rem", color: "#cbd5e1" }}>Pharmacy Low-Stock Alerts</span>
          <strong style={{ fontSize: "1.55rem", color: "#fcd34d" }}>{summary?.lowStockItemsCount ?? 0}</strong>
          <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>Medicine Supplies Monitored</span>
        </div>
        <div style={kpiCardStyle}>
          <span style={{ fontSize: "0.76rem", color: "#cbd5e1" }}>External Hospital Transfers</span>
          <strong style={{ fontSize: "1.55rem", color: (referralSummary?.activeTransfers || 0) > 0 ? "#fbbf24" : "#6ee7b7" }}>
            {referralSummary?.totalReferrals ?? referrals.length}
          </strong>
          <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
            Active: {referralSummary?.activeTransfers ?? referrals.filter((r) => r.status !== "DISCHARGED_RETURNED_TO_CAMPUS").length} • Students / Teachers / Lecturers
          </span>
        </div>
      </div>

      {/* School Clinic Medical Officer (Doctor / Nurse) Clock-In & Clock-Out Desk */}
      {!hideInternalClockWidget && (
        <StaffAttendanceClockWidget
          isClinicDesk={true}
          currentUser={currentUser}
          onFeedback={notify}
        />
      )}

      {/* Cross-Portal Medical Record Pull Bar */}
      <form onSubmit={(e) => handlePullRecords(e, null)} style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "16px", padding: "12px", background: "rgba(6, 15, 30, 0.72)", borderRadius: "12px", border: "1px solid rgba(56, 189, 248, 0.35)" }}>
        <input
          value={pullQuery}
          onChange={(e) => setPullQuery(e.target.value)}
          placeholder="🔍 Pull linked medical record by Student/Staff Name, Email, Class/Dept, or Admission/Staff ID..."
          style={{ ...inputStyle, flex: 1, minWidth: "240px" }}
        />
        <button type="submit" style={primaryBtnStyle}>🔍 Pull Medical Dossier Across System</button>
      </form>

      {statusMsg && (
        <div style={{
          padding: "10px 14px",
          borderRadius: "10px",
          marginBottom: "14px",
          fontWeight: 700,
          background: statusMsg.isError ? "rgba(220, 38, 38, 0.25)" : "rgba(16, 185, 129, 0.22)",
          border: `1px solid ${statusMsg.isError ? "#f87171" : "#34d399"}`,
          color: statusMsg.isError ? "#fecaca" : "#a7f3d0"
        }}>
          {statusMsg.text}
        </div>
      )}

      {pulledDossier && (
        <div style={{ marginBottom: "16px", padding: "14px", borderRadius: "12px", background: "rgba(15, 35, 71, 0.78)", border: "1.5px solid #38bdf8" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <strong style={{ color: "#7dd3fc" }}>📂 Pulled Cross-Portal Medical Record ({pulledDossier.totalProfilesMatched} Profile(s), {pulledDossier.totalVisitsMatched} Visit(s))</strong>
            <button type="button" onClick={() => setPulledDossier(null)} style={{ background: "transparent", border: "1px solid #64748b", color: "#cbd5e1", borderRadius: "6px", padding: "2px 8px", cursor: "pointer" }}>✕ Close</button>
          </div>
          <div style={{ display: "grid", gap: "8px", fontSize: "0.84rem" }}>
            {(pulledDossier.matchedProfiles || []).slice(0, 8).map((p) => (
              <div key={p.id} style={{ padding: "8px 10px", borderRadius: "8px", background: "rgba(6, 15, 30, 0.7)" }}>
                <strong>{p.fullName}</strong> ({p.personRole} • {p.admissionNumber} • {p.classOrDepartment}) — Blood: <strong style={{ color: "#f5d061" }}>{p.bloodGroup}</strong> | Genotype: <strong>{p.genotype}</strong> | Allergies: <strong>{p.allergies}</strong> | Emergency: {p.emergencyContactPhone || "N/A"}
              </div>
            ))}
            {(pulledDossier.matchedVisits || []).slice(0, 8).map((v) => (
              <div key={v.id} style={{ padding: "8px 10px", borderRadius: "8px", background: "rgba(6, 15, 30, 0.5)", borderLeft: "3px solid #34d399" }}>
                <strong>{v.patientName}</strong> ({String(v.createdAt || "").slice(0, 10)}): {v.chiefComplaint} → <strong>{v.diagnosis}</strong> [{v.disposition}] — Rx: {v.medicationDispensed || "Clinical Rest"}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clinic Sub-Navigation Tabs (isolated class name so DashboardTabPageController never mistakes it for primary portal tabs) */}
      <div
        className="clinic-subtab-nav"
        style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "16px" }}
      >
        {[
          { id: "DIRECTORY_PROFILES", label: `👥 All Staff & Student Health Profiles (${profiles.length})` },
          { id: "TREAT_ADMIT", label: "🩺 Admit / Treat Student or Staff" },
          { id: "REGISTRATIONS", label: `📋 Admission Medical Registry (${profiles.length})` },
          { id: "VISITS", label: `🏥 Clinic Visits & Sickbay Log (${visits.length})` },
          { id: "HOSPITAL_REFERRALS", label: `🚑 Hospital Transfers & Referrals (${referrals.length})` },
          { id: "INVENTORY", label: `💊 Clinic Pharmacy Stock (${inventory.length})` }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`role-tab-btn ${activeSubTab === t.id ? "active" : ""}`}
            onClick={() => setActiveSubTab(t.id)}
            style={{ padding: "8px 14px", borderRadius: "10px", fontWeight: 700, cursor: "pointer" }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 0: HEADMASTER COMPLETE ALL STAFF & STUDENT HEALTH PROFILES */}
      {activeSubTab === "DIRECTORY_PROFILES" && (
        <div style={{ display: "grid", gap: "16px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            {[
              { key: "ALL", label: `All Profiles (${profiles.length})` },
              { key: "STUDENT", label: `Students (${studentsCount})` },
              { key: "STAFF_TEACHER", label: `Teachers & Staff (${staffAndTeachersCount})` }
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setDirectoryFilter(f.key)}
                style={{
                  background: directoryFilter === f.key ? "#d4af37" : "rgba(15, 35, 71, 0.7)",
                  color: directoryFilter === f.key ? "#081833" : "#f8fafc",
                  border: "1px solid #d4af37",
                  borderRadius: "8px",
                  padding: "6px 12px",
                  fontWeight: 800,
                  fontSize: "0.8rem",
                  cursor: "pointer"
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          {selectedProfile && (
            <div style={{ padding: "16px", borderRadius: "12px", background: "rgba(15, 35, 71, 0.9)", border: "1.5px solid #f5d061" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                <strong style={{ color: "#f5d061", fontSize: "1rem" }}>
                  🪪 Complete Health Dossier: {selectedProfile.fullName} ({selectedProfile.personRole})
                </strong>
                <button type="button" onClick={() => setSelectedPersonId(null)} style={{ background: "transparent", border: "1px solid #94a3b8", color: "#f8fafc", borderRadius: "6px", padding: "4px 10px", cursor: "pointer" }}>
                  ✕ Close Dossier
                </button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "10px", fontSize: "0.84rem", color: "#e2e8f0", marginBottom: "12px" }}>
                <div><strong>Email:</strong> {selectedProfile.email || "—"}</div>
                <div><strong>ID / Admission No:</strong> {selectedProfile.admissionNumber || "—"}</div>
                <div><strong>Class / Department:</strong> {selectedProfile.classOrDepartment || "—"}</div>
                <div><strong>Blood Group / Genotype:</strong> {selectedProfile.bloodGroup} / {selectedProfile.genotype}</div>
                <div><strong>Allergies:</strong> {selectedProfile.allergies || "None Reported"}</div>
                <div><strong>Chronic Conditions:</strong> {selectedProfile.chronicConditions || "None Reported"}</div>
                <div><strong>NHIS ID:</strong> {selectedProfile.nhisNumber || "Pending"}</div>
                <div><strong>Emergency Contact:</strong> {selectedProfile.emergencyContactPhone || selectedProfile.phone || "—"}</div>
              </div>
              <div style={{ fontSize: "0.82rem", color: "#cbd5e1" }}>
                <strong style={{ color: "#7dd3fc" }}>Recorded Clinic Visits ({selectedProfileVisits.length}):</strong>
                {selectedProfileVisits.length === 0 ? (
                  <p style={{ margin: "6px 0 0 0", color: "#94a3b8" }}>No clinic visits recorded yet for this individual.</p>
                ) : (
                  <ul style={{ margin: "6px 0 0 0", paddingLeft: "18px" }}>
                    {selectedProfileVisits.map((v) => (
                      <li key={v.id}>
                        {String(v.createdAt || "").slice(0, 10)}: {v.chiefComplaint} — <strong>{v.diagnosis}</strong> [{v.disposition}] (Rx: {v.medicationDispensed || "None"})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {filteredDirectory.length === 0 ? (
            <div style={{ padding: "18px", textAlign: "center", color: "#94a3b8", background: "rgba(6, 15, 30, 0.45)", borderRadius: "12px" }}>
              No Staff or Student clinic profiles recorded in this filter yet.
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(265px, 1fr))", gap: "12px" }}>
              {filteredDirectory.map((p) => {
                const initials = String(p.fullName || "GB").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
                const isStudent = String(p.personRole || "").toUpperCase() === "STUDENT";
                return (
                  <div key={p.id} style={{ padding: "14px", borderRadius: "12px", background: "rgba(6, 15, 30, 0.72)", border: "1px solid rgba(212, 175, 55, 0.42)", display: "flex", flexDirection: "column", gap: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <div style={{ width: "42px", height: "42px", borderRadius: "50%", background: isStudent ? "linear-gradient(135deg, #0284c7, #0f2347)" : "linear-gradient(135deg, #b45309, #0f2347)", border: "1.5px solid #f5d061", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: "0.9rem", flexShrink: 0 }}>
                        {initials || "GB"}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: "block", color: "#ffffff", fontSize: "0.96rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.fullName}</strong>
                        <span style={{ fontSize: "0.72rem", fontWeight: 800, color: isStudent ? "#7dd3fc" : "#f5d061" }}>
                          {p.personRole} • {p.admissionNumber || "REG"}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "#cbd5e1", lineHeight: 1.45 }}>
                      <div>Dept/Class: <strong>{p.classOrDepartment || "General"}</strong></div>
                      <div>Blood: <strong style={{ color: "#f5d061" }}>{p.bloodGroup}</strong> | Genotype: <strong>{p.genotype}</strong></div>
                      <div>Allergies: <strong>{p.allergies || "None"}</strong></div>
                      <div>Emergency: <strong>{p.emergencyContactPhone || p.phone || "On File"}</strong></div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedPersonId(p.id)}
                      style={{ marginTop: "auto", background: "rgba(56, 189, 248, 0.16)", border: "1px solid #38bdf8", color: "#bae6fd", borderRadius: "8px", padding: "6px 10px", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                    >
                      📂 Open Complete Health Profile
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 1: ADMIT / TREAT STUDENT OR TEACHER */}
      {activeSubTab === "TREAT_ADMIT" && (
        <form onSubmit={handleAdmitOrTreat} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(205px, 1fr))", gap: "12px", padding: "16px", background: "rgba(6, 15, 30, 0.6)", borderRadius: "12px", border: "1px solid rgba(212, 175, 55, 0.35)" }}>
          <h4 style={{ gridColumn: "1 / -1", margin: 0, color: "#f5d061" }}>
            🩺 Treat Patient or Admit to School Sickbay (Students, Teachers &amp; Staff)
          </h4>

          {profiles.length > 0 && (
            <select onChange={(e) => handleSelectDirectoryPerson(e.target.value)} defaultValue="" style={{ ...inputStyle, gridColumn: "1 / -1" }}>
              <option value="">-- Optional: Autofill from Admitted Student / Staff Directory --</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.fullName} ({p.personRole} • {p.admissionNumber} • {p.classOrDepartment})</option>
              ))}
            </select>
          )}

          <select value={visitForm.patientRole} onChange={(e) => setVisitForm({ ...visitForm, patientRole: e.target.value })} style={inputStyle}>
            <option value="STUDENT">Student</option>
            <option value="TEACHER">Teacher / Lecturer</option>
            <option value="STAFF">General Staff</option>
          </select>
          <input required placeholder="Patient Full Name *" value={visitForm.patientName} onChange={(e) => setVisitForm({ ...visitForm, patientName: e.target.value })} style={inputStyle} />
          <input placeholder="Email Address" value={visitForm.patientEmail} onChange={(e) => setVisitForm({ ...visitForm, patientEmail: e.target.value })} style={inputStyle} />
          <input placeholder="Class / Department" value={visitForm.classOrDepartment} onChange={(e) => setVisitForm({ ...visitForm, classOrDepartment: e.target.value })} style={inputStyle} />
          <input placeholder="Admission / Staff ID" value={visitForm.admissionNumber} onChange={(e) => setVisitForm({ ...visitForm, admissionNumber: e.target.value })} style={inputStyle} />
          <input placeholder="Emergency / Parent Phone" value={visitForm.emergencyPhone} onChange={(e) => setVisitForm({ ...visitForm, emergencyPhone: e.target.value })} style={inputStyle} />
          <input placeholder="Temp (°C) e.g. 37.8" value={visitForm.temperatureC} onChange={(e) => setVisitForm({ ...visitForm, temperatureC: e.target.value })} style={inputStyle} />
          <input placeholder="Blood Pressure e.g. 115/75" value={visitForm.bloodPressure} onChange={(e) => setVisitForm({ ...visitForm, bloodPressure: e.target.value })} style={inputStyle} />
          <input required placeholder="Symptoms / Chief Complaint *" value={visitForm.chiefComplaint} onChange={(e) => setVisitForm({ ...visitForm, chiefComplaint: e.target.value })} style={{ ...inputStyle, gridColumn: "1 / -1" }} />
          <input placeholder="Clinical Diagnosis / Nurse Note" value={visitForm.diagnosis} onChange={(e) => setVisitForm({ ...visitForm, diagnosis: e.target.value })} style={inputStyle} />
          <select value={visitForm.medicationDispensed} onChange={(e) => setVisitForm({ ...visitForm, medicationDispensed: e.target.value })} style={inputStyle}>
            <option value="">-- Medication Dispensed (Optional) --</option>
            {inventory.map((m) => <option key={m.id} value={m.itemName}>{m.itemName} (Stock: {m.quantity})</option>)}
          </select>
          <select value={visitForm.disposition} onChange={(e) => setVisitForm({ ...visitForm, disposition: e.target.value })} style={inputStyle}>
            {DISPOSITIONS.map((d) => <option key={d} value={d}>{d.replace(/_/g, " ")}</option>)}
          </select>
          <label style={{ display: "flex", alignItems: "center", gap: "8px", color: "#bae6fd", fontSize: "0.84rem" }}>
            <input type="checkbox" checked={visitForm.notifyEmergencyContact} onChange={(e) => setVisitForm({ ...visitForm, notifyEmergencyContact: e.target.checked })} />
            Dispatch Parent / Emergency SMS Alert
          </label>
          <button type="submit" disabled={submitting} style={{ ...primaryBtnStyle, gridColumn: "1 / -1" }}>
            {submitting ? "⏳ Recording Consultation..." : "🏥 Record Clinic Visit & Sync Across School Portals"}
          </button>
        </form>
      )}

      {/* TAB 2: BASELINE ADMISSION MEDICAL REGISTRATIONS */}
      {activeSubTab === "REGISTRATIONS" && (
        <div style={{ display: "grid", gap: "16px" }}>
          <form onSubmit={handleSaveMedicalProfile} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))", gap: "10px", padding: "16px", background: "rgba(6, 15, 30, 0.6)", borderRadius: "12px" }}>
            <h4 style={{ gridColumn: "1 / -1", margin: 0, color: "#f5d061" }}>📋 Register / Update Admission Medical Record (Students, Teachers &amp; Staff)</h4>
            <select value={profileForm.personRole} onChange={(e) => setProfileForm({ ...profileForm, personRole: e.target.value })} style={inputStyle}>
              <option value="STUDENT">Student</option>
              <option value="TEACHER">Teacher / Lecturer</option>
              <option value="STAFF">General Staff</option>
            </select>
            <input required placeholder="Full Name *" value={profileForm.fullName} onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })} style={inputStyle} />
            <input placeholder="Email Address" value={profileForm.email} onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })} style={inputStyle} />
            <input placeholder="Admission / Staff Number" value={profileForm.admissionNumber} onChange={(e) => setProfileForm({ ...profileForm, admissionNumber: e.target.value })} style={inputStyle} />
            <input placeholder="Class / Department" value={profileForm.classOrDepartment} onChange={(e) => setProfileForm({ ...profileForm, classOrDepartment: e.target.value })} style={inputStyle} />
            <select value={profileForm.bloodGroup} onChange={(e) => setProfileForm({ ...profileForm, bloodGroup: e.target.value })} style={inputStyle}>
              {BLOOD_GROUPS.map((bg) => <option key={bg} value={bg}>Blood: {bg}</option>)}
            </select>
            <select value={profileForm.genotype} onChange={(e) => setProfileForm({ ...profileForm, genotype: e.target.value })} style={inputStyle}>
              {GENOTYPES.map((g) => <option key={g} value={g}>Genotype: {g}</option>)}
            </select>
            <input placeholder="Known Allergies (e.g. Penicillin)" value={profileForm.allergies} onChange={(e) => setProfileForm({ ...profileForm, allergies: e.target.value })} style={inputStyle} />
            <input placeholder="Chronic Conditions (e.g. Asthma)" value={profileForm.chronicConditions} onChange={(e) => setProfileForm({ ...profileForm, chronicConditions: e.target.value })} style={inputStyle} />
            <input placeholder="NHIS / Health Insurance ID" value={profileForm.nhisNumber} onChange={(e) => setProfileForm({ ...profileForm, nhisNumber: e.target.value })} style={inputStyle} />
            <input placeholder="Emergency Parent/Kin Phone" value={profileForm.emergencyContactPhone} onChange={(e) => setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value })} style={inputStyle} />
            <button type="submit" disabled={submitting} style={{ ...primaryBtnStyle, gridColumn: "1 / -1" }}>
              {submitting ? "⏳ Saving Profile..." : "💾 Save Admission Medical Profile"}
            </button>
          </form>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
              <thead>
                <tr>
                  <th style={thStyle}>Person &amp; Role</th>
                  <th style={thStyle}>Admission ID</th>
                  <th style={thStyle}>Class / Dept</th>
                  <th style={thStyle}>Blood / Genotype</th>
                  <th style={thStyle}>Allergies &amp; Conditions</th>
                  <th style={thStyle}>Emergency Contact</th>
                </tr>
              </thead>
              <tbody>
                {filteredDirectory.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: "14px", textAlign: "center", color: "#94a3b8" }}>No medical admission profiles synced yet.</td></tr>
                ) : filteredDirectory.map((p) => (
                  <tr key={p.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                    <td style={tdStyle}><strong>{p.fullName}</strong><br /><span style={{ fontSize: "0.75rem", color: "#f5d061" }}>{p.personRole}</span></td>
                    <td style={tdStyle}>{p.admissionNumber}</td>
                    <td style={tdStyle}>{p.classOrDepartment}</td>
                    <td style={tdStyle}>{p.bloodGroup} / {p.genotype}</td>
                    <td style={tdStyle}>{p.allergies} • {p.chronicConditions}</td>
                    <td style={tdStyle}>{p.emergencyContactPhone || p.phone || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CLINIC VISITS & SICKBAY LOG */}
      {activeSubTab === "VISITS" && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
            <thead>
              <tr>
                <th style={thStyle}>Patient</th>
                <th style={thStyle}>Vitals</th>
                <th style={thStyle}>Complaint &amp; Diagnosis</th>
                <th style={thStyle}>Medication</th>
                <th style={thStyle}>Status / Disposition</th>
                <th style={thStyle}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredVisits.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: "14px", textAlign: "center", color: "#94a3b8" }}>No School Clinic consultations recorded yet.</td></tr>
              ) : filteredVisits.map((v) => (
                <tr key={v.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                  <td style={tdStyle}><strong>{v.patientName}</strong> ({v.patientRole})<br /><span style={{ fontSize: "0.74rem", color: "#94a3b8" }}>{v.classOrDepartment}</span></td>
                  <td style={tdStyle}>{formatVitalsDisplay(v.vitals)}</td>
                  <td style={tdStyle}>{v.chiefComplaint}<br /><strong style={{ color: "#7dd3fc" }}>{v.diagnosis}</strong></td>
                  <td style={tdStyle}>{v.medicationDispensed || "Observation"}</td>
                  <td style={tdStyle}>
                    <span style={{ color: v.disposition === "ADMITTED_TO_SICKBAY" && !v.dischargedAt ? "#fb7185" : "#6ee7b7", fontWeight: 800 }}>
                      {v.dischargedAt ? `DISCHARGED (${v.disposition})` : v.disposition}
                    </span>
                  </td>
                  <td style={tdStyle}>
                    {v.disposition === "ADMITTED_TO_SICKBAY" && !v.dischargedAt ? (
                      <button type="button" disabled={submitting} onClick={() => handleDischargeFromSickbay(v.id)} style={{ background: "#059669", color: "#fff", border: "none", borderRadius: "6px", padding: "5px 9px", fontSize: "0.75rem", fontWeight: 700, cursor: "pointer" }}>
                        ✅ Discharge Sickbay
                      </button>
                    ) : "Cleared"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: CLINIC PHARMACY INVENTORY */}
      {activeSubTab === "INVENTORY" && (
        <div style={{ display: "grid", gap: "16px" }}>
          <form onSubmit={handleAddInventory} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px", padding: "14px", background: "rgba(6, 15, 30, 0.6)", borderRadius: "12px" }}>
            <input required placeholder="Medicine / First-Aid Supply Name" value={medForm.itemName} onChange={(e) => setMedForm({ ...medForm, itemName: e.target.value })} style={inputStyle} />
            <input type="number" min="1" placeholder="Quantity" value={medForm.quantity} onChange={(e) => setMedForm({ ...medForm, quantity: e.target.value })} style={inputStyle} />
            <input placeholder="Unit (tablets / bottles / kits)" value={medForm.unit} onChange={(e) => setMedForm({ ...medForm, unit: e.target.value })} style={inputStyle} />
            <button type="submit" disabled={submitting} style={primaryBtnStyle}>
              {submitting ? "⏳ Saving..." : "💊 Add / Restock Supply"}
            </button>
          </form>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
            {filteredInventoryList.map((m) => (
              <div key={m.id} style={{ padding: "14px", borderRadius: "10px", background: "rgba(6, 15, 30, 0.7)", border: `1px solid ${m.quantity <= m.reorderLevel ? "#f87171" : "rgba(212, 175, 55, 0.4)"}` }}>
                <div style={{ fontSize: "0.72rem", color: "#f5d061", fontWeight: 800 }}>{m.category}</div>
                <strong style={{ color: "#ffffff", display: "block", margin: "4px 0" }}>{m.itemName}</strong>
                <div style={{ fontSize: "0.86rem", color: m.quantity <= m.reorderLevel ? "#fca5a5" : "#6ee7b7", fontWeight: 800 }}>
                  {m.quantity} {m.unit} {m.quantity <= m.reorderLevel ? "⚠️ LOW STOCK" : "✓ In Stock"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: EXTERNAL HOSPITAL TRANSFERS & MEDICAL REFERRALS REGISTRY */}
      {activeSubTab === "HOSPITAL_REFERRALS" && (
        <div style={{ display: "grid", gap: "18px" }}>
          <div
            style={{
              padding: "16px",
              borderRadius: "14px",
              background: "linear-gradient(135deg, rgba(74, 4, 4, 0.82) 0%, rgba(30, 12, 18, 0.92) 100%)",
              border: "1.5px solid #D4AF37"
            }}
          >
            <h3 style={{ margin: "0 0 4px 0", color: "#FEF3C7", fontSize: "1.06rem", fontWeight: 900 }}>
              🚑 Record External Hospital Transfer / Medical Referral (Students, Teachers, Lecturers &amp; Staff)
            </h3>
            <p style={{ margin: "0 0 14px 0", fontSize: "0.82rem", color: "#e2e8f0" }}>
              Log every student, teacher, lecturer, or staff member transferred from the School Clinic to an external hospital for specialist or emergency medical reference.
            </p>

            <form onSubmit={handleCreateReferral} style={{ display: "grid", gap: "12px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "10px" }}>
                <select
                  aria-label="Auto-fill patient from campus directory"
                  onChange={(e) => handleSelectReferralPerson(e.target.value)}
                  defaultValue=""
                  style={inputStyle}
                >
                  <option value="">⚡ Quick Auto-Fill from Campus Directory...</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.personRole} • {p.classOrDepartment})
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Patient Full Name *"
                  value={referralForm.patientName}
                  onChange={(e) => setReferralForm({ ...referralForm, patientName: e.target.value })}
                  style={inputStyle}
                />
                <select
                  aria-label="Patient Campus Role"
                  value={referralForm.patientRole}
                  onChange={(e) => setReferralForm({ ...referralForm, patientRole: e.target.value })}
                  style={inputStyle}
                >
                  {REFERRAL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      Role: {r}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Class / Faculty Department"
                  value={referralForm.classOrDepartment}
                  onChange={(e) => setReferralForm({ ...referralForm, classOrDepartment: e.target.value })}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "10px" }}>
                <input
                  required
                  placeholder="Destination Hospital Name * (e.g. Korle-Bu Teaching Hospital)"
                  value={referralForm.destinationHospital}
                  onChange={(e) => setReferralForm({ ...referralForm, destinationHospital: e.target.value })}
                  style={inputStyle}
                />
                <input
                  placeholder="Hospital Ward / Unit (e.g. Emergency / Pediatric / Surgical)"
                  value={referralForm.hospitalWardUnit}
                  onChange={(e) => setReferralForm({ ...referralForm, hospitalWardUnit: e.target.value })}
                  style={inputStyle}
                />
                <input
                  placeholder="Receiving Hospital Phone Number"
                  value={referralForm.hospitalPhone}
                  onChange={(e) => setReferralForm({ ...referralForm, hospitalPhone: e.target.value })}
                  style={inputStyle}
                />
                <select
                  aria-label="Referral Urgency Level"
                  value={referralForm.urgencyLevel}
                  onChange={(e) => setReferralForm({ ...referralForm, urgencyLevel: e.target.value })}
                  style={inputStyle}
                >
                  {REFERRAL_URGENCIES.map((u) => (
                    <option key={u.value} value={u.value}>{u.label}</option>
                  ))}
                </select>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "10px" }}>
                <select
                  aria-label="Transfer Transport Mode"
                  value={referralForm.transportMode}
                  onChange={(e) => setReferralForm({ ...referralForm, transportMode: e.target.value })}
                  style={inputStyle}
                >
                  {REFERRAL_TRANSPORTS.map((tr) => (
                    <option key={tr.value} value={tr.value}>{tr.label}</option>
                  ))}
                </select>
                <input
                  placeholder="Escort Nurse / Officer Full Name"
                  value={referralForm.escortOfficerName}
                  onChange={(e) => setReferralForm({ ...referralForm, escortOfficerName: e.target.value })}
                  style={inputStyle}
                />
                <input
                  placeholder="Escort Officer Phone"
                  value={referralForm.escortOfficerPhone}
                  onChange={(e) => setReferralForm({ ...referralForm, escortOfficerPhone: e.target.value })}
                  style={inputStyle}
                />
                <input
                  placeholder="Emergency Contact / Parent Phone"
                  value={referralForm.emergencyContactPhone}
                  onChange={(e) => setReferralForm({ ...referralForm, emergencyContactPhone: e.target.value })}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "10px" }}>
                <input
                  required
                  placeholder="Clinical Reason / Preliminary Diagnosis for Hospital Transfer *"
                  value={referralForm.clinicalReason}
                  onChange={(e) => setReferralForm({ ...referralForm, clinicalReason: e.target.value })}
                  style={inputStyle}
                />
                <input
                  placeholder="First Aid / Stabilization Administered Before Transfer"
                  value={referralForm.treatmentGivenBeforeTransfer}
                  onChange={(e) => setReferralForm({ ...referralForm, treatmentGivenBeforeTransfer: e.target.value })}
                  style={inputStyle}
                />
                <input
                  placeholder="Vitals Summary (Temp, BP, Pulse, SpO2)"
                  value={referralForm.vitalsSummary}
                  onChange={(e) => setReferralForm({ ...referralForm, vitalsSummary: e.target.value })}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "0.82rem", color: "#FEF3C7", fontWeight: 700, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={referralForm.guardianNotified}
                    onChange={(e) => setReferralForm({ ...referralForm, guardianNotified: e.target.checked })}
                  />
                  Send Urgent Referral Alert to Emergency Contact / Guardian
                </label>
                <button type="submit" disabled={submitting} style={primaryBtnStyle}>
                  {submitting ? "⏳ Recording Transfer..." : "🚑 Log Hospital Transfer & Generate Referral Slip"}
                </button>
              </div>
            </form>
          </div>

          {/* Filter Strip for Transferred Students, Teachers & Lecturers */}
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            {[
              { key: "ALL", label: `All Transfers (${referrals.length})` },
              { key: "STUDENT", label: `Students (${referrals.filter((r) => r.patientRole === "STUDENT").length})` },
              { key: "TEACHER_LECTURER", label: `Teachers & Lecturers (${referrals.filter((r) => ["TEACHER", "LECTURER"].includes(r.patientRole)).length})` },
              { key: "ACTIVE", label: `Active External Care (${referrals.filter((r) => r.status !== "DISCHARGED_RETURNED_TO_CAMPUS").length})` },
              { key: "RETURNED", label: `Discharged & Returned (${referrals.filter((r) => r.status === "DISCHARGED_RETURNED_TO_CAMPUS").length})` }
            ].map((flt) => (
              <button
                key={flt.key}
                type="button"
                onClick={() => setReferralFilter(flt.key)}
                style={{
                  background: referralFilter === flt.key ? "#D4AF37" : "rgba(74, 4, 4, 0.72)",
                  color: referralFilter === flt.key ? "#2D0303" : "#FFFFFF",
                  border: "1px solid #D4AF37",
                  borderRadius: "8px",
                  padding: "6px 12px",
                  fontWeight: 800,
                  fontSize: "0.78rem",
                  cursor: "pointer"
                }}
              >
                {flt.label}
              </button>
            ))}
          </div>

          {/* Hospital Transfers Registry Table */}
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.83rem" }}>
              <thead>
                <tr>
                  <th style={thStyle}>Ref Code &amp; Date</th>
                  <th style={thStyle}>Patient &amp; Role</th>
                  <th style={thStyle}>Destination Hospital &amp; Ward</th>
                  <th style={thStyle}>Clinical Reason &amp; Escort</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle}>Update &amp; Referral Slip</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const filteredRefs = referrals.filter((r) => {
                    if (referralFilter === "STUDENT" && r.patientRole !== "STUDENT") return false;
                    if (referralFilter === "TEACHER_LECTURER" && !["TEACHER", "LECTURER"].includes(r.patientRole)) return false;
                    if (referralFilter === "ACTIVE" && r.status === "DISCHARGED_RETURNED_TO_CAMPUS") return false;
                    if (referralFilter === "RETURNED" && r.status !== "DISCHARGED_RETURNED_TO_CAMPUS") return false;
                    if (normSearch) {
                      const hay = `${r.referralCode || ""} ${r.patientName || ""} ${r.destinationHospital || ""} ${r.clinicalReason || ""} ${r.hospitalWardUnit || ""}`.toLowerCase();
                      if (!hay.includes(normSearch)) return false;
                    }
                    return true;
                  });
                  if (filteredRefs.length === 0) {
                    return (
                      <tr>
                        <td colSpan={6} style={{ padding: "16px", textAlign: "center", color: "#94a3b8" }}>
                          No external hospital transfers recorded under this filter yet.
                        </td>
                      </tr>
                    );
                  }
                  return filteredRefs.map((r) => (
                    <tr key={r.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                      <td style={tdStyle}>
                        <strong style={{ color: "#FEF3C7" }}>{r.referralCode}</strong>
                        <br />
                        <span style={{ fontSize: "0.74rem", color: "#cbd5e1" }}>
                          {String(r.transferredAt || r.createdAt || "").slice(0, 16).replace("T", " ")}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        <strong>{r.patientName}</strong>
                        <br />
                        <span style={{ fontSize: "0.74rem", color: "#D4AF37", fontWeight: 800 }}>
                          {r.patientRole} • {r.classOrDepartment}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        <strong>{r.destinationHospital}</strong>
                        <br />
                        <span style={{ fontSize: "0.75rem", color: "#cbd5e1" }}>
                          {r.hospitalWardUnit} {r.hospitalPhone ? `• ${r.hospitalPhone}` : ""}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        <div>{r.clinicalReason}</div>
                        <span style={{ fontSize: "0.74rem", color: "#94a3b8" }}>
                          Escort: {r.escortOfficerName} ({r.transportMode})
                        </span>
                      </td>
                      <td style={tdStyle}>
                        <span
                          style={{
                            fontWeight: 800,
                            color: r.status === "DISCHARGED_RETURNED_TO_CAMPUS" ? "#6ee7b7" : "#fbbf24"
                          }}
                        >
                          {REFERRAL_STATUS_LABELS[r.status] || r.status}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          {r.status !== "ADMITTED_AT_HOSPITAL" && r.status !== "DISCHARGED_RETURNED_TO_CAMPUS" && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleUpdateReferralStatus(r.id, "ADMITTED_AT_HOSPITAL")}
                              style={{ background: "#4A0404", color: "#FEF3C7", border: "1px solid #D4AF37", borderRadius: "6px", padding: "4px 8px", fontSize: "0.72rem", fontWeight: 800, cursor: "pointer" }}
                            >
                              🏥 Admitted
                            </button>
                          )}
                          {r.status !== "DISCHARGED_RETURNED_TO_CAMPUS" && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleUpdateReferralStatus(r.id, "DISCHARGED_RETURNED_TO_CAMPUS")}
                              style={{ background: "#059669", color: "#fff", border: "none", borderRadius: "6px", padding: "4px 8px", fontSize: "0.72rem", fontWeight: 800, cursor: "pointer" }}
                            >
                              ✅ Returned
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handlePrintReferralSlip(r)}
                            style={{ background: "#D4AF37", color: "#2D0303", border: "none", borderRadius: "6px", padding: "4px 8px", fontSize: "0.72rem", fontWeight: 900, cursor: "pointer" }}
                          >
                            🖨️ Print Slip
                          </button>
                        </div>
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

const kpiCardStyle = {
  background: "rgba(6, 15, 30, 0.72)",
  border: "1px solid rgba(212, 175, 55, 0.4)",
  borderRadius: "12px",
  padding: "12px 14px",
  display: "flex",
  flexDirection: "column",
  gap: "3px"
};

const inputStyle = {
  background: "rgba(8, 20, 40, 0.92)",
  color: "#f8fafc",
  border: "1px solid rgba(212, 175, 55, 0.45)",
  borderRadius: "8px",
  padding: "9px 12px",
  fontSize: "0.86rem",
  width: "100%",
  boxSizing: "border-box"
};

const primaryBtnStyle = {
  background: "linear-gradient(135deg, #0f2347 0%, #6b1d2f 45%, #d4af37 100%)",
  color: "#ffffff",
  border: "1px solid #f5d061",
  borderRadius: "10px",
  padding: "10px 16px",
  fontWeight: 800,
  cursor: "pointer"
};

const thStyle = { padding: "10px 12px", textAlign: "left", fontSize: "0.78rem" };
const tdStyle = { padding: "10px 12px", color: "#e2e8f0" };
