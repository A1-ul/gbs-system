import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";
import { clearAuthStorage } from "../../../utils/tokenStorage";
import { printHtmlSafely } from "../../../utils/safeWindow";
import "./DataMigration.css";

const ALL_CLASS_LEVELS = [
  "Lower Primary 1",
  "Lower Primary 2",
  "Lower Primary 3",
  "Upper Primary 4",
  "Upper Primary 5",
  "Upper Primary 6",
  "JHS 1",
  "JHS 2",
  "JHS 3",
  "SHS 1",
  "SHS 2",
  "SHS 3",
  "University Level 100",
  "University Level 200",
  "University Level 300",
  "University Level 400"
];

const PIPELINE_STAGES = [
  { id: "INITIATE", label: "1. Project Initiation (Ph. 2)", key: "phase2Initiated" },
  { id: "EXTRACT_PROFILE", label: "2. Extract & Profile (Ph. 3–4)", key: "phase4Profiled" },
  { id: "MAP_STAGE", label: "3. Map, Roles & Stage (Ph. 5–9)", key: "phase9Staged" },
  { id: "TEST_AUTH", label: "4. Test, Backup & Gate (Ph. 10–12)", key: "phase12Authorized" },
  { id: "EXEC_RECON", label: "5. Execute & Reconcile (Ph. 13–17)", key: "phase15Reconciled" },
  { id: "CERTIFY", label: "6. Certificate & Audit (Ph. 18)", key: "phase18Certified" }
];

function resolveMigrationAuthHeaders() {
  const devToken = localStorage.getItem("gbs_dev_token");
  const rawUser = localStorage.getItem("gbs_user");
  let parsedUser = null;
  try {
    parsedUser = rawUser ? JSON.parse(rawUser) : null;
  } catch { }
  const role = String(parsedUser?.role || localStorage.getItem("gbs_auth_role") || "").toUpperCase();
  const isDeveloper = Boolean(devToken && (!parsedUser || role === "DEVELOPER"));
  const stdToken = localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token");
  const token = isDeveloper ? devToken : stdToken;
  return {
    isDeveloper,
    role: isDeveloper ? "DEVELOPER" : role || "ADMIN",
    tenantId: Number(parsedUser?.tenantId || parsedUser?.tenant?.id || 1),
    userName: `${parsedUser?.firstName || ""} ${parsedUser?.lastName || ""}`.trim() || parsedUser?.email || "Administrator",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(isDeveloper ? { "X-GBS-Mode": "LIVE_PRODUCTION", "X-System-Mode": "LIVE_PRODUCTION" } : {})
    }
  };
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || "");
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error("Could not read selected file."));
    reader.readAsDataURL(file);
  });
}

