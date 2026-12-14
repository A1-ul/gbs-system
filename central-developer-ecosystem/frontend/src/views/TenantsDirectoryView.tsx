import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { ConfirmDialog, FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

interface TenantRow {
  id: string;
  tenantUid: string;
  tenantCode: string;
  officialName: string;
  sectorSubtype?: string | null;
  countryCode: string;
  city: string;
  lifecycleStatus: string;
  defaultCurrency: string;
  adminContactEmail: string;
  studentOrUserCount: number;
  system?: { systemCode: string; displayName: string };
  createdAt: string;
}

interface OnboardingAppRow {
  id: string;
  applicationRef: string;
  officialName: string;
  reviewStatus: string;
  tenantId: string;
  createdAt: string;
}

export function TenantsDirectoryView({ globalSearch }: { globalSearch: string }) {
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [appsByTenantId, setAppsByTenantId] = useState<Record<string, OnboardingAppRow>>({});
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'info'; code?: string; message: string } | null>(null);

  const [reviewTarget, setReviewTarget] = useState<{ tenant: TenantRow; applicationId: string; decision: 'APPROVE' | 'REJECT' | 'REQUEST_CORRECTIONS' } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const loadTenants = async () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (statusFilter) params.set('lifecycleStatus', statusFilter);
    if (globalSearch.trim()) params.set('q', globalSearch.trim());
    const [res, appRes] = await Promise.all([
      centralApi.get<{
        tenants?: TenantRow[];
        pagination?: { totalPages: number };
      }>(`/api/v1/tenants?${params.toString()}`),
      centralApi.get<{ applications?: OnboardingAppRow[] }>('/api/v1/tenants/onboarding/applications?limit=100')
    ]);
    if (res.ok && res.data) {
      setTenants(res.data.tenants || []);
      setTotalPages(res.data.pagination?.totalPages || 1);
    } else if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Unable to fetch global tenant directory.' });
    }
    if (appRes.ok && appRes.data?.applications) {
      const idx: Record<string, OnboardingAppRow> = {};
      for (const a of appRes.data.applications) {
        idx[a.tenantId] = a;
      }
      setAppsByTenantId(idx);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadTenants();
  }, [page, statusFilter, globalSearch]);

  const executeReviewDecision = async () => {
    if (!reviewTarget) return;
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post(`/api/v1/tenants/onboarding/applications/${reviewTarget.applicationId}/review`, {
      decision: reviewTarget.decision,
      reviewNotes: reviewNotes.trim() || `Developer onboarding decision: ${reviewTarget.decision}`
    });
    setBusy(false);
    setReviewTarget(null);
    setReviewNotes('');
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Onboarding review action failed.' });
      return;
    }
    setFeedback({
      tone: 'success',
      code: 'TENANT_REVIEW_RECORDED',
      message: `Tenant '${reviewTarget.tenant.officialName}' updated cleanly with decision ${reviewTarget.decision}.`
    });
    void loadTenants();
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Global Multi-Product Tenant Directory & Onboarding Queue"
        subtitle="Authoritative registry of institutions across Schools, Hospitals, Examinations, Loans, Police, and Real Estate — strictly enforcing PENDING_APPROVAL gates."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              className="gbs-input w-auto"
              aria-label="Filter tenants by lifecycle status"
            >
              <option value="">All Lifecycle States</option>
              {[
                'PENDING_APPROVAL',
                'APPROVED_AWAITING_PAYMENT',
                'ACTIVE',
                'LOCKED',
                'SUSPENDED',
                'EXPIRED',
                'REJECTED',
                'DELETION_PENDING'
              ].map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <button type="button" onClick={loadTenants} disabled={loading} className="gbs-btn-secondary">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      <div className="gbs-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-gbs-ivory border-b border-stone-200 text-xs font-display font-bold uppercase text-gbs-muted">
                <th className="py-3 px-4">Institution / Tenant UID</th>
                <th className="py-3 px-4">GBS Product</th>
                <th className="py-3 px-4">Location & Currency</th>
                <th className="py-3 px-4">Population</th>
                <th className="py-3 px-4">Status Indicator</th>
                <th className="py-3 px-4">Onboarding Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {tenants.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-gbs-muted">
                    No tenants found for the active filter criteria.
                  </td>
                </tr>
              ) : (
                tenants.map((t) => (
                  <tr key={t.id} className="hover:bg-gbs-ivory/50">
                    <td className="py-3 px-4">
                      <div className="font-display font-bold text-gbs-ink flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-gbs-maroon shrink-0" />
                        {t.officialName}
                      </div>
                      <div className="font-mono text-xs text-gbs-muted">
                        {t.tenantUid} • Code: {t.tenantCode}
                      </div>
                      <div className="text-xs text-gbs-muted">{t.adminContactEmail}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono text-xs font-bold text-gbs-maroon">{t.system?.systemCode || 'GBS'}</div>
                      <div className="text-xs text-gbs-muted">{t.sectorSubtype || 'Standard'}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-gbs-ink">
                      <div>
                        {t.city}, {t.countryCode}
                      </div>
                      <div className="font-mono text-gbs-muted">Currency: {t.defaultCurrency}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-bold text-gbs-ink">
                      {t.studentOrUserCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={t.lifecycleStatus} />
                      <div className="text-[11px] text-gbs-muted mt-1">{formatUtcTimestamp(t.createdAt)}</div>
                    </td>
                    <td className="py-3 px-4">
                      {t.lifecycleStatus === 'PENDING_APPROVAL' && appsByTenantId[t.id] ? (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReviewTarget({ tenant: t, applicationId: appsByTenantId[t.id].id, decision: 'APPROVE' })}
                            className="gbs-btn-gold text-xs px-2.5 py-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewTarget({ tenant: t, applicationId: appsByTenantId[t.id].id, decision: 'REJECT' })}
                            className="gbs-btn-danger text-xs px-2.5 py-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-gbs-muted">Manage via Command Center</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between px-4 py-3 bg-gbs-ivory border-t border-stone-200 text-xs">
          <span className="text-gbs-muted">
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="gbs-btn-secondary text-xs py-1"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="gbs-btn-secondary text-xs py-1"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(reviewTarget)}
        title={`Confirm Onboarding Decision: ${reviewTarget?.decision || ''}`}
        description={`Confirming ${reviewTarget?.decision} for '${reviewTarget?.tenant.officialName}' (${reviewTarget?.tenant.tenantUid}). Every onboarding decision is permanently audited.`}
        danger={reviewTarget?.decision === 'REJECT'}
        confirmLabel={`Confirm ${reviewTarget?.decision || ''}`}
        busy={busy}
        onCancel={() => {
          setReviewTarget(null);
          setReviewNotes('');
        }}
        onConfirm={executeReviewDecision}
      >
        <div>
          <label className="gbs-label">Developer Review Notes</label>
          <textarea
            rows={3}
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            placeholder="Record verification rationale..."
            className="gbs-input"
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
