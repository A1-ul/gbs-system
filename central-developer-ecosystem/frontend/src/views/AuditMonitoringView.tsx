import React, { useEffect, useState } from 'react';
import { Activity, Download, RefreshCw, ShieldCheck } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

interface AuditRow {
  id: string;
  seq: string;
  actorType: string;
  actorIdentity: string;
  operation: string;
  result: string;
  entryHash: string;
  createdAt: string;
}

interface SystemHealthRow {
  systemId: string;
  systemCode: string;
  displayName: string;
  overallStatus: string;
  lastCheckedAt?: string | null;
  latestCheck?: { responseTimeMs?: number | null } | null;
}

export function AuditMonitoringView({ globalSearch }: { globalSearch: string }) {
  const [entries, setEntries] = useState<AuditRow[]>([]);
  const [chainResult, setChainResult] = useState<{ valid: boolean; totalEntries: number; headHash?: string; reason?: string } | null>(null);
  const [systems, setSystems] = useState<SystemHealthRow[]>([]);
  const [controlPlaneHealth, setControlPlaneHealth] = useState<{ overallStatus: string; responseTimeMs: number; memoryPct: number; databaseStatus: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'info'; code?: string; message: string } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    const [audRes, monRes] = await Promise.all([
      centralApi.get<{ entries?: AuditRow[] }>('/api/v1/audit?limit=40'),
      centralApi.get<{
        controlPlane?: typeof controlPlaneHealth;
        registeredSystems?: SystemHealthRow[];
      }>('/api/v1/monitoring/overview')
    ]);
    if (audRes.ok && audRes.data?.entries) setEntries(audRes.data.entries);
    if (monRes.ok && monRes.data) {
      setControlPlaneHealth(monRes.data.controlPlane || null);
      setSystems(monRes.data.registeredSystems || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleVerifyChain = async () => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.get<{ valid: boolean; totalEntries: number; headHash?: string; reason?: string }>('/api/v1/audit/verify-chain');
    setBusy(false);
    if (res.data) {
      setChainResult(res.data);
      setFeedback({
        tone: res.data.valid ? 'success' : 'error',
        code: res.data.valid ? 'AUDIT_CHAIN_VERIFIED' : 'AUDIT_CHAIN_TAMPERED',
        message: res.data.valid
          ? `Cryptographic SHA-256 chain verified intact across ${res.data.totalEntries} append-only records.`
          : res.data.reason || 'Audit chain verification detected tampering!'
      });
    } else {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Audit verification failed.' });
    }
  };

  const handleExport = async (format: 'JSON' | 'CSV') => {
    const res = await centralApi.get<{ content?: string; entries?: unknown[]; filename?: string }>(
      `/api/v1/audit/export?format=${format}&limit=500`
    );
    if (!res.ok || !res.data) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Export failed.' });
      return;
    }
    const text =
      format === 'CSV'
        ? String(res.data.content || '')
        : JSON.stringify(res.data, null, 2);
    const blob = new Blob([text], { type: format === 'CSV' ? 'text/csv;charset=utf-8' : 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gbs-immutable-audit.${format.toLowerCase()}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleProbeSystem = async (systemId: string, systemCode: string) => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post(`/api/v1/monitoring/systems/${systemId}/probe`, {});
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || `Probe failed for ${systemCode}.` });
    } else {
      setFeedback({ tone: 'success', code: 'HEALTH_PROBED', message: `Live SSRF-safe health probe completed for '${systemCode}'.` });
    }
    void loadAll();
  };

  const filteredAudit = entries.filter((e) => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return true;
    return e.operation.toLowerCase().includes(q) || e.actorIdentity.toLowerCase().includes(q) || e.entryHash.includes(q);
  });

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Immutable Hash-Chained Audit Ledger & Live Health Monitoring"
        subtitle="PostgreSQL trigger-protected append-only SHA-256 ledger + live SSRF-safe active health probing with zero fabricated green statuses."
        actions={
          <>
            <button type="button" onClick={handleVerifyChain} disabled={busy} className="gbs-btn-gold text-xs">
              <ShieldCheck className="w-4 h-4" />
              Verify SHA-256 Chain
            </button>
            <button type="button" onClick={() => handleExport('CSV')} className="gbs-btn-secondary text-xs">
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button type="button" onClick={() => handleExport('JSON')} className="gbs-btn-secondary text-xs">
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
            <button type="button" onClick={loadAll} disabled={loading} className="gbs-btn-secondary text-xs">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      {/* Live Health Panel */}
      <div className="gbs-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <Activity className="w-4 h-4" />
            Live Infrastructure & Registered Product Health
          </h3>
          {controlPlaneHealth && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-gbs-muted">Control Plane:</span>
              <StatusBadge status={controlPlaneHealth.overallStatus} />
              <span className="font-mono text-gbs-muted">
                DB: {controlPlaneHealth.databaseStatus} • {controlPlaneHealth.responseTimeMs}ms • Mem {controlPlaneHealth.memoryPct}%
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {systems.length === 0 ? (
            <p className="text-sm text-gbs-muted col-span-full">No registered GBS products to monitor yet.</p>
          ) : (
            systems.map((s) => (
              <div key={s.systemId} className="rounded-xl border border-stone-200 bg-gbs-ivory p-3.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-xs font-bold text-gbs-maroon">{s.systemCode}</div>
                  <div className="text-sm font-display font-bold text-gbs-ink">{s.displayName}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <StatusBadge status={s.overallStatus} />
                    {s.latestCheck?.responseTimeMs != null && (
                      <span className="font-mono text-xs text-gbs-muted">{s.latestCheck.responseTimeMs}ms</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleProbeSystem(s.systemId, s.systemCode)}
                  className="gbs-btn-secondary text-xs py-1 px-2.5 shrink-0"
                >
                  Probe Live
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Append-Only Audit Table */}
      <div className="gbs-card overflow-hidden">
        <div className="px-5 py-3.5 bg-gbs-ivory border-b border-stone-200 flex items-center justify-between">
          <h3 className="text-base font-display font-bold text-gbs-maroon">
            Append-Only Audit Trail ({filteredAudit.length})
          </h3>
          {chainResult && <StatusBadge status={chainResult.valid ? 'VALID' : 'FAILED'} />}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-stone-200 font-display font-bold uppercase text-gbs-muted">
                <th className="py-2.5 px-4">Seq</th>
                <th className="py-2.5 px-4">Operation</th>
                <th className="py-2.5 px-4">Actor</th>
                <th className="py-2.5 px-4">Result</th>
                <th className="py-2.5 px-4">SHA-256 Digest</th>
                <th className="py-2.5 px-4">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredAudit.map((row) => (
                <tr key={row.id} className="hover:bg-gbs-ivory/50">
                  <td className="py-2.5 px-4 font-mono text-gbs-muted">#{row.seq}</td>
                  <td className="py-2.5 px-4 font-mono font-bold text-gbs-ink">{row.operation}</td>
                  <td className="py-2.5 px-4">{row.actorIdentity}</td>
                  <td className="py-2.5 px-4">
                    <StatusBadge status={row.result} />
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-gbs-muted">{row.entryHash.slice(0, 18)}…</td>
                  <td className="py-2.5 px-4 text-gbs-muted">{formatUtcTimestamp(row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