export default function DataMigrationDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const fileInputRef = useRef(null);
  const deltaFileRef = useRef(null);

  const authInfo = useMemo(() => resolveMigrationAuthHeaders(), []);
  const [workspaceMode, setWorkspaceMode] = useState("PHASED"); // PHASED | LEGACY_BATCH
  const [activeStage, setActiveStage] = useState("INITIATE");
  const [projects, setProjects] = useState([]);
  const [selectedProjectRef, setSelectedProjectRef] = useState(() => {
    const sp = new URLSearchParams(location.search || "");
    return sp.get("ref") || "";
  });
  const [activeProject, setActiveProject] = useState(null);
  const [adapters, setAdapters] = useState([]);
  const [templates, setTemplates] = useState(null);
  const [tenantsList, setTenantsList] = useState([]);

  // Quick-batch legacy ledger states
  const [jobs, setJobs] = useState([]);
  const [quickEntityType, setQuickEntityType] = useState("STUDENTS");
  const [quickClassLevel, setQuickClassLevel] = useState("JHS 1");
  const [quickRecordCount, setQuickRecordCount] = useState(5);
  const [quickFilename, setQuickFilename] = useState("incoming_students_roster_2026.csv");

  // Phase 2 Form state
  const [initForm, setInitForm] = useState({
    tenantId: authInfo.tenantId || 1,
    institutionName: "Default Institutional Academy",
    institutionType: "School / Educational Institution",
    productCode: "GBS_SCHOOL",
    sourceSystem: "Legacy SIS / Excel Export",
    sourceDbType: "CSV / Excel XLSX",
    entityType: "STUDENTS",
    hierarchyTag: "JHS 1",
    departments: "Administration, Academics, Finance",
    institutionalOwnerName: authInfo.userName || "Headmaster / Owner",
    defaultCurrency: "GHS"
  });

  // Phase 3 Source Extract state
  const [sourceType, setSourceType] = useState("CSV");
  const [uploadFilename, setUploadFilename] = useState("legacy_students.csv");
  const [uploadBase64, setUploadBase64] = useState("");
  const [rawPasteText, setRawPasteText] = useState("");
  const [ocrText, setOcrText] = useState("");

  // Phase 5-6 Mapping state
  const [editableFieldMap, setEditableFieldMap] = useState({});
  const [roleOverrideInputs, setRoleOverrideInputs] = useState({});
  const [allowExplicitAdmin, setAllowExplicitAdmin] = useState(false);

  // Phase 12-17 Operational Inputs
  const [authorizerName, setAuthorizerName] = useState(authInfo.userName || "");
  const [batchSize, setBatchSize] = useState(25);
  const [deltaCsvText, setDeltaCsvText] = useState("");
  const [lockSourceReadOnly, setLockSourceReadOnly] = useState(true);
  const [issueTitle, setIssueTitle] = useState("");
  const [issueSeverity, setIssueSeverity] = useState("NON_CRITICAL");

  const [loading, setLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [confirmRollbackTarget, setConfirmRollbackTarget] = useState(null);

  const notify = (msg) => {
    setErrorMessage("");
    setActionMessage(msg);
  };
  const notifyErr = (err, fallback = "Migration operation failed.") => {
    setActionMessage("");
    setErrorMessage(err?.response?.data?.message || err?.message || fallback);
  };

  const selectedRefLatest = useRef(selectedProjectRef);
  useEffect(() => {
    selectedRefLatest.current = selectedProjectRef;
  }, [selectedProjectRef]);

  const loadWorkspaceData = useCallback(async (focusRef = null) => {
    try {
      const headers = authInfo.headers;
      const reqs = [
        apiClient.get("/migration/projects", { headers }),
        apiClient.get("/migration/adapters", { headers }),
        apiClient.get("/migration/templates", { headers }),
        apiClient.get("/migration/jobs", { headers })
      ];
      if (authInfo.isDeveloper) {
        reqs.push(apiClient.get("/dev-control/tenants", { headers }).catch(() => ({ data: { data: [] } })));
      }
      const [projRes, adpRes, tplRes, jobsRes, tenantsRes] = await Promise.all(reqs);

      const projList = Array.isArray(projRes.data?.data) ? projRes.data.data : [];
      setProjects(projList);
      setAdapters(Array.isArray(adpRes.data?.data) ? adpRes.data.data : []);
      setTemplates(tplRes.data?.data || null);
      setJobs(Array.isArray(jobsRes.data?.data) ? jobsRes.data.data : []);

      if (tenantsRes?.data) {
        const list = Array.isArray(tenantsRes.data.data)
          ? tenantsRes.data.data
          : (Array.isArray(tenantsRes.data.tenants) ? tenantsRes.data.tenants : []);
        setTenantsList(list);
      }

      const targetRef = focusRef || selectedRefLatest.current || projList[0]?.projectRef || "";
      if (targetRef) {
        setSelectedProjectRef(targetRef);
        const detRes = await apiClient.get(`/migration/projects/${encodeURIComponent(targetRef)}`, { headers });
        const det = detRes.data?.data || null;
        setActiveProject(det);
        if (det?.fieldMapping) setEditableFieldMap(det.fieldMapping);
      }
    } catch (err) {
      notifyErr(err, "Unable to load Data Migration Centre data.");
    }
  }, [authInfo.headers, authInfo.isDeveloper]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const refreshProject = async (ref) => {
    const detRes = await apiClient.get(`/migration/projects/${encodeURIComponent(ref)}`, { headers: authInfo.headers });
    const det = detRes.data?.data || null;
    setActiveProject(det);
    if (det?.fieldMapping) setEditableFieldMap(det.fieldMapping);
    try {
      const projRes = await apiClient.get("/migration/projects", { headers: authInfo.headers });
      if (Array.isArray(projRes.data?.data)) setProjects(projRes.data.data);
    } catch { }
    return det;
  };

  // Phase 2 Initiate
  const handleInitiateProject = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload = {
        ...initForm,
        tenantId: authInfo.isDeveloper ? Number(initForm.tenantId) : authInfo.tenantId
      };
      const res = await apiClient.post("/migration/projects", payload, { headers: authInfo.headers });
      const created = res.data?.data;
      setSelectedProjectRef(created.projectRef);
      setActiveProject(created);
      setProjects((prev) => [created, ...prev.filter((p) => p.projectRef !== created.projectRef)]);
      setActiveStage("EXTRACT_PROFILE");
      notify(`Initiated migration project ${created.projectRef} safely for Tenant #${created.tenantId}.`);
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleFilePicked = async (file) => {
    if (!file) return;
    setUploadFilename(file.name);
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (ext === "xlsx") setSourceType("XLSX");
    else if (ext === "json") setSourceType("JSON");
    else if (ext === "sql") setSourceType("SQL");
    else if (["pdf", "png", "jpg", "jpeg", "docx", "doc", "txt"].includes(ext)) setSourceType("DOCUMENT");
    else setSourceType("CSV");
    try {
      const b64 = await fileToBase64(file);
      setUploadBase64(b64);
      setRawPasteText("");
      notify(`Loaded file '${file.name}' (${Math.round(file.size / 1024)} KB) ready for Phase 3 Extraction.`);
    } catch (err) {
      notifyErr(err);
    }
  };

  const handleLoadSampleDataset = () => {
    const ent = activeProject?.entityType || initForm.entityType || "STUDENTS";
    const tpl = templates?.[ent] || templates?.STUDENTS;
    if (tpl?.sampleCsv) {
      setSourceType("CSV");
      setUploadFilename(tpl.filename);
      setUploadBase64("");
      setRawPasteText(tpl.sampleCsv);
      notify(`Loaded official ${ent} sample dataset into extractor buffer.`);
    }
  };

  // Phase 3 Extract + Phase 4 Profile
  const handleExtractSource = async () => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/collect`,
        {
          sourceType,
          filename: uploadFilename,
          fileBase64: uploadBase64 || null,
          rawText: !uploadBase64 ? rawPasteText : null,
          ocrExtractedText: ocrText || ""
        },
        { headers: authInfo.headers }
      );
      const updated = await refreshProject(activeProject.projectRef);
      notify(`Phase 3 Extracted ${updated.totalRecords} source records and archived immutable SHA-256 copy.`);
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleRunProfile = async () => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      const res = await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/profile`,
        {},
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      const sum = res.data?.data?.profilingReport?.summary || {};
      notify(`Phase 4 Profiling completed: ${sum.valid || 0} valid, ${sum.duplicated || 0} duplicates, ${sum.invalid || 0} invalid, ${sum.incomplete || 0} incomplete.`);
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  // Phases 5-9 Mapping, Roles, Integrity & Isolated Staging
  const handleSaveMapAndStage = async () => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/mapping`,
        {
          fieldMapping: editableFieldMap,
          roleMapping: roleOverrideInputs,
          allowExplicitAdmin,
          approveMappings: true,
          approveRoleMappings: true
        },
        { headers: authInfo.headers }
      );
      const stgRes = await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/validate-stage`,
        {},
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      const stg = stgRes.data?.data?.stagingResult || {};
      notify(`Phases 5–9 Staged safely: ${stg.readyCount || 0} ready records prepared in isolation, ${stg.quarantinedCount || 0} flagged for review.`);
      setActiveStage("TEST_AUTH");
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  // Phases 10-12 Test Migration Preview -> Backup -> Authorize
  const handleRunTestMigration = async () => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/test-migration`,
        { sampleSize: 5 },
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      notify("Phase 10 Controlled Test Migration Preview passed cleanly.");
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleBackupAndAuthorize = async () => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      const res = await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/backup-and-authorize`,
        {
          authorizeProduction: true,
          institutionalAuthorizerName: authorizerName || activeProject.institutionalOwnerName
        },
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      notify(`Phases 11–12 Completed: Recovery backup ${res.data?.data?.backupRecord?.backupId} verified & Production Authorized!`);
      setActiveStage("EXEC_RECON");
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  // Phases 13-18 Execute, Delta, Reconcile, Cutover, Certify, Rollback
  const handleExecuteProduction = async (resume = false) => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      const res = await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/execute`,
        { batchSize: Number(batchSize) || 25, resumeFromCheckpoint: resume },
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      const cp = res.data?.data?.executionCheckpoints || {};
      notify(`Phase 13 Committed ${cp.committedCount || 0} records cleanly (skipped idempotent=${cp.skippedCount || 0}, failed=${cp.failedCount || 0}).`);
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleDeltaSync = async () => {
    if (!activeProject?.projectRef || !deltaCsvText.trim()) {
      setErrorMessage("Provide incremental CSV records for Phase 16 Delta Synchronization.");
      return;
    }
    setLoading(true);
    try {
      await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/sync-delta`,
        {
          sourceType: "CSV",
          filename: "delta_sync.csv",
          rawText: deltaCsvText,
          lockSourceSystemReadOnly: lockSourceReadOnly
        },
        { headers: authInfo.headers }
      );
      setDeltaCsvText("");
      await refreshProject(activeProject.projectRef);
      notify("Phase 16 Delta Synchronization completed without duplicates.");
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleReconcile = async () => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      const res = await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/reconcile`,
        {},
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      const rec = res.data?.data?.reconciliationReport || {};
      notify(`Phase 15 Reconciled ${rec.destinationConfirmedCount}/${rec.sourceReadyCount} records cleanly (passed=${rec.passed}).`);
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCutover = async () => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/cutover`,
        { transitionWindow: new Date().toISOString() },
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      notify("Phase 16–17 Institutional Cutover activated & Post-Migration health checks verified!");
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleLogIssue = async () => {
    if (!activeProject?.projectRef || !issueTitle.trim()) return;
    setLoading(true);
    try {
      await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/issues`,
        { title: issueTitle.trim(), severity: issueSeverity },
        { headers: authInfo.headers }
      );
      setIssueTitle("");
      await refreshProject(activeProject.projectRef);
      notify("Phase 17 Post-migration issue logged cleanly.");
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleResolveIssue = async (issueId) => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      await apiClient.patch(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/issues/${encodeURIComponent(issueId)}`,
        { resolutionNotes: "Verified and resolved cleanly" },
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      notify(`Resolved issue ${issueId}.`);
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCertifyCompletion = async () => {
    if (!activeProject?.projectRef) return;
    setLoading(true);
    try {
      await apiClient.post(
        `/migration/projects/${encodeURIComponent(activeProject.projectRef)}/complete`,
        {
          approveWithExceptions: true,
          institutionalSignOffName: authorizerName || activeProject.institutionalOwnerName
        },
        { headers: authInfo.headers }
      );
      await refreshProject(activeProject.projectRef);
      setActiveStage("CERTIFY");
      notify("Phase 18 Official GBS Migration Completion Certificate generated & archived!");
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmRollbackProject = async () => {
    if (!confirmRollbackTarget) return;
    setLoading(true);
    try {
      if (confirmRollbackTarget.type === "PROJECT") {
        const res = await apiClient.post(
          `/migration/projects/${encodeURIComponent(confirmRollbackTarget.id)}/rollback`,
          {},
          { headers: authInfo.headers }
        );
        await refreshProject(confirmRollbackTarget.id);
        notify(`Surgical Rollback completed: removed ${res.data?.data?.rollbackResult?.recordsRemoved || 0} exact project records.`);
      } else if (confirmRollbackTarget.type === "LEGACY_JOB") {
        const res = await apiClient.post(
          `/migration/jobs/${confirmRollbackTarget.id}/rollback`,
          {},
          { headers: authInfo.headers }
        );
        await loadWorkspaceData();
        notify(`Batch #${confirmRollbackTarget.id} rolled back cleanly (${res.data?.data?.recordsRemoved || 0} removed).`);
      }
      setConfirmRollbackTarget(null);
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  // Backward-compatible Quick Batch import
  const handleQuickBatchImport = async () => {
    setLoading(true);
    try {
      const res = await apiClient.post(
        "/migration/import",
        {
          ...(authInfo.isDeveloper ? { tenantId: Number(initForm.tenantId) } : {}),
          entityType: quickEntityType,
          classLevel: quickEntityType === "STUDENTS" ? quickClassLevel : "",
          filename: quickFilename,
          records: new Array(parseInt(quickRecordCount, 10) || 5).fill(0)
        },
        { headers: authInfo.headers }
      );
      if (res.data?.success) {
        notify(`Quick Batch #${res.data.data.id} committed ${res.data.data.processedCount} ${quickEntityType} records to PostgreSQL.`);
        await loadWorkspaceData();
      }
    } catch (err) {
      notifyErr(err);
    } finally {
      setLoading(false);
    }
  };

  const handlePrintCertificate = () => {
    const cert = activeProject?.completionReport;
    if (!cert) return;
    printHtmlSafely(`
      <div style="font-family:'Times New Roman',serif;border:3px solid #4A0404;padding:28px;max-width:780px;margin:0 auto;">
        <h1 style="color:#4A0404;margin:0;">GBS COMPANY OF MANAGEMENT SYSTEM</h1>
        <h2 style="color:#92400e;margin:4px 0 18px;">Official Institutional Data Migration Completion Certificate</h2>
        <p><strong>Certificate Ref:</strong> ${cert.certificateNumber} &nbsp;|&nbsp; <strong>Project Ref:</strong> ${cert.migrationReferenceNumber}</p>
        <p><strong>Institution:</strong> ${cert.institutionName} &nbsp;|&nbsp; <strong>GBS Product:</strong> ${cert.gbsProductName}</p>
        <p><strong>Source System:</strong> ${cert.sourceSystem} &nbsp;|&nbsp; <strong>Status:</strong> ${cert.finalMigrationStatus}</p>
        <hr style="border-color:#D4AF37;"/>
        <p><strong>Source Records:</strong> ${cert.sourceRecordCounts} | <strong>Migrated:</strong> ${cert.successfullyMigratedRecords} | <strong>Skipped (Idempotent):</strong> ${cert.skippedIdempotentRecords} | <strong>Failed/Review:</strong> ${cert.failedRecords + cert.flaggedOrQuarantinedRecords}</p>
        <p><strong>Historical Records:</strong> ${cert.historicalRecordsStatus} | <strong>Role Mapping:</strong> ${cert.userRoleMappingStatus}</p>
        <p><strong>Institutional Approval:</strong> ${cert.institutionalApproval?.signedBy} &nbsp;|&nbsp; <strong>GBS Migration Admin:</strong> ${cert.gbsMigrationAdministrator}</p>
        <p style="font-family:monospace;font-size:11px;color:#475569;">SHA-256 Digest: ${cert.verificationHash || ""}</p>
      </div>
    `, `GBS Migration Certificate ${cert.certificateNumber}`);
  };

  const handleSignOut = () => {
    clearAuthStorage();
    navigate("/login");
  };

  const activeAdapterFields = useMemo(() => {
    const code = activeProject?.productCode || initForm.productCode || "GBS_SCHOOL";
    const found = adapters.find((a) => a.systemCode === code) || adapters[0];
    return found?.schemaFields || [];
  }, [adapters, activeProject?.productCode, initForm.productCode]);

  const completedPhasesObj = activeProject?.phasesCompleted || {};

  return (
    <div className="mig-container" data-testid="gbs-data-migration-centre">
      <header className="mig-header">
        <div>
          <h2>📦 GBS DATA MIGRATION CENTRE — ENTERPRISE INSTITUTIONAL CONTINUITY</h2>
          <p>PHASES 1–18 SEQUENTIAL MIGRATION ENGINE • ALL GBS PRODUCTS • ROLE: {authInfo.role}</p>
        </div>
        <div className="mig-header-actions">
          <button type="button" className="mig-btn-secondary" onClick={() => navigate(-1)}>
            ← Return / Back
          </button>
          <button
            type="button"
            className="mig-btn-secondary"
            onClick={() => setWorkspaceMode((m) => (m === "PHASED" ? "LEGACY_BATCH" : "PHASED"))}
          >
            {workspaceMode === "PHASED" ? "📋 Legacy Batch Ledger" : "🚀 18-Phase Migration Centre"}
          </button>
          <button type="button" className="mig-btn-secondary" onClick={() => setShowTemplateModal(true)}>
            📄 Standard Templates
          </button>
          <button type="button" className="mig-btn-secondary" onClick={() => loadWorkspaceData()}>
            🔄 Refresh
          </button>
          <button type="button" className="mig-btn-danger" onClick={handleSignOut}>
            🚪 Sign Out
          </button>
        </div>
      </header>

      {/* Institutional Campus Showcase */}
      <section
        className="mig-hero-banner"
        style={{
          backgroundImage: `linear-gradient(135deg, rgba(58, 3, 3, 0.86), rgba(74, 4, 4, 0.78)), url('/assets/onboarding_campus_bg.jpg')`
        }}
      >
        <div className="hero-text-block">
          <div className="hero-pill-badge">PRESERVE • TRANSFER • PROTECT • CONTINUE</div>
          <h2>Central Institutional Data Migration &amp; Continuity Platform</h2>
          <p>
            Transition established schools, hospitals, examination bodies, and organizations from legacy Excel, CSV, SQL dumps, or scanned archives into GBS with full staging preview, least-privilege role mapping, verified backups, financial reconciliation, and surgical rollback protection.
          </p>
        </div>

        <div className="hero-photo-showcase-frame">
          <div className="showcase-photo-wrapper">
            <img
              src="/assets/onboarding_campus_bg.jpg"
              alt="GBS Campus Continuity Showcase"
              className="real-life-dashboard-photo"
            />
            <div className="showcase-verified-badge">
              <span className="live-camera-pulse" />
              <span>ZERO-LOSS CONTINUITY ENGINE</span>
            </div>
          </div>
          <div className="showcase-photo-caption">
            Intelligence Talks to Wisdom • Multi-Tenant Enclave Preservation
          </div>
        </div>
      </section>

      {actionMessage && <div className="mig-alert-banner" data-testid="mig-success-banner">{actionMessage}</div>}
      {errorMessage && <div className="mig-error-banner" data-testid="mig-error-banner">{errorMessage}</div>}

      {/* Inline Confirm Rollback Banner (Zero native window.confirm) */}
      {confirmRollbackTarget && (
        <div className="mig-error-banner" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <span>
            Confirm surgical rollback of <strong>{confirmRollbackTarget.label}</strong>? Only exact traced migration records will be reverted cleanly.
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" className="btn-rollback" onClick={handleConfirmRollbackProject} disabled={loading}>
              Yes, Execute Surgical Rollback
            </button>
            <button type="button" className="mig-btn-outline" onClick={() => setConfirmRollbackTarget(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {workspaceMode === "PHASED" ? (
        <main className="mig-main">
          {/* Active Project Selector Strip */}
          <div className="mig-card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
            <div style={{ flex: "1 1 320px" }}>
              <label style={{ fontWeight: 800, fontSize: "0.78rem", color: "#4A0404", display: "block", marginBottom: "4px" }}>
                ACTIVE MIGRATION PROJECT ({projects.length} Total)
              </label>
              <select
                className="mig-input"
                value={selectedProjectRef}
                onChange={(e) => {
                  const nextRef = e.target.value;
                  setSelectedProjectRef(nextRef);
                  if (nextRef) refreshProject(nextRef);
                }}
              >
                <option value="">-- Initiate New Project or Choose Existing --</option>
                {projects.map((p) => (
                  <option key={p.projectRef} value={p.projectRef}>
                    {p.projectRef} — {p.institutionName} ({p.productCode} / {p.entityType}) [{p.status}]
                  </option>
                ))}
              </select>
            </div>
            {activeProject && (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <span className={`status-pill ${String(activeProject.status || "").toLowerCase()}`}>
                  {activeProject.status}
                </span>
                <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "#475569" }}>
                  Tenant #{activeProject.tenantId} • {activeProject.totalRecords || 0} Source Rows
                </span>
                {activeProject.status !== "ROLLED_BACK" && (
                  <button
                    type="button"
                    className="btn-rollback"
                    onClick={() => setConfirmRollbackTarget({ type: "PROJECT", id: activeProject.projectRef, label: activeProject.projectRef })}
                  >
                    ⏪ Rollback Project
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 6-Group Interactive Stepper covering Phases 2-18 */}
          <div className="mig-stepper-bar">
            {PIPELINE_STAGES.map((st) => {
              const isDone = Boolean(completedPhasesObj[st.key]);
              const isCur = activeStage === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setActiveStage(st.id)}
                  className={`mig-step-btn ${isCur ? "active" : isDone ? "done" : ""}`}
                >
                  <div style={{ fontSize: "0.78rem", fontWeight: 800 }}>
                    {isDone ? "✅ " : "● "} {st.label}
                  </div>
                </button>
              );
            })}
          </div>

          {/* STAGE 1: INITIATE PROJECT (PHASE 2) */}
          {activeStage === "INITIATE" && (
            <section className="mig-card" data-testid="stage-initiate">
              <h3>Phase 2: Institutional Migration Initiation &amp; Adapter Selection</h3>
              <form onSubmit={handleInitiateProject}>
                <div className="mig-grid-2">
                  {authInfo.isDeveloper && (
                    <div className="mig-group">
                      <label>Approved Target Institution / Tenant *</label>
                      {tenantsList.length > 0 ? (
                        <select
                          value={initForm.tenantId}
                          onChange={(e) => {
                            const tid = Number(e.target.value);
                            const found = tenantsList.find((t) => Number(t.id) === tid);
                            setInitForm({ ...initForm, tenantId: tid, institutionName: found?.name || initForm.institutionName });
                          }}
                        >
                          {tenantsList.map((t) => (
                            <option key={t.id} value={t.id}>
                              #{t.id} — {t.name} ({t.code}) [{t.status}]
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="number"
                          className="mig-input"
                          value={initForm.tenantId}
                          onChange={(e) => setInitForm({ ...initForm, tenantId: e.target.value })}
                          required
                        />
                      )}
                    </div>
                  )}

                  <div className="mig-group">
                    <label>Target GBS Management System Adapter *</label>
                    <select
                      value={initForm.productCode}
                      onChange={(e) => setInitForm({ ...initForm, productCode: e.target.value })}
                    >
                      {(adapters.length > 0 ? adapters : [{ systemCode: "GBS_SCHOOL", systemName: "GBS School Management System" }]).map((a) => (
                        <option key={a.systemCode} value={a.systemCode}>
                          {a.systemName} ({a.status || "READY"})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="mig-group">
                    <label>Institution Name *</label>
                    <input
                      type="text"
                      className="mig-input"
                      value={initForm.institutionName}
                      onChange={(e) => setInitForm({ ...initForm, institutionName: e.target.value })}
                      required
                    />
                  </div>

                  <div className="mig-group">
                    <label>Existing Legacy Software / System *</label>
                    <input
                      type="text"
                      className="mig-input"
                      placeholder="e.g. PowerSchool, Excel Rosters, Legacy Hospital DB"
                      value={initForm.sourceSystem}
                      onChange={(e) => setInitForm({ ...initForm, sourceSystem: e.target.value })}
                      required
                    />
                  </div>

                  <div className="mig-group">
                    <label>Authorized Institutional Data Owner *</label>
                    <input
                      type="text"
                      className="mig-input"
                      value={initForm.institutionalOwnerName}
                      onChange={(e) => setInitForm({ ...initForm, institutionalOwnerName: e.target.value })}
                      required
                    />
                  </div>

                  <div className="mig-group">
                    <label>Dataset Entity Type *</label>
                    <select
                      value={initForm.entityType}
                      onChange={(e) => setInitForm({ ...initForm, entityType: e.target.value })}
                    >
                      <option value="STUDENTS">Students &amp; Class Enrollments</option>
                      <option value="TEACHERS">Teachers &amp; Academic Faculty</option>
                      <option value="STAFF">Administrative &amp; Support Staff Roles</option>
                      <option value="PARENTS">Parents &amp; Guardian Student Links</option>
                      <option value="FEE_RECORDS">Fee Invoices &amp; Tuition Schedules</option>
                      <option value="PAYMENTS">Historical Fee Payments</option>
                      <option value="ATTENDANCE">Attendance Logs</option>
                      <option value="RESULTS">Examination Results &amp; Transcripts</option>
                      <option value="HISTORICAL_RECORDS">Historical Records Archive</option>
                      <option value="ARCHIVED_DOCUMENTS">Scanned / PDF Archived Documents</option>
                    </select>
                  </div>

                  <div className="mig-group">
                    <label>Default Hierarchy / Class Level Tag (Optional)</label>
                    <select
                      value={initForm.hierarchyTag}
                      onChange={(e) => setInitForm({ ...initForm, hierarchyTag: e.target.value })}
                    >
                      <option value="">Use Source File Class/Department</option>
                      {ALL_CLASS_LEVELS.map((lvl) => (
                        <option key={lvl} value={lvl}>{lvl}</option>
                      ))}
                    </select>
                  </div>

                  <div className="mig-group">
                    <label>Default Currency Code</label>
                    <select
                      value={initForm.defaultCurrency}
                      onChange={(e) => setInitForm({ ...initForm, defaultCurrency: e.target.value })}
                    >
                      <option value="GHS">GHS (GH₵ Ghana Cedi)</option>
                      <option value="USD">USD ($ US Dollar)</option>
                      <option value="GBP">GBP (£ British Pound)</option>
                      <option value="EUR">EUR (€ Euro)</option>
                      <option value="NGN">NGN (₦ Naira)</option>
                    </select>
                  </div>
                </div>

                <button type="submit" className="mig-btn" disabled={loading}>
                  {loading ? "Initiating Project..." : "🚀 Initiate Verified Migration Project (Phase 2)"}
                </button>
              </form>
            </section>
          )}

          {/* STAGE 2: EXTRACT & PROFILE (PHASES 3 & 4) */}
          {activeStage === "EXTRACT_PROFILE" && (
            <section className="mig-card" data-testid="stage-extract">
              <h3>Phases 3 &amp; 4: Source Extraction (CSV / XLSX / SQL / JSON / Docs) &amp; Data Profiling</h3>
              {!activeProject ? (
                <p>Select or initiate a migration project in Step 1 first.</p>
              ) : (
                <>
                  <div className="mig-grid-2">
                    <div className="mig-group">
                      <label>Source Format</label>
                      <select value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
                        <option value="CSV">CSV / Tab-Delimited Spreadsheet (.csv)</option>
                        <option value="XLSX">Microsoft Excel Workbook (.xlsx)</option>
                        <option value="SQL">Legacy Database INSERT Dump (.sql, Read-Only)</option>
                        <option value="JSON">API / Structured System Export (.json)</option>
                        <option value="DOCUMENT">Historical Document / PDF / Image / DOCX</option>
                      </select>
                    </div>
                    <div className="mig-group">
                      <label>Source Filename</label>
                      <input
                        type="text"
                        className="mig-input"
                        value={uploadFilename}
                        onChange={(e) => setUploadFilename(e.target.value)}
                      />
                    </div>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.tsv,.xlsx,.json,.sql,.txt,.pdf,.png,.jpg,.jpeg,.docx,.doc"
                    style={{ display: "none" }}
                    onChange={(e) => handleFilePicked(e.target.files?.[0])}
                  />
                  <div className="mig-dropzone" onClick={() => fileInputRef.current?.click()}>
                    <div className="mig-icon">📂</div>
                    <p>
                      Click to upload real <strong>.CSV, .XLSX, .SQL, .JSON, .PDF, or Scanned Image</strong> file
                      {uploadBase64 ? ` (Binary loaded: ${uploadFilename})` : ""}
                    </p>
                  </div>

                  <div className="mig-group">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px", flexWrap: "wrap", gap: "8px" }}>
                      <label style={{ margin: 0 }}>Or Paste CSV / SQL / JSON Source Data Directly</label>
                      <button type="button" className="mig-btn-outline" onClick={handleLoadSampleDataset}>
                        📥 Load Official Sample Data
                      </button>
                    </div>
                    <textarea
                      className="mig-textarea"
                      placeholder="Admission_No,Student_Name,Email,Class_Name,Gender,Date_of_Birth,Emergency_Phone..."
                      value={rawPasteText}
                      onChange={(e) => { setRawPasteText(e.target.value); setUploadBase64(""); }}
                    />
                  </div>

                  {sourceType === "DOCUMENT" && (
                    <div className="mig-group">
                      <label>Optional OCR / Structured Transcript Text (for PDF/Scanned Images)</label>
                      <textarea
                        className="mig-textarea"
                        placeholder="Paste extracted OCR text or structured CSV lines from legacy scanned ledger..."
                        value={ocrText}
                        onChange={(e) => setOcrText(e.target.value)}
                      />
                    </div>
                  )}

                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                    <button type="button" className="mig-btn" onClick={handleExtractSource} disabled={loading}>
                      1) Extract &amp; Archive Immutable Source (Phase 3)
                    </button>
                    <button type="button" className="mig-btn-emerald" onClick={handleRunProfile} disabled={loading || !completedPhasesObj.phase3Extracted}>
                      2) Run Quality Profiling &amp; Assessment (Phase 4) →
                    </button>
                  </div>

                  {activeProject.profilingReport && (
                    <div style={{ marginTop: "1.25rem", background: "#fffcf7", border: "1px solid #D4AF37", borderRadius: "12px", padding: "1rem" }}>
                      <h4 style={{ margin: "0 0 8px", color: "#4A0404" }}>Phase 4 Profiling Summary ({activeProject.profilingReport.totalRecords} Records)</h4>
                      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", fontSize: "0.86rem", fontWeight: 700 }}>
                        <span style={{ color: "#047857" }}>✅ Valid: {activeProject.profilingReport.summary?.valid}</span>
                        <span style={{ color: "#b45309" }}>⚠️ Incomplete: {activeProject.profilingReport.summary?.incomplete}</span>
                        <span style={{ color: "#b91c1c" }}>♻️ Duplicated: {activeProject.profilingReport.summary?.duplicated}</span>
                        <span style={{ color: "#991b1b" }}>❌ Invalid Format: {activeProject.profilingReport.summary?.invalid}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* STAGE 3: FIELD MAPPING, ROLES & ISOLATED STAGING (PHASES 5-9) */}
          {activeStage === "MAP_STAGE" && (
            <section className="mig-card" data-testid="stage-map">
              <h3>Phases 5–9: Field Mapping, Least-Privilege Role Security &amp; Isolated Staging</h3>
              {!completedPhasesObj.phase3Extracted ? (
                <p>Complete Phase 3 Source Extraction first.</p>
              ) : (
                <>
                  <div className="mig-table-wrapper" style={{ marginBottom: "1rem" }}>
                    <table className="mig-table">
                      <thead>
                        <tr>
                          <th>Source Column Header</th>
                          <th>Mapped Destination GBS Field</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(activeProject.extractedHeaders || []).map((col) => (
                          <tr key={col}>
                            <td><strong>{col}</strong></td>
                            <td>
                              <select
                                className="mig-input"
                                value={editableFieldMap[col] || "UNMAPPED"}
                                onChange={(e) => setEditableFieldMap({ ...editableFieldMap, [col]: e.target.value })}
                              >
                                <option value="UNMAPPED">-- Ignore / Unmapped --</option>
                                {activeAdapterFields.map((f) => (
                                  <option key={f.field} value={f.field}>
                                    {f.field} ({f.label})
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginBottom: "1rem", fontSize: "0.84rem", background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: "10px", padding: "10px 12px" }}>
                    <strong style={{ color: "#9a3412" }}>Phase 6 Security Policy:</strong> Plaintext passwords are stripped; every migrated account uses secure bcrypt activation hashes and enforces Least-Privilege Role Mapping (automatic elevation to DEVELOPER/SUPER_ADMIN is strictly blocked).
                    <div style={{ marginTop: "6px" }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
                        <input type="checkbox" checked={allowExplicitAdmin} onChange={(e) => setAllowExplicitAdmin(e.target.checked)} />
                        <span>Institutional Owner explicitly authorizes ADMIN role mappings where present</span>
                      </label>
                    </div>

                    {activeProject.roleMappingSummary?.roleMappings && (
                      <div style={{ marginTop: "10px" }}>
                        <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "4px" }}>Discovered Institutional Role Mappings:</div>
                        {Object.entries(activeProject.roleMappingSummary.roleMappings).map(([srcRole, info]) => (
                          <div key={srcRole} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "4px 0", flexWrap: "wrap" }}>
                            <span>Legacy: <strong>{srcRole}</strong> →</span>
                            <select
                              className="mig-input"
                              style={{ width: "200px", padding: "4px 8px" }}
                              value={roleOverrideInputs[srcRole] || info.gbsRole}
                              onChange={(e) => setRoleOverrideInputs({ ...roleOverrideInputs, [srcRole]: e.target.value })}
                            >
                              {["STUDENT", "TEACHER", "STAFF", "PARENT", "ACCOUNTANT", "SECRETARY", "HR", "CLINIC_DOCTOR", "CLINIC_NURSE", "ALUMNI", "ADMIN"].map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                            <span style={{ fontSize: "0.75rem", color: "#475569" }}>({info.activationPolicy})</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <button type="button" className="mig-btn" onClick={handleSaveMapAndStage} disabled={loading}>
                    Save Approved Mapping &amp; Validate Isolated Staging (Phases 5–9) →
                  </button>

                  {activeProject.stagingResult && (
                    <div style={{ marginTop: "1rem", background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "10px", padding: "12px" }}>
                      <strong>Isolated Staging Status (Production Untouched):</strong>{" "}
                      Ready Rows: <strong style={{ color: "#047857" }}>{activeProject.stagingResult.readyCount}</strong> |{" "}
                      Quarantined / Review: <strong style={{ color: "#b91c1c" }}>{activeProject.stagingResult.quarantinedCount}</strong> |{" "}
                      Integrity Passed: <strong>{activeProject.stagingResult.referentialIntegrityPassed ? "YES" : "REVIEW REQUIRED"}</strong>
                      {Array.isArray(activeProject.stagingResult.quarantinedRows) && activeProject.stagingResult.quarantinedRows.length > 0 && (
                        <div style={{ marginTop: "8px", fontSize: "0.8rem", color: "#991b1b" }}>
                          <strong>Quarantined Rows Held Back (Never Silently Dropped):</strong>
                          {activeProject.stagingResult.quarantinedRows.slice(0, 5).map((q) => (
                            <div key={q.rowIndex}>• Row #{q.rowIndex} ({q.legacySourceId}): {(q.errors || []).join("; ")}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* STAGE 4: TEST MIGRATION, VERIFIED BACKUP & APPROVAL GATE (PHASES 10-12) */}
          {activeStage === "TEST_AUTH" && (
            <section className="mig-card" data-testid="stage-test-auth">
              <h3>Phases 10–12: Test Migration Preview, Recovery Backup &amp; Formal Authorization</h3>
              {!completedPhasesObj.phase9Staged ? (
                <p>Stage validated records in Step 3 before running Test Migration Preview.</p>
              ) : (
                <>
                  <div className="mig-group">
                    <label>Authorized Institutional Representative Sign-Off *</label>
                    <input
                      type="text"
                      className="mig-input"
                      value={authorizerName}
                      onChange={(e) => setAuthorizerName(e.target.value)}
                    />
                  </div>

                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "1rem" }}>
                    <button type="button" className="mig-btn-outline" onClick={handleRunTestMigration} disabled={loading}>
                      1) Run Controlled Test Preview (Phase 10)
                    </button>
                    <button type="button" className="mig-btn" onClick={handleBackupAndAuthorize} disabled={loading || !completedPhasesObj.phase10TestPassed}>
                      2) Verify Backup &amp; Authorize Production (Phases 11–12) →
                    </button>
                  </div>

                  {activeProject.testMigrationPreview && (
                    <div style={{ background: "#fffcf7", border: "1px solid #D4AF37", borderRadius: "10px", padding: "12px", marginBottom: "1rem" }}>
                      <h4 style={{ margin: "0 0 8px", color: "#4A0404" }}>Sandbox Dashboard Render Preview ({activeProject.testMigrationPreview.sampleCount} Sample Records)</h4>
                      {(activeProject.testMigrationPreview.dashboardRenderPreview || []).map((card, i) => (
                        <div key={i} style={{ padding: "6px 0", borderTop: i > 0 ? "1px solid #e2e8f0" : "none", fontSize: "0.85rem" }}>
                          <strong>{card.title}</strong> — {card.subtitle} <span style={{ color: "#047857", fontWeight: 800 }}>[{card.badge}]</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeProject.backupRecord && (
                    <div style={{ background: "#ecfdf5", border: "1px solid #10b981", borderRadius: "10px", padding: "12px", fontSize: "0.85rem", color: "#064e3b" }}>
                      <strong>✅ Pre-Migration Recovery Backup Verified:</strong> {activeProject.backupRecord.backupId} (SHA256: {activeProject.backupRecord.sha256?.slice(0, 16)}) | Restore Readback Test: <strong>{activeProject.backupRecord.restoreTestPassed ? "PASSED" : "FAILED"}</strong>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* STAGE 5: EXECUTE, DELTA SYNC, RECONCILE & CUTOVER (PHASES 13-17) */}
          {activeStage === "EXEC_RECON" && (
            <section className="mig-card" data-testid="stage-exec-recon">
              <h3>Phases 13–17: Batched Production Migration, Delta Sync, Reconciliation &amp; Cutover</h3>
              {!completedPhasesObj.phase12Authorized ? (
                <p>Complete Phase 11–12 Backup Verification &amp; Formal Authorization before executing into Production PostgreSQL.</p>
              ) : (
                <>
                  <div className="mig-grid-2">
                    <div className="mig-group">
                      <label>Batch Chunk Size</label>
                      <input type="number" min="1" max="100" className="mig-input" value={batchSize} onChange={(e) => setBatchSize(e.target.value)} />
                    </div>
                    <div className="mig-group" style={{ display: "flex", alignItems: "flex-end", gap: "8px", flexWrap: "wrap" }}>
                      <button type="button" className="mig-btn" onClick={() => handleExecuteProduction(false)} disabled={loading}>
                        ⚡ Execute Batched Production Migration (Ph. 13–14)
                      </button>
                      {activeProject.executionCheckpoints?.interrupted && (
                        <button type="button" className="mig-btn-outline" onClick={() => handleExecuteProduction(true)} disabled={loading}>
                          ▶ Resume From Checkpoint
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Phase 15-16 Action Bar */}
                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "1rem" }}>
                    <button type="button" className="mig-btn-emerald" onClick={handleReconcile} disabled={loading || !completedPhasesObj.phase13ProductionCommitted}>
                      ⚖️ Run Final PostgreSQL Reconciliation (Ph. 15)
                    </button>
                    <button type="button" className="mig-btn-outline" onClick={handleCutover} disabled={loading || !completedPhasesObj.phase15Reconciled}>
                      🔌 Activate Institutional Cutover &amp; Health Checks (Ph. 16–17)
                    </button>
                    <button type="button" className="mig-btn" onClick={handleCertifyCompletion} disabled={loading || !completedPhasesObj.phase15Reconciled}>
                      🏅 Issue Official Completion Certificate (Ph. 18) →
                    </button>
                  </div>

                  {/* Delta CDC Sync Panel */}
                  <div style={{ background: "#fffcf7", border: "1px solid #D4AF37", borderRadius: "10px", padding: "12px", marginBottom: "1rem" }}>
                    <h4 style={{ margin: "0 0 6px", color: "#4A0404" }}>Phase 16 Controlled Delta Synchronization (Ongoing Old-System Edits)</h4>
                    <textarea
                      className="mig-textarea"
                      placeholder="Paste incremental CSV records created in the old software since initial extraction..."
                      value={deltaCsvText}
                      onChange={(e) => setDeltaCsvText(e.target.value)}
                    />
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginTop: "8px" }}>
                      <label style={{ fontSize: "0.82rem", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <input type="checkbox" checked={lockSourceReadOnly} onChange={(e) => setLockSourceReadOnly(e.target.checked)} />
                        <span>Mark Legacy Software Read-Only (Prevent Dual-Edit Conflicts)</span>
                      </label>
                      <button type="button" className="mig-btn-outline" onClick={handleDeltaSync} disabled={loading}>
                        🔄 Sync Delta Records
                      </button>
                    </div>
                  </div>

                  {activeProject.reconciliationReport && (
                    <div style={{ background: "#ecfdf5", border: "1px solid #10b981", borderRadius: "10px", padding: "12px", marginBottom: "1rem", color: "#064e3b" }}>
                      <strong>Phase 15 Destination PostgreSQL Reconciliation:</strong>{" "}
                      Source Ready: <strong>{activeProject.reconciliationReport.sourceReadyCount}</strong> |{" "}
                      PostgreSQL Confirmed: <strong>{activeProject.reconciliationReport.destinationConfirmedCount}</strong>
                      {activeProject.reconciliationReport.financialComparison?.applicable && (
                        <span>
                          {" "}| Source Sum: <strong>{activeProject.reconciliationReport.financialComparison.sourceFinancialTotal}</strong>{" "}
                          | Dest Sum: <strong>{activeProject.reconciliationReport.financialComparison.destinationFinancialTotal}</strong>{" "}
                          (Variance: {activeProject.reconciliationReport.financialComparison.variance})
                        </span>
                      )}
                    </div>
                  )}

                  {/* Phase 17 Post-Migration Issue Tracker */}
                  <div style={{ background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "10px", padding: "12px" }}>
                    <h4 style={{ margin: "0 0 8px", color: "#4A0404" }}>Phase 17 Post-Migration Issue Tracking</h4>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
                      <input
                        type="text"
                        className="mig-input"
                        style={{ flex: "1 1 240px" }}
                        placeholder="Describe any post-migration data/role discrepancy..."
                        value={issueTitle}
                        onChange={(e) => setIssueTitle(e.target.value)}
                      />
                      <select className="mig-input" style={{ width: "180px" }} value={issueSeverity} onChange={(e) => setIssueSeverity(e.target.value)}>
                        <option value="NON_CRITICAL">NON_CRITICAL</option>
                        <option value="CRITICAL">CRITICAL</option>
                      </select>
                      <button type="button" className="mig-btn-outline" onClick={handleLogIssue} disabled={loading}>
                        + Log Issue
                      </button>
                    </div>
                    {(activeProject.postMigrationIssues || []).map((iss) => (
                      <div key={iss.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "5px 0", borderTop: "1px solid #e2e8f0", fontSize: "0.84rem" }}>
                        <span><strong>{iss.id}</strong> [{iss.severity}] — {iss.title} (<em>{iss.status}</em>)</span>
                        {iss.status === "OPEN" && (
                          <button type="button" className="mig-btn-outline" style={{ padding: "3px 8px", fontSize: "0.75rem" }} onClick={() => handleResolveIssue(iss.id)}>
                            Resolve
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}

          {/* STAGE 6: OFFICIAL CERTIFICATE & AUDIT TRAIL (PHASE 18) */}
          {activeStage === "CERTIFY" && (
            <section className="mig-card" data-testid="stage-certify">
              <h3>Phase 18: Official GBS Migration Completion Report &amp; Full Audit Trail</h3>
              {activeProject?.completionReport ? (
                <div style={{ background: "#fffcf7", border: "2px solid #D4AF37", borderRadius: "14px", padding: "1.25rem", marginBottom: "1rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                    <h4 style={{ margin: 0, color: "#4A0404", fontSize: "1.15rem" }}>
                      🏅 Certificate {activeProject.completionReport.certificateNumber} — {activeProject.completionReport.finalMigrationStatus}
                    </h4>
                    <button type="button" className="mig-btn" onClick={handlePrintCertificate}>
                      🖨️ Print / Export Official Certificate
                    </button>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "10px", marginTop: "12px", fontSize: "0.86rem" }}>
                    <div><strong>Institution:</strong> {activeProject.completionReport.institutionName}</div>
                    <div><strong>GBS Product:</strong> {activeProject.completionReport.gbsProductName}</div>
                    <div><strong>Source System:</strong> {activeProject.completionReport.sourceSystem}</div>
                    <div><strong>Source Records:</strong> {activeProject.completionReport.sourceRecordCounts}</div>
                    <div><strong>Migrated Records:</strong> {activeProject.completionReport.successfullyMigratedRecords}</div>
                    <div><strong>Skipped (Idempotent):</strong> {activeProject.completionReport.skippedIdempotentRecords}</div>
                    <div><strong>Failed / Review:</strong> {activeProject.completionReport.failedRecords} / {activeProject.completionReport.flaggedOrQuarantinedRecords}</div>
                    <div><strong>Institutional Sign-Off:</strong> {activeProject.completionReport.institutionalApproval?.signedBy}</div>
                  </div>
                  <div style={{ marginTop: "10px", fontFamily: "monospace", fontSize: "0.76rem", color: "#475569" }}>
                    SHA-256 Verification Hash: {activeProject.completionReport.verificationHash}
                  </div>
                </div>
              ) : (
                <p>Run Reconciliation (Step 5) and click <strong>Issue Official Completion Certificate</strong> to archive your official report.</p>
              )}

              {Array.isArray(activeProject?.auditTrail) && activeProject.auditTrail.length > 0 && (
                <div>
                  <h4 style={{ margin: "0 0 8px", color: "#4A0404" }}>Project Audit Trail ({activeProject.auditTrail.length} Events)</h4>
                  <div className="mig-table-wrapper">
                    <table className="mig-table">
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>Action</th>
                          <th>Operator</th>
                          <th>Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeProject.auditTrail.slice(0, 20).map((ev, idx) => (
                          <tr key={idx}>
                            <td style={{ whiteSpace: "nowrap" }}>{new Date(ev.at).toLocaleString()}</td>
                            <td><strong>{ev.action}</strong></td>
                            <td>{ev.operatorName} ({ev.operatorRole})</td>
                            <td>{ev.details}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}
        </main>
      ) : (
        /* PRESERVED QUICK-BATCH & POSTGRESQL LEGACY LEDGER */
        <main className="mig-main">
          <div className="mig-card">
            <h3>Quick Batch PostgreSQL Import</h3>
            <div className="mig-grid-2">
              <div className="mig-group">
                <label>Entity Type</label>
                <select value={quickEntityType} onChange={(e) => setQuickEntityType(e.target.value)}>
                  <option value="STUDENTS">Students</option>
                  <option value="TEACHERS">Teachers</option>
                  <option value="PARENTS">Parents</option>
                  <option value="FEE_RECORDS">Fee Records</option>
                </select>
              </div>
              {quickEntityType === "STUDENTS" && (
                <div className="mig-group">
                  <label>Class Level</label>
                  <select value={quickClassLevel} onChange={(e) => setQuickClassLevel(e.target.value)}>
                    {ALL_CLASS_LEVELS.map((lvl) => <option key={lvl} value={lvl}>{lvl}</option>)}
                  </select>
                </div>
              )}
              <div className="mig-group">
                <label>Record Count</label>
                <input type="number" min="1" max="100" className="mig-input" value={quickRecordCount} onChange={(e) => setQuickRecordCount(e.target.value)} />
              </div>
              <div className="mig-group">
                <label>Batch Label</label>
                <input type="text" className="mig-input" value={quickFilename} onChange={(e) => setQuickFilename(e.target.value)} />
              </div>
            </div>
            <button type="button" className="mig-btn" onClick={handleQuickBatchImport} disabled={loading}>
              ⚡ Run Quick Batch Import
            </button>
          </div>

          <div className="mig-card">
            <h3>PostgreSQL Quick-Batch Ledger ({jobs.length})</h3>
            {jobs.length === 0 ? (
              <p>No legacy quick-batch imports recorded yet.</p>
            ) : (
              <div className="mig-table-wrapper">
                <table className="mig-table">
                  <thead>
                    <tr>
                      <th>Job ID</th>
                      <th>Filename</th>
                      <th>Entity</th>
                      <th>Processed / Total</th>
                      <th>Status</th>
                      <th>Date</th>
                      <th>Rollback</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((job) => (
                      <tr key={job.id}>
                        <td><strong>#{job.id}</strong></td>
                        <td>{job.filename}</td>
                        <td>{job.entityType}</td>
                        <td>{job.processedCount} / {job.totalRecords}</td>
                        <td><span className={`status-pill ${String(job.status || "").toLowerCase()}`}>{job.status}</span></td>
                        <td>{new Date(job.createdAt).toLocaleDateString()}</td>
                        <td>
                          {job.status !== "ROLLED_BACK" ? (
                            <button
                              type="button"
                              className="btn-rollback"
                              onClick={() => setConfirmRollbackTarget({ type: "LEGACY_JOB", id: job.id, label: `Batch #${job.id}` })}
                            >
                              Rollback
                            </button>
                          ) : (
                            <span>Reverted</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </main>
      )}

      {/* Standard CSV Templates Modal */}
      {showTemplateModal && templates && (
        <div className="mig-modal-backdrop">
          <div className="mig-modal-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h3 style={{ margin: 0, color: "#4A0404" }}>Standard Migration CSV Templates</h3>
              <button type="button" className="mig-btn-outline" onClick={() => setShowTemplateModal(false)}>
                Close
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {Object.entries(templates).map(([key, t]) => (
                <div key={key} style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "10px 12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <strong style={{ color: "#4A0404" }}>📄 {key} ({t.filename})</strong>
                    <button
                      type="button"
                      className="mig-btn-outline"
                      style={{ padding: "4px 10px", fontSize: "0.76rem" }}
                      onClick={() => {
                        if (t.sampleCsv) {
                          setSourceType("CSV");
                          setUploadFilename(t.filename);
                          setUploadBase64("");
                          setRawPasteText(t.sampleCsv);
                          setShowTemplateModal(false);
                          setActiveStage("EXTRACT_PROFILE");
                          notify(`Loaded template sample CSV for ${key}.`);
                        }
                      }}
                    >
                      Use Sample CSV
                    </button>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "5px", marginTop: "8px" }}>
                    {t.headers.map((h, i) => (
                      <span key={i} style={{ background: "#f1f5f9", color: "#334155", padding: "2px 8px", borderRadius: "6px", fontSize: "0.74rem", fontWeight: 700 }}>
                        {h}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
