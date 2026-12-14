import React, { useEffect, useState } from 'react';
import { CloudUpload, HardDrive, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, MetricCard, SectionHeader, StatusBadge } from '../components/UiPrimitives';

interface BackupRow {
  id: string;
  backupRef: string;
  backupType: string;
  status: string;
  backupKeyRef: string;
  offsiteReplicated: boolean;
  offsiteProvider?: string | null;
  restoreVerified: boolean;
  restoreTestDurationMs?: number | null;
  createdAt: string;
}

interface DeploymentRow {
  id: string;
  releaseTag: string;
  systemCode: string;
  environment: string;
  gitCommitSha: string;
  status: string;
  preDeployBackupRef?: string | null;
  createdAt: string;
}

export function BackupsDrDeploymentsView() {
  const [posture, setPosture] = useState<{
    overallDrStatus: string;
    backupKeyConfigured: boolean;
    offsiteReplicationConfigured: boolean;
    rpoCompliant: boolean;
    rtoCompliant: boolean;
    rpoTargetMinutes: number;
    rtoTargetMinutes: number;
    counts: { totalBackups: number; verifiedBackupsCount: number; failedRestoreTestsCount: number };
  } | null>(null);
  const [backups, setBackups] = useState<BackupRow[]>([]);
  const [releases, setReleases] = useState<DeploymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'info'; code?: string; message: string } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    const [pRes, bRes, dRes] = await Promise.all([
      centralApi.get<typeof posture>('/api/v1/backups/dr-posture'),
      centralApi.get<{ backups?: BackupRow[] }>('/api/v1/backups'),
      centralApi.get<{ releases?: DeploymentRow[] }>('/api/v1/deployments')
    ]);
    if (pRes.ok && pRes.data) setPosture(pRes.data);
    if (bRes.ok && bRes.data?.backups) setBackups(bRes.data.backups);
    if (dRes.ok && dRes.data?.releases) setReleases(dRes.data.releases);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleCreateFullBackup = async () => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post('/api/v1/backups', { backupType: 'FULL', rpoTargetMinutes: 60, rtoTargetMinutes: 30 });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Encrypted backup creation failed.' });
    } else {
      setFeedback({
        tone: 'success',
        code: 'BACKUP_CREATED_UNVERIFIED',
        message: 'Encrypted AES-256-GCM snapshot created in CREATED_UNVERIFIED state. Replicate off-site and run restore verification before marking DR ready.'
      });
    }
    void loadAll();
  };

  const handleReplicate = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post(`/api/v1/backups/${id}/replicate-offsite`, {});
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Off-site replication failed.' });
    } else {
      setFeedback({ tone: 'success', code: 'OFFSITE_REPLICATED', message: 'Backup replicated to independent off-site storage and SHA-256 verified.' });
    }
    void loadAll();
  };

  const handleRestoreTest = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post<{ verifiedForProductionDr?: boolean }>(`/api/v1/backups/${id}/restore-test`, {
      verifyOffsiteCopyIfAvailable: true
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Automated restore test failed.' });
    } else {
      setFeedback({
        tone: 'success',
        code: res.data?.verifiedForProductionDr ? 'VERIFIED_SUCCESS' : 'STAGING_VERIFIED_ONLY',
        message: res.data?.verifiedForProductionDr
          ? 'Automated decrypt, SHA-256, and structural row-count restore verification PASSED (VERIFIED_SUCCESS).'
          : 'Staging artifact decrypted cleanly, but off-site replication is still required for VERIFIED_SUCCESS.'
      });
    }
    void loadAll();
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Encrypted Verified Backups, Disaster Recovery & Deployments"
        subtitle="Independent AES-256-GCM key separation, off-site replication gate, mandatory restore-test verification, RPO/RTO posture, and backup-gated production deployments."
        actions={
          <>
            <button type="button" onClick={handleCreateFullBackup} disabled={busy} className="gbs-btn-primary text-xs">
              <HardDrive className="w-4 h-4" />
              Create FULL Encrypted Backup
            </button>
            <button type="button" onClick={loadAll} disabled={loading} className="gbs-btn-secondary text-xs">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="DR Compliance Posture"
          value={posture?.overallDrStatus || 'UNKNOWN'}
          subtext={`Backup Key: ${posture?.backupKeyConfigured ? 'Configured' : 'Missing'} • Off-Site: ${posture?.offsiteReplicationConfigured ? 'Configured' : 'Missing'}`}
          accent={posture?.overallDrStatus === 'COMPLIANT' ? 'emerald' : 'crimson'}
        />
        <MetricCard
          label="Verified DR Backups"
          value={posture?.counts?.verifiedBackupsCount ?? 0}
          subtext={`Total: ${posture?.counts?.totalBackups ?? 0} • Failed Tests: ${posture?.counts?.failedRestoreTestsCount ?? 0}`}
          accent="gold"
        />
        <MetricCard
          label="RPO Compliance"
          value={posture?.rpoCompliant ? 'COMPLIANT' : 'BREACHED'}
          subtext={`Target Window: ${posture?.rpoTargetMinutes ?? 60} mins`}
          accent={posture?.rpoCompliant ? 'emerald' : 'crimson'}
        />
        <MetricCard
          label="RTO Compliance"
          value={posture?.rtoCompliant ? 'COMPLIANT' : 'UNVERIFIED'}
          subtext={`Target Recovery: ${posture?.rtoTargetMinutes ?? 30} mins`}
          accent={posture?.rtoCompliant ? 'emerald' : 'gold'}
        />
      </div>

      {/* Encrypted Backups Table */}
      <div className="gbs-card overflow-hidden">
        <div className="px-5 py-3.5 bg-gbs-ivory border-b border-stone-200">
          <h3 className="text-base font-display font-bold text-gbs-maroon">Encrypted Backup Artifacts ({backups.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-stone-200 font-display font-bold uppercase text-gbs-muted">
                <th className="py-2.5 px-4">Backup Ref / Key</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Off-Site / Restore Test</th>
                <th className="py-2.5 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-gbs-muted">
                    No encrypted backups created yet.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id} className="hover:bg-gbs-ivory/50">
                    <td className="py-2.5 px-4 font-mono">
                      <div className="font-bold text-gbs-ink">{b.backupRef}</div>
                      <div className="text-[11px] text-gbs-muted">{b.backupKeyRef}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono font-bold">{b.backupType}</td>
                    <td className="py-2.5 px-4">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="py-2.5 px-4">
                      <div>Off-Site: {b.offsiteReplicated ? b.offsiteProvider || 'YES' : 'Pending'}</div>
                      <div className="text-gbs-muted">
                        Restore Test: {b.restoreVerified ? `Passed (${b.restoreTestDurationMs ?? 0}ms)` : 'Not verified'}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        {!b.offsiteReplicated && b.status !== 'RESTORE_TEST_FAILED' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReplicate(b.id)}
                            className="gbs-btn-secondary text-xs py-1 px-2"
                          >
                            <CloudUpload className="w-3.5 h-3.5" />
                            Replicate Off-Site
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRestoreTest(b.id)}
                          className="gbs-btn-gold text-xs py-1 px-2"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Run Restore Test
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Controlled Deployment & Rollback Registry */}
      <div className="gbs-card overflow-hidden">
        <div className="px-5 py-3.5 bg-gbs-ivory border-b border-stone-200 flex items-center justify-between">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <RotateCcw className="w-4 h-4" />
            Controlled Deployment Releases & Rollback Ledger ({releases.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-stone-200 font-display font-bold uppercase text-gbs-muted">
                <th className="py-2.5 px-4">Release Tag</th>
                <th className="py-2.5 px-4">System / Env</th>
                <th className="py-2.5 px-4">Git SHA</th>
                <th className="py-2.5 px-4">Pre-Deploy Verified Backup</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Recorded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {releases.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center text-gbs-muted">
                    No deployment releases logged yet.
                  </td>
                </tr>
              ) : (
                releases.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-mono font-bold text-gbs-ink">{r.releaseTag}</td>
                    <td className="py-2.5 px-4">
                      <span className="font-mono font-bold text-gbs-maroon">{r.systemCode}</span> • {r.environment}
                    </td>
                    <td className="py-2.5 px-4 font-mono">{r.gitCommitSha}</td>
                    <td className="py-2.5 px-4 font-mono text-gbs-muted">{r.preDeployBackupRef || '—'}</td>
                    <td className="py-2.5 px-4">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="py-2.5 px-4 text-gbs-muted">{formatUtcTimestamp(r.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
