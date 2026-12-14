import React, { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, MetricCard, SectionHeader, StatusBadge } from '../components/UiPrimitives';

interface OverviewSnapshot {
  health: { service?: string; phase?: number; database?: string } | null;
  monitoring: {
    controlPlane?: { overallStatus: string; responseTimeMs: number; memoryPct: number; databaseStatus: string };
    registeredSystems?: Array<{
      systemId: string;
      systemCode: string;
      displayName: string;
      overallStatus: string;
      latestCheck?: { responseTimeMs?: number | null } | null;
    }>;
    activeOperationalIncidents?: unknown[];
  } | null;
  drPosture: {
    overallDrStatus?: string;
    rpoCompliant?: boolean;
    rtoCompliant?: boolean;
    counts?: { totalBackups: number; verifiedBackupsCount: number; failedRestoreTestsCount: number };
  } | null;
  auditChain: { valid: boolean; totalEntries: number; headSeq?: string; headHash?: string } | null;
  tenantsTotal: number;
  openSocCount: number;
  recentAudit: Array<{
    id: string;
    seq: string;
    operation: string;
    actorIdentity: string;
    result: string;
    createdAt: string;
  }>;
}

export function ExecutiveOverviewView({
  onNavigate
}: {
  onNavigate: (viewId: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [snap, setSnap] = useState<OverviewSnapshot>({
    health: null,
    monitoring: null,
    drPosture: null,
    auditChain: null,
    tenantsTotal: 0,
    openSocCount: 0,
    recentAudit: []
  });

  const loadOverview = async () => {
    setLoading(true);
    setError(null);
    const [healthRes, monRes, drRes, chainRes, tenantsRes, socRes, auditListRes] = await Promise.all([
      centralApi.get<{ service: string; phase: number; database: string }>('/api/v1/health'),
      centralApi.get<OverviewSnapshot['monitoring']>('/api/v1/monitoring/overview'),
      centralApi.get<OverviewSnapshot['drPosture']>('/api/v1/backups/dr-posture'),
      centralApi.get<OverviewSnapshot['auditChain']>('/api/v1/audit/verify-chain'),
      centralApi.get<{ pagination?: { total: number }; tenants?: unknown[] }>('/api/v1/tenants?limit=1'),
      centralApi.get<{ incidents?: Array<{ status: string }> }>('/api/v1/soc/incidents?status=OPEN'),
      centralApi.get<{ entries?: OverviewSnapshot['recentAudit'] }>('/api/v1/audit?limit=8')
    ]);

    if (!healthRes.ok) {
      setError(healthRes.message || 'Failed to probe Control Plane health.');
    }

    setSnap({
      health: healthRes.ok ? healthRes.data || null : null,
      monitoring: monRes.ok ? monRes.data || null : null,
      drPosture: drRes.ok ? drRes.data || null : null,
      auditChain: chainRes.ok ? chainRes.data || null : null,
      tenantsTotal: tenantsRes.ok
        ? tenantsRes.data?.pagination?.total ?? tenantsRes.data?.tenants?.length ?? 0
        : 0,
      openSocCount: socRes.ok ? socRes.data?.incidents?.length ?? 0 : 0,
      recentAudit: auditListRes.ok ? auditListRes.data?.entries ?? [] : []
    });
    setLoading(false);
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const regList = snap.monitoring?.registeredSystems || [];
  const totalSys = regList.length;
  const healthyCount = regList.filter((s) => s.overallStatus === 'HEALTHY').length;
  const degradedCount = regList.filter((s) => s.overallStatus === 'DEGRADED').length;
  const unhealthyCount = regList.filter((s) => s.overallStatus === 'UNHEALTHY').length;
  const unknownCount = regList.filter((s) => !['HEALTHY', 'DEGRADED', 'UNHEALTHY'].includes(s.overallStatus)).length;
  const openOpsCount = snap.monitoring?.activeOperationalIncidents?.length ?? 0;

  const barSegments = [
    { label: 'Healthy', count: healthyCount, color: '#047857' },
    { label: 'Degraded', count: degradedCount, color: '#D97706' },
    { label: 'Unhealthy', count: unhealthyCount, color: '#B91C1C' },
    { label: 'Unknown', count: unknownCount, color: '#78716C' }
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Executive Ecosystem Overview"
        subtitle="Real-time governance telemetry across all registered GBS products, tenants, SOC security events, DR backups, and hash-chained audits."
        actions={
          <button type="button" onClick={loadOverview} disabled={loading} className="gbs-btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh Live Telemetry
          </button>
        }
      />

      {error && <FeedbackBanner tone="error" code="TELEMETRY_ERROR" message={error} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Registered GBS Products"
          value={totalSys}
          subtext={`Healthy: ${healthyCount} • Unknown: ${unknownCount}`}
          accent="maroon"
          icon={<Server className="w-5 h-5" />}
        />
        <MetricCard
          label="Global Registered Tenants"
          value={snap.tenantsTotal}
          subtext="Across Schools, Hospitals, Exams, Loans & Police"
          accent="gold"
          icon={<Building2 className="w-5 h-5" />}
        />
        <MetricCard
          label="Open SOC Incidents"
          value={snap.openSocCount}
          subtext={`Operational Incidents: ${openOpsCount}`}
          accent={snap.openSocCount > 0 ? 'crimson' : 'emerald'}
          icon={<ShieldAlert className="w-5 h-5" />}
        />
        <MetricCard
          label="Verified DR Backups"
          value={snap.drPosture?.counts?.verifiedBackupsCount ?? 0}
          subtext={`DR Posture: ${snap.drPosture?.overallDrStatus || 'UNKNOWN'}`}
          accent={snap.drPosture?.overallDrStatus === 'COMPLIANT' ? 'emerald' : 'gold'}
          icon={<HardDrive className="w-5 h-5" />}
        />
      </div>

      {/* Live Health & Hash-Chain Integrity Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 gbs-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-display font-bold text-gbs-maroon flex items-center gap-2">
              <Activity className="w-5 h-5" />
              Live Product Health Distribution
            </h3>
            <StatusBadge status={snap.monitoring?.controlPlane?.overallStatus || 'UNKNOWN'} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            {barSegments.map((seg) => (
              <div key={seg.label} className="rounded-lg border border-stone-200 bg-gbs-ivory p-3">
                <div className="text-xs font-display font-bold uppercase text-gbs-muted">{seg.label}</div>
                <div className="text-xl font-display font-bold mt-1" style={{ color: seg.color }}>
                  {seg.count}
                </div>
              </div>
            ))}
          </div>

          <svg viewBox="0 0 600 26" className="w-full h-6 rounded-lg overflow-hidden bg-stone-200" aria-label="Product health status distribution chart">
            {totalSys === 0 ? (
              <rect x="0" y="0" width="600" height="26" fill="#A8A29E" />
            ) : (
              (() => {
                let x = 0;
                return barSegments.map((seg) => {
                  const w = (seg.count / totalSys) * 600;
                  const rect = <rect key={seg.label} x={x} y="0" width={w} height="26" fill={seg.color} />;
                  x += w;
                  return rect;
                });
              })()
            )}
          </svg>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gbs-muted pt-1">
            <span className="flex items-center gap-1.5">
              <Database className="w-4 h-4 text-gbs-maroon" />
              Control Plane DB: <strong className="text-gbs-ink">{snap.health?.database || 'PROBING'}</strong>
            </span>
            <span>
              Probe Latency:{' '}
              <strong className="text-gbs-ink">{snap.monitoring?.controlPlane?.responseTimeMs ?? '—'} ms</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('audit-monitoring')}
              className="text-gbs-maroon font-display font-bold underline underline-offset-2"
            >
              Open Live Monitoring Console
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 gbs-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-display font-bold text-gbs-maroon flex items-center gap-2">
              <ShieldCheck className="w-5 h-5" />
              Cryptographic Audit Ledger
            </h3>
            <StatusBadge status={snap.auditChain?.valid ? 'VALID' : 'UNKNOWN'} />
          </div>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between py-1.5 border-b border-stone-100">
              <span className="text-gbs-muted">Total Immutable Entries</span>
              <span className="font-mono font-bold text-gbs-ink">{snap.auditChain?.totalEntries ?? 0}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-stone-100">
              <span className="text-gbs-muted">Chain Head Sequence</span>
              <span className="font-mono font-bold text-gbs-ink">#{snap.auditChain?.headSeq ?? '0'}</span>
            </div>
            <div className="py-1.5">
              <div className="text-xs font-display font-bold uppercase text-gbs-muted">Head SHA-256 Digest</div>
              <div className="font-mono text-xs text-gbs-ink break-all bg-gbs-ivory p-2 rounded border border-stone-200 mt-1">
                {snap.auditChain?.headHash || '0000000000000000000000000000000000000000000000000000000000000000'}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onNavigate('commands')} className="gbs-btn-primary text-xs">
              Command Orchestration
            </button>
            <button type="button" onClick={() => onNavigate('backups-dr')} className="gbs-btn-secondary text-xs">
              Backups & DR Posture
            </button>
          </div>
        </div>
      </div>

      {/* Recent Immutable Activity Timeline */}
      <div className="gbs-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-display font-bold text-gbs-maroon">Recent Hash-Chained Activity Timeline</h3>
          <button
            type="button"
            onClick={() => onNavigate('audit-monitoring')}
            className="text-xs font-display font-bold text-gbs-maroon underline underline-offset-2"
          >
            View Full Ledger
          </button>
        </div>

        {snap.recentAudit.length === 0 ? (
          <p className="text-sm text-gbs-muted py-4">No immutable audit records recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-stone-200 text-xs font-display font-bold uppercase text-gbs-muted">
                  <th className="py-2 pr-3">Seq</th>
                  <th className="py-2 pr-3">Operation</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Result</th>
                  <th className="py-2">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {snap.recentAudit.map((row) => (
                  <tr key={row.id} className="hover:bg-gbs-ivory/60">
                    <td className="py-2 pr-3 font-mono text-xs text-gbs-muted">#{row.seq}</td>
                    <td className="py-2 pr-3 font-mono text-xs font-bold text-gbs-ink">{row.operation}</td>
                    <td className="py-2 pr-3 text-xs text-gbs-ink">{row.actorIdentity}</td>
                    <td className="py-2 pr-3">
                      <StatusBadge status={row.result} />
                    </td>
                    <td className="py-2 text-xs text-gbs-muted">{formatUtcTimestamp(row.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
