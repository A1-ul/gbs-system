import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Lock, RefreshCw, Users, XCircle } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

interface ApprovalRow {
  id: string;
  actionType: string;
  targetEntityType: string;
  targetEntityId: string;
  justification: string;
  status: string;
  requester?: { email: string; fullName: string; role: string };
  approver?: { email: string; fullName: string; role: string } | null;
  createdAt: string;
}

interface SecretRow {
  id: string;
  secretKey: string;
  scope: string;
  version: number;
  maskedValue: string;
  status: string;
  updatedAt: string;
}

export function GovernanceVaultView() {
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [secrets, setSecrets] = useState<SecretRow[]>([]);
  const [rbacMatrix, setRbacMatrix] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'info'; code?: string; message: string } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    const [aRes, sRes, mRes] = await Promise.all([
      centralApi.get<{ approvals?: ApprovalRow[] }>('/api/v1/governance/approvals'),
      centralApi.get<{ secrets?: SecretRow[] }>('/api/v1/governance/secrets'),
      centralApi.get<{ matrix?: Record<string, string[]> }>('/api/v1/governance/rbac-matrix')
    ]);
    if (aRes.ok && aRes.data?.approvals) setApprovals(aRes.data.approvals);
    if (sRes.ok && sRes.data?.secrets) setSecrets(sRes.data.secrets);
    if (mRes.ok && mRes.data?.matrix) setRbacMatrix(mRes.data.matrix);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleDecideApproval = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post(`/api/v1/governance/approvals/${id}/decide`, {
      decision,
      decisionNotes: `Governance review decision: ${decision}`
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Dual-approval decision failed.' });
      return;
    }
    setFeedback({ tone: 'success', code: `APPROVAL_${decision}`, message: `Dual-approval request marked ${decision}.` });
    void loadAll();
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Governance, 5-Role Least-Privilege RBAC & Managed Secrets Vault"
        subtitle="Enforces requesterId ≠ approverId dual approval at PostgreSQL CHECK constraint level and AES-256-GCM at-rest secret vaulting with zero plaintext exposure."
        actions={
          <button type="button" onClick={loadAll} disabled={loading} className="gbs-btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh Governance State
          </button>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Dual-Approval Queue */}
        <div className="gbs-card p-5 space-y-3">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <Users className="w-4 h-4" />
            Dual-Approval Governance Queue ({approvals.length})
          </h3>
          {approvals.length === 0 ? (
            <p className="text-sm text-gbs-muted">No dual-approval requests recorded.</p>
          ) : (
            <div className="space-y-3">
              {approvals.slice(0, 12).map((a) => (
                <div key={a.id} className="rounded-xl border border-stone-200 bg-gbs-ivory p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-gbs-maroon">{a.actionType}</span>
                    <StatusBadge status={a.status} />
                  </div>
                  <div className="text-xs text-gbs-ink">{a.justification}</div>
                  <div className="text-[11px] font-mono text-gbs-muted">
                    Target: {a.targetEntityType} ({a.targetEntityId.slice(0, 14)}…) • Requested by: {a.requester?.email || 'Developer'}
                  </div>
                  {a.status === 'PENDING' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecideApproval(a.id, 'APPROVED')}
                        className="gbs-btn-gold text-xs py-1 px-2.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecideApproval(a.id, 'REJECTED')}
                        className="gbs-btn-danger text-xs py-1 px-2.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Managed Secrets Vault Metadata */}
        <div className="gbs-card p-5 space-y-3">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <Lock className="w-4 h-4" />
            AES-256-GCM Managed Secrets Vault ({secrets.length} masked entries)
          </h3>
          {secrets.length === 0 ? (
            <p className="text-sm text-gbs-muted">No secrets stored in the vault yet.</p>
          ) : (
            <div className="space-y-2">
              {secrets.map((s) => (
                <div key={s.id} className="rounded-lg border border-stone-200 bg-gbs-ivory p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-bold text-gbs-ink flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-gbs-gold" />
                      {s.secretKey} <span className="text-gbs-maroon">(v{s.version})</span>
                    </div>
                    <div className="font-mono text-[11px] text-gbs-muted">
                      Scope: {s.scope} • {s.maskedValue} • Updated: {formatUtcTimestamp(s.updatedAt)}
                    </div>
                  </div>
                  <StatusBadge status={s.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 5-Role Least-Privilege Matrix */}
      <div className="gbs-card p-5 space-y-3">
        <h3 className="text-base font-display font-bold text-gbs-maroon">5-Role Least-Privilege RBAC Policy Matrix</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {Object.entries(rbacMatrix).map(([role, perms]) => (
            <div key={role} className="rounded-xl border border-stone-200 bg-gbs-ivory p-3 space-y-2">
              <div className="font-mono text-xs font-bold text-gbs-maroon border-b border-stone-200 pb-1.5">{role}</div>
              <div className="flex flex-wrap gap-1">
                {perms.map((p) => (
                  <span key={p} className="text-[10px] font-mono bg-white border border-stone-200 rounded px-1.5 py-0.5 text-gbs-ink">
                    {p}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
