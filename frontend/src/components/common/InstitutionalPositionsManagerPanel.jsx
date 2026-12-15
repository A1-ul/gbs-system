import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../api/client/apiClient";
import { getActiveInstitutionType } from "../../utils/institutionScope";

const CATEGORY_LABELS = {
  EXECUTIVE_LEADERSHIP: "Executive Leadership",
  ACADEMIC_GOVERNANCE: "Academic Governance",
  DEPARTMENT_HEAD: "Department Head (HOD)",
  STUDENT_WELFARE: "Student Welfare & Discipline",
  OPERATIONS_ADMIN: "Administration & Operations"
};

/**
 * InstitutionalPositionsManagerPanel
 * Exclusive Headmaster / Principal / Rector / Chancellor control desk to:
 * 1. Create any institutional position (Assistant Headmaster, Vice Chancellor, Head of Department,
 *    Head of Academics, Examinations Officer, Dean, Senior Housemaster, or Custom Title).
 * 2. Configure real delegated operational capabilities for each position.
 * 3. Appoint existing institutional staff OR directly create & appoint a new officeholder account.
 * 4. Review, endorse, and manage official reports & directives submitted by position holders.
 * Strictly zero HTML title tooltips and uniform Royal Maroon/Gold/White high contrast.
 */
export default function InstitutionalPositionsManagerPanel({
  currentUser = null,
  onFeedback = null,
  onPositionsCountChange = null
}) {
  const navigate = useNavigate();
  const institutionType = getActiveInstitutionType();
  const isUniversity = institutionType === "UNIVERSITY";
  const leaderLabel = isUniversity ? "Chancellor / Rector" : "Headmaster / Principal";

  const [subTab, setSubTab] = useState("directory"); // directory | create | appoint | reports
  const [positions, setPositions] = useState([]);
  const [capabilitiesCatalog, setCapabilitiesCatalog] = useState([]);
  const [presets, setPresets] = useState([]);
  const [assignableStaff, setAssignableStaff] = useState([]);
  const [workLogs, setWorkLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState(null);

  // Stable refs prevent parent re-renders / polling timers from re-triggering fetchAll()
  // and causing shaking/blinking layout collapses on the Headmaster Dashboard.
  const onFeedbackRef = useRef(onFeedback);
  onFeedbackRef.current = onFeedback;
  const onPositionsCountChangeRef = useRef(onPositionsCountChange);
  onPositionsCountChangeRef.current = onPositionsCountChange;
  const hasLoadedOnceRef = useRef(false);
  const inFlightRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastReportedCountRef = useRef(null);

  // Create / Edit Position form state
  const [editingPositionId, setEditingPositionId] = useState(null);
  const [posForm, setPosForm] = useState({
    title: "",
    code: "",
    category: "EXECUTIVE_LEADERSHIP",
    department: "",
    reportsTo: isUniversity ? "Chancellor / Vice Chancellor" : "Headmaster / Principal",
    maxHolders: 3,
    mandate: "",
    capabilities: ["DEPARTMENT_WORKFLOW"]
  });

  // Appoint Officeholder form state
  const [appointPositionId, setAppointPositionId] = useState("");
  const [appointMode, setAppointMode] = useState("EXISTING"); // EXISTING | NEW_ACCOUNT
  const [selectedStaffEmail, setSelectedStaffEmail] = useState("");
  const [newOfficerForm, setNewOfficerForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    password: "",
    baseRole: "STAFF",
    appointmentNotes: ""
  });
  const [lastProvisionedInfo, setLastProvisionedInfo] = useState(null);

  // Work log review remarks & inline confirm states
  const [reviewRemarks, setReviewRemarks] = useState({});
  const [confirmDeletePosId, setConfirmDeletePosId] = useState(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState(null);

  const notify = useCallback((message, type = "success") => {
    setBanner({ type, message });
    if (typeof onFeedbackRef.current === "function") {
      onFeedbackRef.current(message, type === "error");
    }
  }, []);

  const fetchAll = useCallback(async ({ silent = false } = {}) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const isInitialLoad = !hasLoadedOnceRef.current;
    if (isInitialLoad && !silent) {
      setLoading(true);
    }
    try {
      const [posSettled, staffSettled, logsSettled] = await Promise.allSettled([
        apiClient.get("/positions"),
        apiClient.get("/positions/assignable-staff"),
        apiClient.get("/positions/work-logs")
      ]);

      if (!isMountedRef.current) return;

      if (posSettled.status === "rejected") {
        throw posSettled.reason;
      }

      const posRes = posSettled.value;
      const posList = Array.isArray(posRes?.data?.data?.positions) ? posRes.data.data.positions : [];
      setPositions(posList);
      setCapabilitiesCatalog(Array.isArray(posRes?.data?.data?.capabilitiesCatalog) ? posRes.data.data.capabilitiesCatalog : []);
      setPresets(Array.isArray(posRes?.data?.data?.presets) ? posRes.data.data.presets : []);

      if (staffSettled.status === "fulfilled") {
        setAssignableStaff(Array.isArray(staffSettled.value?.data?.data?.staff) ? staffSettled.value.data.data.staff : []);
      } else {
        notify(staffSettled.reason?.response?.data?.message || "Unable to load assignable staff directory.", "error");
      }

      if (logsSettled.status === "fulfilled") {
        setWorkLogs(Array.isArray(logsSettled.value?.data?.data?.workLogs) ? logsSettled.value.data.data.workLogs : []);
      } else {
        notify(logsSettled.reason?.response?.data?.message || "Unable to load position reports & directives.", "error");
      }

      if (typeof onPositionsCountChangeRef.current === "function" && lastReportedCountRef.current !== posList.length) {
        lastReportedCountRef.current = posList.length;
        onPositionsCountChangeRef.current(posList.length);
      }
      if (posList.length > 0) {
        setAppointPositionId((prev) => prev || posList[0].id);
      }
      hasLoadedOnceRef.current = true;
    } catch (err) {
      if (isMountedRef.current) {
        notify(err?.response?.data?.message || "Failed to load institutional positions.", "error");
      }
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [notify]);

  useEffect(() => {
    isMountedRef.current = true;
    fetchAll();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchAll]);

  const resetPositionForm = () => {
    setEditingPositionId(null);
    setPosForm({
      title: "",
      code: "",
      category: "EXECUTIVE_LEADERSHIP",
      department: "",
      reportsTo: isUniversity ? "Chancellor / Vice Chancellor" : "Headmaster / Principal",
      maxHolders: 3,
      mandate: "",
      capabilities: ["DEPARTMENT_WORKFLOW"]
    });
  };

  const applyPreset = (preset) => {
    setEditingPositionId(null);
    setPosForm({
      title: isUniversity && preset.universityTitle ? preset.universityTitle : preset.title,
      code: `${preset.codePrefix}-${String(Date.now()).slice(-3)}`,
      category: preset.category || "EXECUTIVE_LEADERSHIP",
      department: preset.department || "",
      reportsTo: preset.reportsTo || leaderLabel,
      maxHolders: 3,
      mandate: preset.mandate || "",
      capabilities: Array.isArray(preset.capabilities) ? [...preset.capabilities] : ["DEPARTMENT_WORKFLOW"]
    });
    setSubTab("create");
  };

  const toggleCapability = (capId) => {
    setPosForm((prev) => {
      if (capId === "DEPARTMENT_WORKFLOW") return prev; // core capability always enabled
      const exists = prev.capabilities.includes(capId);
      return {
        ...prev,
        capabilities: exists
          ? prev.capabilities.filter((c) => c !== capId)
          : [...prev.capabilities, capId]
      };
    });
  };

  const handleSavePosition = async (e) => {
    e.preventDefault();
    if (!posForm.title.trim()) {
      notify("Please enter a Position Title (e.g., Assistant Headmaster, Vice Chancellor, Head of Department, Head of Academics).", "error");
      return;
    }
    setSubmitting(true);
    try {
      if (editingPositionId) {
        const res = await apiClient.put(`/positions/${editingPositionId}`, posForm);
        notify(res?.data?.message || `Position "${posForm.title}" updated successfully.`, "success");
      } else {
        const res = await apiClient.post("/positions", posForm);
        const created = res?.data?.data?.position;
        if (created?.id) setAppointPositionId(created.id);
        notify(res?.data?.message || `Position "${posForm.title}" created successfully!`, "success");
      }
      resetPositionForm();
      await fetchAll({ silent: true });
      setSubTab("directory");
    } catch (err) {
      notify(err?.response?.data?.message || "Unable to save institutional position.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditPosition = (pos) => {
    setEditingPositionId(pos.id);
    setPosForm({
      title: pos.title || "",
      code: pos.code || "",
      category: pos.category || "EXECUTIVE_LEADERSHIP",
      department: pos.department || "",
      reportsTo: pos.reportsTo || leaderLabel,
      maxHolders: pos.maxHolders || 3,
      mandate: pos.mandate || "",
      capabilities: Array.isArray(pos.capabilities) && pos.capabilities.length > 0
        ? [...pos.capabilities]
        : ["DEPARTMENT_WORKFLOW"]
    });
    setSubTab("create");
  };

  const handleTogglePositionStatus = async (pos) => {
    const nextStatus = pos.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    try {
      await apiClient.patch(`/positions/${pos.id}`, { status: nextStatus });
      notify(`Position "${pos.title}" is now ${nextStatus}.`, "success");
      await fetchAll({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to update position status.", "error");
    }
  };

  const handleDeletePosition = async (pos) => {
    if (confirmDeletePosId !== pos.id) {
      setConfirmDeletePosId(pos.id);
      return;
    }
    try {
      await apiClient.delete(`/positions/${pos.id}`);
      setConfirmDeletePosId(null);
      notify(`Position "${pos.title}" deleted.`, "success");
      await fetchAll({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to delete position.", "error");
    }
  };

  const handleAppointSubmit = async (e) => {
    e.preventDefault();
    if (!appointPositionId) {
      notify("Please create and select a position first.", "error");
      return;
    }

    setSubmitting(true);
    setLastProvisionedInfo(null);
    try {
      const payload = appointMode === "NEW_ACCOUNT"
        ? {
          createNewAccount: true,
          firstName: newOfficerForm.firstName.trim(),
          lastName: newOfficerForm.lastName.trim(),
          email: newOfficerForm.email.trim(),
          phone: newOfficerForm.phone.trim(),
          password: newOfficerForm.password.trim(),
          baseRole: newOfficerForm.baseRole,
          appointmentNotes: newOfficerForm.appointmentNotes.trim()
        }
        : {
          createNewAccount: false,
          email: selectedStaffEmail,
          appointmentNotes: newOfficerForm.appointmentNotes.trim()
        };

      const res = await apiClient.post(`/positions/${appointPositionId}/appoint`, payload);
      const resultData = res?.data?.data;
      notify(res?.data?.message || "Officeholder appointed successfully!", "success");

      if (resultData?.assignment) {
        setLastProvisionedInfo({
          name: resultData.assignment.userName,
          email: resultData.assignment.userEmail,
          positionTitle: resultData.position?.title || resultData.assignment.positionTitle,
          baseRole: resultData.assignment.userBaseRole,
          provisionedAccount: Boolean(resultData.provisionedAccount)
        });
      }

      setSelectedStaffEmail("");
      setNewOfficerForm({
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        password: "",
        baseRole: "STAFF",
        appointmentNotes: ""
      });
      await fetchAll({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to appoint officeholder.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeAssignment = async (assignmentId, holderName) => {
    if (confirmRevokeId !== assignmentId) {
      setConfirmRevokeId(assignmentId);
      return;
    }
    try {
      await apiClient.delete(`/positions/assignments/${assignmentId}`);
      setConfirmRevokeId(null);
      notify(`Revoked office appointment for ${holderName}.`, "success");
      await fetchAll({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to revoke appointment.", "error");
    }
  };

  const handleReviewLog = async (logId, status) => {
    try {
      await apiClient.patch(`/positions/work-logs/${logId}/review`, {
        status,
        headmasterRemark: reviewRemarks[logId] || `Reviewed and marked ${status} by ${leaderLabel}.`
      });
      notify(`Position submission marked ${status}.`, "success");
      await fetchAll({ silent: true });
    } catch (err) {
      notify(err?.response?.data?.message || "Failed to review position report.", "error");
    }
  };

  const totalHolders = positions.reduce((acc, p) => acc + Number(p.holderCount || 0), 0);
  const activePositionsCount = positions.filter((p) => p.status === "ACTIVE").length;
  const pendingLogsCount = workLogs.filter((l) => l.status === "SUBMITTED").length;

  return (
    <div
      data-testid="institutional-positions-manager"
      style={{
        background: "#FFFFFF",
        border: "2px solid #4A0404",
        borderRadius: "16px",
        padding: "1.5rem",
        color: "#111827",
        fontFamily: "'Times New Roman', Times, Georgia, serif"
      }}
    >
      {/* Header */}
      <div
        style={{
          background: "linear-gradient(135deg, #4A0404 0%, #2D0303 100%)",
          borderBottom: "3px solid #D4AF37",
          borderRadius: "12px",
          padding: "18px 20px",
          color: "#FFFFFF",
          marginBottom: "18px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px"
        }}
      >
        <div>
          <div style={{ fontSize: "0.74rem", fontWeight: 800, color: "#FEF3C7", letterSpacing: "0.08em", textTransform: "uppercase" }}>
            {leaderLabel.toUpperCase()} EXECUTIVE GOVERNANCE ENGINE
          </div>
          <h2 style={{ margin: "4px 0 4px", fontSize: "1.3rem", fontWeight: 900, color: "#FFFFFF" }}>
            🏛️ Institutional Positions &amp; Delegated Offices Manager
          </h2>
          <p style={{ margin: 0, fontSize: "0.86rem", color: "#F8FAFC" }}>
            Create institutional leadership positions (Assistant Headmaster, Vice Chancellor, Head of Department, Head of Academics &amp; more), grant real operational powers, appoint staff, and supervise their live work.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            data-testid="btn-open-create-position"
            onClick={() => { resetPositionForm(); setSubTab("create"); }}
            style={{
              background: "linear-gradient(135deg, #D4AF37, #B8860B)",
              color: "#2D0303",
              border: "none",
              padding: "10px 16px",
              borderRadius: "10px",
              fontWeight: 900,
              fontSize: "0.86rem",
              cursor: "pointer"
            }}
          >
            ➕ Create New Position
          </button>
          <button
            type="button"
            onClick={() => setSubTab("appoint")}
            style={{
              background: "rgba(255,255,255,0.14)",
              color: "#FFFFFF",
              border: "1.5px solid #D4AF37",
              padding: "10px 14px",
              borderRadius: "10px",
              fontWeight: 800,
              fontSize: "0.84rem",
              cursor: "pointer"
            }}
          >
            👤 Appoint Staff to Position
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px", marginBottom: "16px" }}>
        {[
          { label: "Created Positions", value: positions.length, sub: `${activePositionsCount} Active Offices`, icon: "🏛️" },
          { label: "Appointed Officeholders", value: totalHolders, sub: "Serving with live authority", icon: "👤" },
          { label: "Position Reports & Logs", value: workLogs.length, sub: `${pendingLogsCount} Awaiting Endorsement`, icon: "📋" },
          { label: "Assignable Staff Pool", value: assignableStaff.length, sub: "Verified institutional staff", icon: "👥" }
        ].map((kpi) => (
          <div
            key={kpi.label}
            style={{
              background: "#F8FAFC",
              border: "1.5px solid #E2E8F0",
              borderTop: "3px solid #4A0404",
              borderRadius: "10px",
              padding: "12px 14px"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.76rem", fontWeight: 800, color: "#475569", textTransform: "uppercase" }}>{kpi.label}</span>
              <span aria-hidden="true">{kpi.icon}</span>
            </div>
            <div style={{ fontSize: "1.45rem", fontWeight: 900, color: "#4A0404", marginTop: "4px" }}>{kpi.value}</div>
            <div style={{ fontSize: "0.76rem", color: "#64748B", marginTop: "2px" }}>{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Inline Feedback */}
      {banner && (
        <div
          style={{
            padding: "11px 14px",
            borderRadius: "10px",
            marginBottom: "14px",
            background: banner.type === "error" ? "#FEF2F2" : "#ECFDF5",
            border: `1.5px solid ${banner.type === "error" ? "#DC2626" : "#059669"}`,
            color: banner.type === "error" ? "#991B1B" : "#065F46",
            fontWeight: 800,
            fontSize: "0.86rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px"
          }}
        >
          <span>{banner.type === "error" ? "⚠️" : "✅"} {banner.message}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ background: "none", border: "none", color: "inherit", fontWeight: 900, cursor: "pointer" }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Sub-Tabs Navigation */}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "18px", borderBottom: "2px solid #E2E8F0", paddingBottom: "10px" }}>
        {[
          { id: "directory", label: `🏛️ Positions Directory (${positions.length})` },
          { id: "create", label: editingPositionId ? "✏️ Edit Position" : "➕ Create Position" },
          { id: "appoint", label: `👤 Appoint Officeholder (${totalHolders})` },
          { id: "reports", label: `📋 Reports & Directives (${workLogs.length})` }
        ].map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              style={{
                padding: "9px 15px",
                borderRadius: "9px",
                border: active ? "2px solid #D4AF37" : "1.5px solid #CBD5E1",
                background: active ? "#4A0404" : "#F8FAFC",
                color: active ? "#FFFFFF" : "#1E293B",
                fontWeight: 800,
                fontSize: "0.84rem",
                cursor: "pointer"
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: POSITIONS DIRECTORY & ORGANOGRAM */}
      {subTab === "directory" && (
        <div>
          {loading && positions.length === 0 ? (
            <div style={{ padding: "2rem", minHeight: "200px", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", color: "#475569", fontWeight: 700 }}>
              Loading institutional positions...
            </div>
          ) : positions.length === 0 ? (
            <div style={{ padding: "2rem", textAlign: "center", background: "#FEF9E7", border: "1.5px dashed #D4AF37", borderRadius: "12px" }}>
              <h3 style={{ margin: "0 0 8px", color: "#4A0404" }}>No Institutional Positions Created Yet</h3>
              <p style={{ margin: "0 0 14px", color: "#334155", fontSize: "0.9rem" }}>
                Create positions such as <strong>Assistant Headmaster</strong>, <strong>Vice Chancellor</strong>, <strong>Head of Department</strong>, or <strong>Head of Academics</strong> using a one-click preset or custom title below.
              </p>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "center" }}>
                {presets.slice(0, 5).map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      border: "1.5px solid #4A0404",
                      background: "#FFFFFF",
                      color: "#4A0404",
                      fontWeight: 800,
                      fontSize: "0.82rem",
                      cursor: "pointer"
                    }}
                  >
                    ➕ {isUniversity && preset.universityTitle ? preset.universityTitle : preset.title}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: "14px" }}>
              {positions.map((pos) => (
                <div
                  key={pos.id}
                  data-testid={`position-card-${pos.code}`}
                  style={{
                    background: "#FFFFFF",
                    border: `2px solid ${pos.status === "ACTIVE" ? "#4A0404" : "#94A3B8"}`,
                    borderRadius: "12px",
                    padding: "16px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.06)"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginBottom: "4px" }}>
                        <span style={{ background: "#4A0404", color: "#FEF3C7", padding: "2px 8px", borderRadius: "5px", fontSize: "0.72rem", fontWeight: 800 }}>
                          {pos.code}
                        </span>
                        <span style={{ background: "#F1F5F9", color: "#334155", padding: "2px 8px", borderRadius: "5px", fontSize: "0.72rem", fontWeight: 700 }}>
                          {CATEGORY_LABELS[pos.category] || pos.category}
                        </span>
                      </div>
                      <h3 style={{ margin: 0, fontSize: "1.06rem", fontWeight: 900, color: "#111827" }}>{pos.title}</h3>
                      <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "2px" }}>
                        Dept: <strong>{pos.department}</strong> • Reports to: <strong>{pos.reportsTo}</strong>
                      </div>
                    </div>
                    <span
                      style={{
                        padding: "3px 9px",
                        borderRadius: "999px",
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        background: pos.status === "ACTIVE" ? "#DCFCE7" : "#F1F5F9",
                        color: pos.status === "ACTIVE" ? "#166534" : "#475569",
                        border: `1px solid ${pos.status === "ACTIVE" ? "#16A34A" : "#94A3B8"}`
                      }}
                    >
                      {pos.status}
                    </span>
                  </div>

                  <p style={{ margin: 0, fontSize: "0.84rem", color: "#334155", lineHeight: 1.45 }}>
                    {pos.mandate}
                  </p>

                  {/* Delegated Operational Capabilities */}
                  <div>
                    <div style={{ fontSize: "0.74rem", fontWeight: 800, color: "#4A0404", marginBottom: "5px", textTransform: "uppercase" }}>
                      Authorized Operational Powers ({(pos.capabilities || []).length}):
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                      {(pos.capabilities || []).map((capId) => {
                        const capObj = capabilitiesCatalog.find((c) => c.id === capId);
                        return (
                          <span
                            key={capId}
                            style={{
                              background: "#FEF9E7",
                              border: "1px solid #D4AF37",
                              color: "#4A0404",
                              padding: "2px 7px",
                              borderRadius: "6px",
                              fontSize: "0.72rem",
                              fontWeight: 700
                            }}
                          >
                            ✓ {capObj ? capObj.label : capId}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Appointed Officeholders */}
                  <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: "8px", padding: "10px" }}>
                    <div style={{ fontSize: "0.75rem", fontWeight: 800, color: "#1E293B", marginBottom: "6px" }}>
                      Appointed Officeholders ({(pos.holders || []).length} / {pos.maxHolders || 5}):
                    </div>
                    {(!pos.holders || pos.holders.length === 0) ? (
                      <div style={{ fontSize: "0.78rem", color: "#64748B" }}>
                        Vacant — click <strong>Appoint Officer</strong> below to assign a staff member.
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        {pos.holders.map((h) => (
                          <div
                            key={h.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: "8px",
                              background: "#FFFFFF",
                              padding: "6px 8px",
                              borderRadius: "6px",
                              border: "1px solid #E2E8F0"
                            }}
                          >
                            <div style={{ fontSize: "0.8rem" }}>
                              <strong style={{ color: "#111827" }}>{h.userName}</strong>
                              <div style={{ fontSize: "0.73rem", color: "#475569" }}>
                                {h.userEmail} ({h.userBaseRole})
                              </div>
                            </div>
                            {confirmRevokeId === h.id ? (
                              <div style={{ display: "flex", gap: "4px" }}>
                                <button
                                  type="button"
                                  onClick={() => handleRevokeAssignment(h.id, h.userName)}
                                  style={{ background: "#DC2626", border: "1px solid #DC2626", color: "#FFFFFF", padding: "3px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: 800, cursor: "pointer" }}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevokeId(null)}
                                  style={{ background: "#FFFFFF", border: "1px solid #CBD5E1", color: "#334155", padding: "3px 7px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: 700, cursor: "pointer" }}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleRevokeAssignment(h.id, h.userName)}
                                style={{
                                  background: "#FEF2F2",
                                  border: "1px solid #DC2626",
                                  color: "#991B1B",
                                  padding: "3px 8px",
                                  borderRadius: "6px",
                                  fontSize: "0.72rem",
                                  fontWeight: 800,
                                  cursor: "pointer"
                                }}
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Position Card Actions */}
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "auto", paddingTop: "6px" }}>
                    <button
                      type="button"
                      onClick={() => { setAppointPositionId(pos.id); setSubTab("appoint"); }}
                      style={{
                        flex: 1,
                        padding: "7px 10px",
                        borderRadius: "8px",
                        border: "none",
                        background: "#4A0404",
                        color: "#FFFFFF",
                        fontWeight: 800,
                        fontSize: "0.78rem",
                        cursor: "pointer"
                      }}
                    >
                      👤 Appoint Officer
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/portal/position/dashboard?positionId=${encodeURIComponent(pos.id)}`)}
                      style={{
                        padding: "7px 10px",
                        borderRadius: "8px",
                        border: "1.5px solid #D4AF37",
                        background: "#FEF9E7",
                        color: "#4A0404",
                        fontWeight: 800,
                        fontSize: "0.78rem",
                        cursor: "pointer"
                      }}
                    >
                      🖥️ Open Office
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditPosition(pos)}
                      style={{
                        padding: "7px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                        background: "#FFFFFF",
                        color: "#1E293B",
                        fontWeight: 700,
                        fontSize: "0.78rem",
                        cursor: "pointer"
                      }}
                    >
                      ✏️ Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePositionStatus(pos)}
                      style={{
                        padding: "7px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                        background: "#FFFFFF",
                        color: "#1E293B",
                        fontWeight: 700,
                        fontSize: "0.78rem",
                        cursor: "pointer"
                      }}
                    >
                      {pos.status === "ACTIVE" ? "⏸️ Suspend" : "▶️ Activate"}
                    </button>
                    {confirmDeletePosId === pos.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDeletePosition(pos)}
                          style={{ padding: "7px 10px", borderRadius: "8px", border: "1px solid #DC2626", background: "#DC2626", color: "#FFFFFF", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePosId(null)}
                          style={{ padding: "7px 10px", borderRadius: "8px", border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#1E293B", fontWeight: 700, fontSize: "0.78rem", cursor: "pointer" }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete position ${pos.title}`}
                        onClick={() => handleDeletePosition(pos)}
                        style={{
                          padding: "7px 10px",
                          borderRadius: "8px",
                          border: "1px solid #DC2626",
                          background: "#FEF2F2",
                          color: "#991B1B",
                          fontWeight: 700,
                          fontSize: "0.78rem",
                          cursor: "pointer"
                        }}
                      >
                        🗑️
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: CREATE / EDIT INSTITUTIONAL POSITION */}
      {subTab === "create" && (
        <div>
          {!editingPositionId && presets.length > 0 && (
            <div style={{ marginBottom: "16px", background: "#FEF9E7", border: "1.5px solid #D4AF37", borderRadius: "12px", padding: "14px" }}>
              <div style={{ fontSize: "0.82rem", fontWeight: 900, color: "#4A0404", marginBottom: "8px" }}>
                ⚡ ONE-CLICK INSTITUTIONAL POSITION TEMPLATES (OR TYPE ANY CUSTOM POSITION BELOW):
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {presets.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    style={{
                      padding: "7px 12px",
                      borderRadius: "8px",
                      border: "1.5px solid #4A0404",
                      background: "#FFFFFF",
                      color: "#4A0404",
                      fontWeight: 800,
                      fontSize: "0.8rem",
                      cursor: "pointer"
                    }}
                  >
                    + {isUniversity && preset.universityTitle ? preset.universityTitle : preset.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSavePosition} style={{ background: "#F8FAFC", border: "1.5px solid #CBD5E1", borderRadius: "12px", padding: "18px" }}>
            <h3 style={{ margin: "0 0 14px", color: "#4A0404", fontSize: "1.08rem", fontWeight: 900 }}>
              {editingPositionId ? "✏️ Update Institutional Position" : "➕ Create New Institutional Position"}
            </h3>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "12px", marginBottom: "14px" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                  Position Title *
                </label>
                <input
                  type="text"
                  required
                  data-testid="position-title-input"
                  value={posForm.title}
                  onChange={(e) => setPosForm({ ...posForm, title: e.target.value })}
                  placeholder="e.g. Assistant Headmaster, Vice Chancellor, Head of Department, Head of Academics"
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                  Position Code (auto if blank)
                </label>
                <input
                  type="text"
                  value={posForm.code}
                  onChange={(e) => setPosForm({ ...posForm, code: e.target.value })}
                  placeholder="e.g. POS-AHM, POS-VC, HOD-SCI"
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                  Department / Faculty / Unit *
                </label>
                <input
                  type="text"
                  required
                  data-testid="position-department-input"
                  value={posForm.department}
                  onChange={(e) => setPosForm({ ...posForm, department: e.target.value })}
                  placeholder="e.g. Academic Affairs, Science Department, Administration"
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                  Position Category
                </label>
                <select
                  value={posForm.category}
                  onChange={(e) => setPosForm({ ...posForm, category: e.target.value })}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                  Reports To
                </label>
                <input
                  type="text"
                  value={posForm.reportsTo}
                  onChange={(e) => setPosForm({ ...posForm, reportsTo: e.target.value })}
                  placeholder="e.g. Headmaster / Chancellor"
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                  Max Officeholders
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={posForm.maxHolders}
                  onChange={(e) => setPosForm({ ...posForm, maxHolders: Number(e.target.value) || 1 })}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                />
              </div>
            </div>

            <div style={{ marginBottom: "14px" }}>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                Official Mandate &amp; Terms of Reference
              </label>
              <textarea
                rows={3}
                value={posForm.mandate}
                onChange={(e) => setPosForm({ ...posForm, mandate: e.target.value })}
                placeholder="Describe this position's institutional duties, leadership scope, and expectations..."
                style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box", fontFamily: "inherit" }}
              />
            </div>

            {/* Delegated Capabilities Checklist */}
            <div style={{ marginBottom: "16px" }}>
              <div style={{ fontSize: "0.84rem", fontWeight: 900, color: "#4A0404", marginBottom: "8px" }}>
                🔐 Select Working System Modules &amp; Delegated Powers for This Position:
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "8px" }}>
                {capabilitiesCatalog.map((cap) => {
                  const checked = posForm.capabilities.includes(cap.id);
                  const isCore = cap.id === "DEPARTMENT_WORKFLOW";
                  return (
                    <label
                      key={cap.id}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "8px",
                        padding: "10px",
                        borderRadius: "8px",
                        border: `1.5px solid ${checked ? "#4A0404" : "#CBD5E1"}`,
                        background: checked ? "#FEF9E7" : "#FFFFFF",
                        cursor: isCore ? "default" : "pointer"
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isCore}
                        onChange={() => toggleCapability(cap.id)}
                        style={{ marginTop: "3px" }}
                      />
                      <div>
                        <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "#111827" }}>
                          {cap.label} {isCore && <span style={{ color: "#4A0404", fontSize: "0.72rem" }}>(Included)</span>}
                        </div>
                        <div style={{ fontSize: "0.74rem", color: "#475569", lineHeight: 1.35 }}>
                          {cap.description}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                type="submit"
                data-testid="submit-create-position-btn"
                disabled={submitting}
                style={{
                  padding: "11px 22px",
                  borderRadius: "10px",
                  border: "2px solid #D4AF37",
                  background: "linear-gradient(135deg, #4A0404, #7F1D1D)",
                  color: "#FFFFFF",
                  fontWeight: 900,
                  fontSize: "0.9rem",
                  cursor: submitting ? "wait" : "pointer"
                }}
              >
                {submitting ? "⏳ Saving..." : editingPositionId ? "💾 Save Position Changes" : "✅ Create Institutional Position"}
              </button>
              <button
                type="button"
                onClick={() => { resetPositionForm(); setSubTab("directory"); }}
                style={{
                  padding: "11px 18px",
                  borderRadius: "10px",
                  border: "1.5px solid #CBD5E1",
                  background: "#FFFFFF",
                  color: "#334155",
                  fontWeight: 800,
                  fontSize: "0.86rem",
                  cursor: "pointer"
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SUB-TAB 3: APPOINT OFFICEHOLDER */}
      {subTab === "appoint" && (
        <div style={{ background: "#F8FAFC", border: "1.5px solid #CBD5E1", borderRadius: "12px", padding: "18px" }}>
          <h3 style={{ margin: "0 0 12px", color: "#4A0404", fontSize: "1.08rem", fontWeight: 900 }}>
            👤 Appoint Staff Member or Create Officeholder Account
          </h3>

          {positions.length === 0 ? (
            <div style={{ padding: "1rem", background: "#FEF9E7", border: "1px solid #D4AF37", borderRadius: "8px", color: "#4A0404" }}>
              Please create an institutional position first before appointing an officeholder.
            </div>
          ) : (
            <form onSubmit={handleAppointSubmit}>
              <div style={{ marginBottom: "14px" }}>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                  Select Target Institutional Position *
                </label>
                <select
                  required
                  value={appointPositionId}
                  onChange={(e) => setAppointPositionId(e.target.value)}
                  style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #4A0404", background: "#FFFFFF", color: "#111827", fontWeight: 700 }}
                >
                  {positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.code}) — {p.department} [{p.holderCount || 0}/{p.maxHolders || 5} filled]
                    </option>
                  ))}
                </select>
              </div>

              {/* Appointment Mode Toggle */}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
                <button
                  type="button"
                  onClick={() => setAppointMode("EXISTING")}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: appointMode === "EXISTING" ? "2px solid #D4AF37" : "1.5px solid #CBD5E1",
                    background: appointMode === "EXISTING" ? "#4A0404" : "#FFFFFF",
                    color: appointMode === "EXISTING" ? "#FFFFFF" : "#1E293B",
                    fontWeight: 800,
                    fontSize: "0.82rem",
                    cursor: "pointer"
                  }}
                >
                  👥 Appoint Existing Approved Staff
                </button>
                <button
                  type="button"
                  onClick={() => setAppointMode("NEW_ACCOUNT")}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: appointMode === "NEW_ACCOUNT" ? "2px solid #D4AF37" : "1.5px solid #CBD5E1",
                    background: appointMode === "NEW_ACCOUNT" ? "#4A0404" : "#FFFFFF",
                    color: appointMode === "NEW_ACCOUNT" ? "#FFFFFF" : "#1E293B",
                    fontWeight: 800,
                    fontSize: "0.82rem",
                    cursor: "pointer"
                  }}
                >
                  ✨ Create &amp; Appoint New Officeholder Account
                </button>
              </div>

              {appointMode === "EXISTING" ? (
                <div style={{ marginBottom: "14px" }}>
                  <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                    Select Existing Institutional Staff Member *
                  </label>
                  <select
                    required
                    value={selectedStaffEmail}
                    onChange={(e) => setSelectedStaffEmail(e.target.value)}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827" }}
                  >
                    <option value="">-- Choose an approved teacher / staff member --</option>
                    {assignableStaff.map((s) => (
                      <option key={s.email} value={s.email}>
                        {s.fullName} — {s.email} ({s.role})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px", marginBottom: "14px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>First Name *</label>
                    <input
                      type="text"
                      required
                      value={newOfficerForm.firstName}
                      onChange={(e) => setNewOfficerForm({ ...newOfficerForm, firstName: e.target.value })}
                      placeholder="e.g. Dr. Kwame"
                      style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>Last Name *</label>
                    <input
                      type="text"
                      required
                      value={newOfficerForm.lastName}
                      onChange={(e) => setNewOfficerForm({ ...newOfficerForm, lastName: e.target.value })}
                      placeholder="e.g. Mensah"
                      style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>Official Login Email *</label>
                    <input
                      type="email"
                      required
                      value={newOfficerForm.email}
                      onChange={(e) => setNewOfficerForm({ ...newOfficerForm, email: e.target.value })}
                      placeholder="e.g. vicechancellor@school.edu"
                      style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>Phone Number</label>
                    <input
                      type="text"
                      value={newOfficerForm.phone}
                      onChange={(e) => setNewOfficerForm({ ...newOfficerForm, phone: e.target.value })}
                      placeholder="+233-24-000-0000"
                      style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>Initial Login Password *</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newOfficerForm.password}
                      onChange={(e) => setNewOfficerForm({ ...newOfficerForm, password: e.target.value })}
                      placeholder="Minimum 6 characters"
                      style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>Base Staff Category</label>
                    <select
                      value={newOfficerForm.baseRole}
                      onChange={(e) => setNewOfficerForm({ ...newOfficerForm, baseRole: e.target.value })}
                      style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                    >
                      <option value="STAFF">Institutional Staff / Executive Officer</option>
                      <option value="TEACHER">Teacher / Lecturer / Faculty</option>
                      <option value="HR">HR Directorate Officer</option>
                      <option value="SECRETARY">Secretary / Registry Officer</option>
                      <option value="ACCOUNTANT">Finance / Bursary Officer</option>
                    </select>
                  </div>
                </div>
              )}

              <div style={{ marginBottom: "14px" }}>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 800, color: "#1E293B", marginBottom: "4px" }}>
                  Appointment Citation / Directive Note (optional)
                </label>
                <input
                  type="text"
                  value={newOfficerForm.appointmentNotes}
                  onChange={(e) => setNewOfficerForm({ ...newOfficerForm, appointmentNotes: e.target.value })}
                  placeholder="e.g. Appointed effective this academic term to oversee academic quality and exams."
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#FFFFFF", color: "#111827", boxSizing: "border-box" }}
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: "11px 22px",
                  borderRadius: "10px",
                  border: "2px solid #D4AF37",
                  background: "linear-gradient(135deg, #4A0404, #7F1D1D)",
                  color: "#FFFFFF",
                  fontWeight: 900,
                  fontSize: "0.9rem",
                  cursor: submitting ? "wait" : "pointer"
                }}
              >
                {submitting ? "⏳ Processing Appointment..." : "✅ Confirm Official Appointment"}
              </button>
            </form>
          )}

          {lastProvisionedInfo && (
            <div style={{ marginTop: "16px", background: "#ECFDF5", border: "1.5px solid #059669", borderRadius: "10px", padding: "14px", color: "#065F46" }}>
              <strong style={{ display: "block", fontSize: "0.94rem", marginBottom: "4px" }}>
                🎉 Official Appointment Active Immediately!
              </strong>
              <div style={{ fontSize: "0.84rem", lineHeight: 1.5 }}>
                <strong>{lastProvisionedInfo.name}</strong> ({lastProvisionedInfo.email}) is now serving as <strong>{lastProvisionedInfo.positionTitle}</strong>.
                They can sign in via the <strong>Institutional Position</strong> portal card on <code>/login</code> (or via their {lastProvisionedInfo.baseRole} dashboard&apos;s Royal Gold <em>My Official Position</em> button) to execute all delegated duties.
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 4: POSITION REPORTS & DIRECTIVES INBOX */}
      {subTab === "reports" && (
        <div>
          {workLogs.length === 0 ? (
            <div style={{ padding: "2rem", textAlign: "center", background: "#F8FAFC", border: "1px dashed #CBD5E1", borderRadius: "12px", color: "#475569" }}>
              No official position reports or departmental directives have been submitted yet. When appointed officers file reports from their Position Office, they appear here live for {leaderLabel} endorsement.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {workLogs.map((log) => (
                <div
                  key={log.id}
                  style={{
                    background: "#FFFFFF",
                    border: "1.5px solid #CBD5E1",
                    borderLeft: `5px solid ${log.status === "ENDORSED" || log.status === "COMPLETED" ? "#059669" : log.status === "REVISION_REQUESTED" ? "#D97706" : "#4A0404"}`,
                    borderRadius: "10px",
                    padding: "14px"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "8px", marginBottom: "6px" }}>
                    <div>
                      <span style={{ background: "#4A0404", color: "#FEF3C7", padding: "2px 8px", borderRadius: "5px", fontSize: "0.72rem", fontWeight: 800, marginRight: "6px" }}>
                        {log.positionTitle}
                      </span>
                      <span style={{ background: "#F1F5F9", color: "#334155", padding: "2px 8px", borderRadius: "5px", fontSize: "0.72rem", fontWeight: 700 }}>
                        {log.entryType} • {log.priority}
                      </span>
                      <h4 style={{ margin: "6px 0 2px", fontSize: "0.98rem", fontWeight: 900, color: "#111827" }}>{log.title}</h4>
                      <div style={{ fontSize: "0.78rem", color: "#475569" }}>
                        Submitted by <strong>{log.authorName}</strong> ({log.authorEmail}) • {new Date(log.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <span style={{ padding: "4px 10px", borderRadius: "999px", fontSize: "0.74rem", fontWeight: 800, background: "#FEF9E7", border: "1px solid #D4AF37", color: "#4A0404" }}>
                      {log.status}
                    </span>
                  </div>

                  <p style={{ margin: "8px 0 10px", fontSize: "0.86rem", color: "#1E293B", lineHeight: 1.5, background: "#F8FAFC", padding: "10px", borderRadius: "8px" }}>
                    {log.summary}
                  </p>

                  {log.headmasterRemark && (
                    <div style={{ fontSize: "0.8rem", color: "#065F46", background: "#ECFDF5", padding: "7px 10px", borderRadius: "7px", marginBottom: "10px" }}>
                      <strong>{leaderLabel} Remark ({log.reviewedBy}):</strong> {log.headmasterRemark}
                    </div>
                  )}

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      type="text"
                      value={reviewRemarks[log.id] || ""}
                      onChange={(e) => setReviewRemarks((prev) => ({ ...prev, [log.id]: e.target.value }))}
                      placeholder={`Add ${leaderLabel} endorsement or instruction...`}
                      style={{ flex: "1 1 240px", padding: "8px 10px", borderRadius: "8px", border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#111827", fontSize: "0.82rem" }}
                    />
                    <button
                      type="button"
                      onClick={() => handleReviewLog(log.id, "ENDORSED")}
                      style={{ padding: "8px 12px", borderRadius: "8px", border: "none", background: "#059669", color: "#FFFFFF", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                    >
                      ✅ Endorse
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewLog(log.id, "REVISION_REQUESTED")}
                      style={{ padding: "8px 12px", borderRadius: "8px", border: "1px solid #D97706", background: "#FFFBEB", color: "#B45309", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                    >
                      🔄 Request Revision
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewLog(log.id, "COMPLETED")}
                      style={{ padding: "8px 12px", borderRadius: "8px", border: "1px solid #4A0404", background: "#FEF9E7", color: "#4A0404", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                    >
                      ✔️ Mark Completed
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
