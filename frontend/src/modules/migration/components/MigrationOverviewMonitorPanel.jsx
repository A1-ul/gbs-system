import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";

export default function MigrationOverviewMonitorPanel({ isDeveloper = false }) {
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [adapters, setAdapters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const token = isDeveloper
        ? localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token")
        : localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token");
      const headers = {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(isDeveloper ? { "X-GBS-Mode": "LIVE_PRODUCTION", "X-System-Mode": "LIVE_PRODUCTION" } : {})
      };

      const [projRes, adpRes] = await Promise.all([
        apiClient.get("/migration/projects", { headers }),
        apiClient.get("/migration/adapters", { headers })
      ]);
      setProjects(Array.isArray(projRes.data?.data) ? projRes.data.data : []);
      setAdapters(Array.isArray(adpRes.data?.data) ? adpRes.data.data : []);
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err.message || "Could not load migration telemetry.");
    } finally {
      setLoading(false);
    }
  }, [isDeveloper]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const completedCount = projects.filter((p) => p.status === "COMPLETED" || p.status === "COMPLETED_WITH_APPROVED_EXCEPTIONS").length;
  const activeCount = projects.filter((p) => !["COMPLETED", "COMPLETED_WITH_APPROVED_EXCEPTIONS", "ROLLED_BACK"].includes(p.status)).length;
  const failedCount = projects.filter((p) => p.status === "FAILED").length;

  return (
    <div
      data-testid="migration-overview-monitor-panel"
      style={{
        background: "#ffffff",
        border: "2px solid #D4AF37",
        borderTop: "5px solid #4A0404",
        borderRadius: "16px",
        padding: "1.35rem",
        color: "#1e293b",
        fontFamily: "'Palatino Linotype', Palatino, Georgia, serif",
        boxShadow: "0 10px 28px rgba(74, 4, 4, 0.08)"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", flexWrap: "wrap", marginBottom: "1rem" }}>
        <div>
          <h3
            style={{
              margin: 0,
              fontFamily: "'Times New Roman', Times, serif",
              fontWeight: 900,
              fontSize: "1.22rem",
              color: "#4A0404"
            }}
          >
            📦 GBS DATA MIGRATION CENTRE — {isDeveloper ? "PLATFORM-WIDE TRANSITION MONITOR" : "INSTITUTIONAL TRANSITION MONITOR"}
          </h3>
          <p style={{ margin: "4px 0 0", fontSize: "0.86rem", color: "#475569", lineHeight: 1.45 }}>
            {isDeveloper
              ? "Authorized Developer oversight across all institutions undergoing legacy system migration, reconciliation & continuity sign-off."
              : "Preserve years of school records (Students, Classes, Fees, Payments, Attendance, Results & Archives) across the 18-Phase Migration Pipeline."}
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={fetchOverview}
            style={{
              background: "#fff7ed",
              color: "#4A0404",
              border: "1px solid #D4AF37",
              borderRadius: "9px",
              padding: "8px 13px",
              fontWeight: 800,
              cursor: "pointer",
              fontSize: "0.82rem"
            }}
          >
            🔄 Refresh
          </button>
          <button
            type="button"
            data-testid="open-full-migration-centre-btn"
            onClick={() => navigate(isDeveloper ? "/migration" : "/admin/migration")}
            style={{
              background: "linear-gradient(135deg, #4A0404 0%, #7f1d1d 100%)",
              color: "#fef08a",
              border: "1.5px solid #D4AF37",
              borderRadius: "9px",
              padding: "9px 16px",
              fontWeight: 800,
              cursor: "pointer",
              fontSize: "0.84rem",
              fontFamily: "'Times New Roman', Times, serif"
            }}
          >
            🚀 Open Full Data Migration Centre →
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(165px, 1fr))", gap: "10px", marginBottom: "1.1rem" }}>
        <div style={{ background: "#fffcf7", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "10px 12px" }}>
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Total Migration Projects</div>
          <div style={{ fontSize: "1.35rem", fontWeight: 900, color: "#4A0404", fontFamily: "'Times New Roman', serif" }}>{projects.length}</div>
        </div>
        <div style={{ background: "#fffcf7", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "10px 12px" }}>
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Active / In Progress</div>
          <div style={{ fontSize: "1.35rem", fontWeight: 900, color: "#b45309", fontFamily: "'Times New Roman', serif" }}>{activeCount}</div>
        </div>
        <div style={{ background: "#fffcf7", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "10px 12px" }}>
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Completed &amp; Certified</div>
          <div style={{ fontSize: "1.35rem", fontWeight: 900, color: "#047857", fontFamily: "'Times New Roman', serif" }}>{completedCount}</div>
        </div>
        <div style={{ background: "#fffcf7", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "10px 12px" }}>
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>GBS System Adapters</div>
          <div style={{ fontSize: "1.35rem", fontWeight: 900, color: "#1d4ed8", fontFamily: "'Times New Roman', serif" }}>{adapters.length || 6}</div>
        </div>
        {failedCount > 0 && (
          <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "10px", padding: "10px 12px" }}>
            <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "#991b1b", textTransform: "uppercase" }}>Failed Jobs Requiring Review</div>
            <div style={{ fontSize: "1.35rem", fontWeight: 900, color: "#b91c1c", fontFamily: "'Times New Roman', serif" }}>{failedCount}</div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", padding: "10px 12px", borderRadius: "8px", fontSize: "0.84rem", fontWeight: 700, marginBottom: "12px" }}>
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div style={{ padding: "1.2rem", textAlign: "center", color: "#64748b", fontWeight: 700 }}>
          Loading institutional migration ledger from PostgreSQL...
        </div>
      ) : projects.length === 0 ? (
        <div style={{ padding: "1.25rem", background: "#fffcf7", border: "1px dashed #cbd5e1", borderRadius: "10px", textAlign: "center", color: "#475569" }}>
          No phased migration projects initiated yet. Click <strong>Open Full Data Migration Centre →</strong> to start a verified Phase 2–18 migration.
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
            <thead>
              <tr style={{ background: "#4A0404", color: "#fef08a", textAlign: "left" }}>
                <th style={{ padding: "8px 10px" }}>Reference</th>
                <th style={{ padding: "8px 10px" }}>Institution (Tenant)</th>
                <th style={{ padding: "8px 10px" }}>GBS System / Entity</th>
                <th style={{ padding: "8px 10px" }}>Source System</th>
                <th style={{ padding: "8px 10px" }}>Progress</th>
                <th style={{ padding: "8px 10px" }}>Reconciliation &amp; Approval</th>
                <th style={{ padding: "8px 10px" }}>Status</th>
                <th style={{ padding: "8px 10px" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => {
                const donePhases = Object.values(p.phasesCompleted || {}).filter(Boolean).length;
                const totalPhases = Math.max(18, Object.keys(p.phasesCompleted || {}).length);
                return (
                  <tr key={p.projectRef} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "8px 10px", fontFamily: "monospace", fontWeight: 800, color: "#4A0404" }}>{p.projectRef}</td>
                    <td style={{ padding: "8px 10px" }}>
                      <strong>{p.institutionName}</strong>
                      <div style={{ fontSize: "0.74rem", color: "#64748b" }}>Tenant #{p.tenantId} • Owner: {p.institutionalOwnerName}</div>
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      <div>{p.productCode}</div>
                      <span style={{ fontSize: "0.72rem", background: "#f1f5f9", padding: "1px 6px", borderRadius: "4px", fontWeight: 700 }}>{p.entityType}</span>
                    </td>
                    <td style={{ padding: "8px 10px" }}>{p.sourceSystem}</td>
                    <td style={{ padding: "8px 10px" }}>
                      <strong>{p.processedCount}/{p.totalRecords}</strong> rows
                      <div style={{ fontSize: "0.72rem", color: "#475569" }}>{donePhases}/{totalPhases} Phases</div>
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      <div style={{ fontSize: "0.76rem" }}>Approval: <strong>{p.approvalStatus}</strong></div>
                      {p.reconciliationSummary && (
                        <div style={{ fontSize: "0.74rem", color: "#047857" }}>
                          Recon: {p.reconciliationSummary.destinationConfirmedCount}/{p.reconciliationSummary.sourceReadyCount}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      <span
                        style={{
                          background: p.status.startsWith("COMPLETED") ? "#dcfce7" : p.status === "FAILED" || p.status === "ROLLED_BACK" ? "#fee2e2" : "#fef3c7",
                          color: p.status.startsWith("COMPLETED") ? "#166534" : p.status === "FAILED" || p.status === "ROLLED_BACK" ? "#991b1b" : "#92400e",
                          padding: "3px 8px",
                          borderRadius: "999px",
                          fontSize: "0.72rem",
                          fontWeight: 800
                        }}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      <button
                        type="button"
                        onClick={() => navigate(`${isDeveloper ? "/migration" : "/admin/migration"}?ref=${encodeURIComponent(p.projectRef)}`)}
                        style={{
                          background: "#4A0404",
                          color: "#fef08a",
                          border: "1px solid #D4AF37",
                          borderRadius: "7px",
                          padding: "4px 9px",
                          fontSize: "0.75rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        Open →
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
