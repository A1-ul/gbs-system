import React, { useState, useEffect, useCallback } from "react";
import { getApiBaseUrl } from "../../../api/client/apiConfig";

export default function VoiceAiMonitorPanel() {
  const [monitorData, setMonitorData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastRefreshed, setLastRefreshed] = useState("");

  const fetchVoiceMonitor = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token =
        localStorage.getItem("gbs_dev_token") ||
        localStorage.getItem("gbs_token") ||
        localStorage.getItem("gbs_access_token") ||
        "";
      const res = await fetch(`${getApiBaseUrl()}/ai/voice-monitor`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          "X-GBS-Mode": "LIVE_PRODUCTION",
          "X-System-Mode": "LIVE_PRODUCTION"
        }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.message || `HTTP ${res.status} while loading Voice AI telemetry.`);
      }
      setMonitorData(json?.data || null);
      setLastRefreshed(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err?.message || "Failed to retrieve live Voice AI telemetry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVoiceMonitor();
  }, [fetchVoiceMonitor]);

  const metrics = monitorData?.metrics || {};
  const systems = Array.isArray(monitorData?.systemsRegistry) ? monitorData.systemsRegistry : [];
  const telemetryFeed = Array.isArray(monitorData?.recentVoiceTelemetry) ? monitorData.recentVoiceTelemetry : [];
  const auditLedger = Array.isArray(monitorData?.persistedActionLedger) ? monitorData.persistedActionLedger : [];

  const securityBlocksTotal =
    Number(metrics.promptInjectionsBlocked || 0) +
    Number(metrics.developerBoundariesEnforced || 0) +
    Number(metrics.crossTenantBlocked || 0);

  return (
    <div
      style={{
        background: "#ffffff",
        borderRadius: "16px",
        border: "2px solid #7f1d1d",
        padding: "1.5rem",
        color: "#1e293b",
        fontFamily: "'Palatino Linotype', Palatino, Georgia, serif",
        boxShadow: "0 10px 30px rgba(74, 4, 4, 0.08)"
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1rem",
          borderBottom: "2px solid #f1f5f9",
          paddingBottom: "1rem",
          marginBottom: "1.25rem"
        }}
      >
        <div>
          <span
            style={{
              display: "inline-block",
              background: "#4A0404",
              color: "#fef08a",
              padding: "3px 10px",
              borderRadius: "999px",
              fontSize: "0.72rem",
              fontWeight: 800,
              letterSpacing: "0.6px",
              marginBottom: "0.4rem"
            }}
          >
            OPTION A • CENTRAL UNIVERSAL AI ENGINE (DEVELOPER-ONLY MONITOR)
          </span>
          <h3
            style={{
              margin: 0,
              fontFamily: "'Times New Roman', Times, serif",
              fontWeight: 800,
              fontSize: "1.35rem",
              color: "#4A0404"
            }}
          >
            &ldquo;Hey GBS&rdquo; Central AI Intelligence Telemetry &amp; Security Audit
          </h3>
          <p style={{ margin: "0.25rem 0 0", fontSize: "0.88rem", color: "#475569" }}>
            Live accuracy, execution latency, RBAC/confidentiality boundary blocks, and multi-system adapter connections
            {lastRefreshed ? ` • Refreshed at ${lastRefreshed}` : ""}
          </p>
        </div>

        <button
          type="button"
          onClick={fetchVoiceMonitor}
          disabled={loading}
          style={{
            background: "linear-gradient(135deg, #4A0404 0%, #7f1d1d 100%)",
            color: "#ffffff",
            border: "1px solid #D4AF37",
            borderRadius: "10px",
            padding: "0.55rem 1.1rem",
            fontWeight: 800,
            cursor: loading ? "wait" : "pointer",
            fontSize: "0.86rem"
          }}
        >
          {loading ? "Refreshing..." : "🔄 Refresh Live Telemetry"}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            background: "#fef2f2",
            border: "1px solid #ef4444",
            color: "#991b1b",
            padding: "0.9rem 1.1rem",
            borderRadius: "10px",
            marginBottom: "1.1rem",
            fontWeight: 700
          }}
        >
          Live Telemetry Notice: {error}
        </div>
      )}

      {/* KPI Row */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))",
          gap: "0.9rem",
          marginBottom: "1.4rem"
        }}
      >
        {[
          {
            label: "Total Voice & AI Queries",
            value: Number(metrics.totalQueries || 0).toLocaleString(),
            sub: `Avg Latency: ${metrics.averageLatencyMs || 0}ms (Max ${metrics.maxLatencyMs || 0}ms)`,
            accent: "#4A0404"
          },
          {
            label: "Confirmed Actions Executed",
            value: `${Number(metrics.confirmationsExecuted || 0)}`,
            sub: `Pending Tokens: ${metrics.pendingConfirmationsCount || 0} • Cancelled: ${metrics.confirmationsCancelled || 0}`,
            accent: "#065f46"
          },
          {
            label: "Security & Privacy Blocks",
            value: `${securityBlocksTotal}`,
            sub: `Dev Guard: ${metrics.developerBoundariesEnforced || 0} • Injections: ${metrics.promptInjectionsBlocked || 0}`,
            accent: "#991b1b"
          },
          {
            label: "Active Sessions & Idempotency",
            value: `${Number(metrics.activeSessionsCount || 0)} Sessions`,
            sub: `Idempotent Replay Shields: ${metrics.idempotentReplays || 0}`,
            accent: "#92400e"
          }
        ].map((card) => (
          <div
            key={card.label}
            style={{
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderLeft: `4px solid ${card.accent}`,
              borderRadius: "12px",
              padding: "0.9rem 1rem"
            }}
          >
            <div style={{ fontSize: "0.78rem", color: "#475569", fontWeight: 700 }}>{card.label}</div>
            <div
              style={{
                fontSize: "1.45rem",
                fontWeight: 900,
                color: card.accent,
                fontFamily: "'Times New Roman', Times, serif",
                margin: "0.2rem 0"
              }}
            >
              {card.value}
            </div>
            <div style={{ fontSize: "0.76rem", color: "#334155" }}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Universal Multi-System Adapter Registry */}
      <div style={{ marginBottom: "1.4rem" }}>
        <h4
          style={{
            margin: "0 0 0.65rem",
            fontFamily: "'Times New Roman', Times, serif",
            fontWeight: 800,
            color: "#4A0404",
            fontSize: "1.05rem"
          }}
        >
          Connected GBS Universal System Adapter Registry (Option A)
        </h4>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem" }}>
            <thead>
              <tr style={{ background: "#4A0404", color: "#fef08a", textAlign: "left" }}>
                <th style={{ padding: "0.6rem 0.75rem" }}>System Code</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Connected Platform Name</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Adapter Version</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Connection Status</th>
              </tr>
            </thead>
            <tbody>
              {systems.map((sys) => (
                <tr key={sys.systemCode} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "0.55rem 0.75rem", fontWeight: 800, color: "#0f172a" }}>{sys.systemCode}</td>
                  <td style={{ padding: "0.55rem 0.75rem", color: "#1e293b" }}>{sys.systemName}</td>
                  <td style={{ padding: "0.55rem 0.75rem", color: "#475569" }}>v{sys.adapterVersion}</td>
                  <td style={{ padding: "0.55rem 0.75rem" }}>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "2px 8px",
                        borderRadius: "999px",
                        fontWeight: 800,
                        fontSize: "0.74rem",
                        background: sys.status === "CONNECTED_LIVE" ? "#dcfce7" : "#fef3c7",
                        color: sys.status === "CONNECTED_LIVE" ? "#166534" : "#92400e"
                      }}
                    >
                      {sys.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Audit Stream + DB Action Ledger */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem" }}>
        <div style={{ background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "12px", padding: "0.95rem" }}>
          <h4
            style={{
              margin: "0 0 0.6rem",
              fontFamily: "'Times New Roman', Times, serif",
              fontWeight: 800,
              color: "#4A0404",
              fontSize: "1rem"
            }}
          >
            Live Voice AI Audit Stream (Sanitized — Zero Raw Audio)
          </h4>
          {telemetryFeed.length === 0 ? (
            <p style={{ fontSize: "0.84rem", color: "#64748b", margin: 0 }}>
              No live voice/AI commands recorded since server boot yet.
            </p>
          ) : (
            <div style={{ maxHeight: "260px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              {telemetryFeed.map((evt) => (
                <div
                  key={evt.id}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    padding: "0.5rem 0.65rem",
                    fontSize: "0.8rem"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, color: "#0f172a" }}>
                    <span>
                      [{evt.actorRole}] {evt.intent}
                    </span>
                    <span
                      style={{
                        color:
                          evt.status === "PERMISSION_DENIED"
                            ? "#b91c1c"
                            : evt.status === "SUCCESS"
                              ? "#047857"
                              : "#b45309"
                      }}
                    >
                      {evt.status} ({evt.latencyMs}ms)
                    </span>
                  </div>
                  <div style={{ color: "#475569", marginTop: "2px" }}>
                    Auth: {evt.authDecision} • {evt.queryPreview || "Command"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "12px", padding: "0.95rem" }}>
          <h4
            style={{
              margin: "0 0 0.6rem",
              fontFamily: "'Times New Roman', Times, serif",
              fontWeight: 800,
              color: "#4A0404",
              fontSize: "1rem"
            }}
          >
            PostgreSQL Verified Action Ledger (Level 2 Executions)
          </h4>
          {auditLedger.length === 0 ? (
            <p style={{ fontSize: "0.84rem", color: "#64748b", margin: 0 }}>
              No confirmed Level 2 voice actions committed yet.
            </p>
          ) : (
            <div style={{ maxHeight: "260px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              {auditLedger.map((log) => (
                <div
                  key={log.id}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    padding: "0.5rem 0.65rem",
                    fontSize: "0.8rem"
                  }}
                >
                  <div style={{ fontWeight: 800, color: "#4A0404" }}>
                    {log.action} • Tenant #{log.tenantId || "N/A"}
                  </div>
                  <div style={{ color: "#334155", marginTop: "2px" }}>{log.details}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
