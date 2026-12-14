import React, { useEffect, useState } from 'react';
import { Ban, RefreshCw, ShieldAlert } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

interface SocIncidentRow {
  id: string;
  incidentRef: string;
  eventType: string;
  severity: string;
  riskScore: number;
  status: string;
  ipAddress: string;
  protectedAccountRef?: string | null;
  detectionReason: string;
  createdAt: string;
}

export function SocSecurityView({ globalSearch }: { globalSearch: string }) {
  const [incidents, setIncidents] = useState<SocIncidentRow[]>([]);
  const [ipBlocks, setIpBlocks] = useState<Array<{ id: string; ipAddress: string; reason: string; expiresAt: string | null; active: boolean }>>([]);
  const [lockdowns, setLockdowns] = useState<Array<{ id: string; scope: string; status: string; reason: string; createdAt: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'info'; code?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSoc = async () => {
    setLoading(true);
    const [incRes, blkRes, lckRes] = await Promise.all([
      centralApi.get<{ incidents?: SocIncidentRow[] }>('/api/v1/soc/incidents?limit=50'),
      centralApi.get<{ blocks?: typeof ipBlocks }>('/api/v1/soc/ip-blocks'),
      centralApi.get<{ lockdowns?: typeof lockdowns }>('/api/v1/soc/lockdowns')
    ]);
    if (incRes.ok && incRes.data?.incidents) setIncidents(incRes.data.incidents);
    if (blkRes.ok && blkRes.data?.blocks) setIpBlocks(blkRes.data.blocks);
    if (lckRes.ok && lckRes.data?.lockdowns) setLockdowns(lckRes.data.lockdowns);
    if (!incRes.ok) {
      setFeedback({ tone: 'error', code: incRes.code, message: incRes.message || 'Unable to load SOC feed.' });
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadSoc();
  }, []);

  const handleContain = async (incidentId: string, nextStatus: 'INVESTIGATING' | 'CONTAINED' | 'RESOLVED') => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.patch(`/api/v1/soc/incidents/${incidentId}/investigate`, {
      investigationStatus: nextStatus,
      resolutionNotes: `SOC responder marked incident ${nextStatus}.`,
      ...(nextStatus === 'CONTAINED' ? { containmentAction: 'BLOCK_IP', blockDurationMinutes: 120 } : {})
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'SOC update failed.' });
      return;
    }
    setFeedback({ tone: 'success', code: 'SOC_UPDATED', message: `Incident updated to ${nextStatus}.` });
    void loadSoc();
  };

  const handleRevokeIpBlock = async (ipBlockId: string) => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post(`/api/v1/soc/ip-blocks/${ipBlockId}/revoke`, {});
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'IP block revocation failed.' });
      return;
    }
    setFeedback({ tone: 'success', code: 'IP_BLOCK_REVOKED', message: 'Containment IP block revoked.' });
    void loadSoc();
  };

  const filtered = incidents.filter((i) => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      i.incidentRef.toLowerCase().includes(q) ||
      i.eventType.toLowerCase().includes(q) ||
      i.ipAddress.toLowerCase().includes(q) ||
      i.detectionReason.toLowerCase().includes(q)
    );
  });

  const activeLockdown = lockdowns.find((l) => l.status === 'ACTIVE');

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Intrusion Detection & Security Operations Centre (SOC)"
        subtitle="Real-time 2-attempt early alerts, configurable risk scoring, IP containment, and dual-approved emergency lockdown controls — strictly zero covert surveillance."
        actions={
          <button type="button" onClick={loadSoc} disabled={loading} className="gbs-btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh SOC Feed
          </button>
        }
      />

      {activeLockdown && (
        <FeedbackBanner
          tone="error"
          code="EMERGENCY_LOCKDOWN_ACTIVE"
          message={`Active ${activeLockdown.scope} Lockdown since ${formatUtcTimestamp(activeLockdown.createdAt)}: ${activeLockdown.reason}`}
        />
      )}

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 gbs-card overflow-hidden">
          <div className="px-5 py-3.5 bg-gbs-ivory border-b border-stone-200 flex items-center justify-between">
            <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              Active & Historical Security Incidents ({filtered.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-stone-200 text-xs font-display font-bold uppercase text-gbs-muted">
                  <th className="py-2.5 px-4">Ref / Event</th>
                  <th className="py-2.5 px-4">Severity & Risk</th>
                  <th className="py-2.5 px-4">Source IP / Reason</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Containment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-4 text-center text-gbs-muted">
                      No SOC security incidents recorded.
                    </td>
                  </tr>
                ) : (
                  filtered.map((inc) => (
                    <tr key={inc.id} className="hover:bg-gbs-ivory/50">
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-xs font-bold text-gbs-ink">{inc.incidentRef}</div>
                        <div className="font-mono text-xs text-gbs-maroon">{inc.eventType}</div>
                        <div className="text-[11px] text-gbs-muted">{formatUtcTimestamp(inc.createdAt)}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusBadge status={inc.severity} />
                        <div className="font-mono text-xs text-gbs-muted mt-1">Risk: {inc.riskScore}/100</div>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-mono font-bold text-gbs-ink">{inc.ipAddress}</div>
                        <div className="text-gbs-muted max-w-xs">{inc.detectionReason}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusBadge status={inc.status} />
                      </td>
                      <td className="py-2.5 px-4">
                        {inc.status !== 'RESOLVED' && (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleContain(inc.id, 'CONTAINED')}
                              className="gbs-btn-secondary text-xs py-1 px-2"
                            >
                              Contain
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleContain(inc.id, 'RESOLVED')}
                              className="gbs-btn-gold text-xs py-1 px-2"
                            >
                              Resolve
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-5">
          <div className="gbs-card p-5 space-y-3">
            <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
              <Ban className="w-4 h-4" />
              Active IP Containment Blocks ({ipBlocks.filter((b) => b.active).length})
            </h3>
            <p className="text-xs text-gbs-muted">
              IP blocks are enforced directly from verified incident containment actions (Contain button) to guarantee auditable incident linkage.
            </p>
            <div className="pt-2 border-t border-stone-200 space-y-2 text-xs">
              {ipBlocks.length === 0 ? (
                <div className="text-gbs-muted py-2">No active IP containment blocks.</div>
              ) : (
                ipBlocks.slice(0, 10).map((b) => (
                  <div key={b.id} className="flex justify-between items-center py-1.5 border-b border-stone-100 gap-2">
                    <div>
                      <div className="font-mono font-bold text-gbs-ink">{b.ipAddress}</div>
                      <div className="text-[11px] text-gbs-muted">{b.reason}</div>
                    </div>
                    {b.active ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRevokeIpBlock(b.id)}
                        className="gbs-btn-secondary text-[11px] py-0.5 px-2 shrink-0"
                      >
                        Revoke
                      </button>
                    ) : (
                      <StatusBadge status="EXPIRED" />
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
