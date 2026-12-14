import React, { useEffect, useState } from 'react';
import { Award, CreditCard, RefreshCw, ShieldCheck } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

interface PlanRow {
  id: string;
  planCode: string;
  displayName: string;
  productCategory: string;
  institutionSubtype?: string | null;
  pricingModel: string;
  defaultCurrency: string;
  versions?: Array<{ versionNumber: number; unitPrice: string; baseFixedFee: string; currencyCode: string; isActive: boolean }>;
}

interface LicenseRow {
  id: string;
  licenseUid: string;
  licenseSerial: string;
  officialOrgName: string;
  tierCode: string;
  status: string;
  expiresAt: string;
  signingKeyId: string;
}

interface BrandingRow {
  id: string;
  submissionRef: string;
  proposedInstitutionName: string;
  gbsAttributionText: string;
  gbsAttributionLocked: boolean;
  status: string;
  createdAt: string;
}

export function BillingLicensingView() {
  const [tab, setTab] = useState<'PRICING' | 'LICENSES' | 'BRANDING'>('PRICING');
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [licenses, setLicenses] = useState<LicenseRow[]>([]);
  const [branding, setBranding] = useState<BrandingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'info'; code?: string; message: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    const [pRes, lRes, bRes] = await Promise.all([
      centralApi.get<{ plans?: PlanRow[] }>('/api/v1/billing/plans'),
      centralApi.get<{ licenses?: LicenseRow[] }>('/api/v1/licensing/licenses'),
      centralApi.get<{ submissions?: BrandingRow[] }>('/api/v1/licensing/branding/submissions')
    ]);
    if (pRes.ok && pRes.data?.plans) setPlans(pRes.data.plans);
    if (lRes.ok && lRes.data?.licenses) setLicenses(lRes.data.licenses);
    if (bRes.ok && bRes.data?.submissions) setBranding(bRes.data.submissions);
    setLoading(false);
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleBrandingDecision = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    setFeedback(null);
    const res = await centralApi.post(`/api/v1/licensing/branding/submissions/${id}/review`, {
      decision,
      reviewNotes: `Developer branding compliance review: ${decision}`
    });
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Branding review failed.' });
      return;
    }
    setFeedback({ tone: 'success', code: 'BRANDING_DECIDED', message: `Branding submission marked ${decision}.` });
    void loadData();
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Global Pricing, Verified Payments, Ed25519 Licensing & Branding"
        subtitle="Multi-product pricing (preserving School JHS GH₵5 / SHS GH₵10 / University GH₵20 baseline), cryptographic Ed25519 licenses, and attribution-locked tenant branding."
        actions={
          <button type="button" onClick={loadData} disabled={loading} className="gbs-btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['PRICING', `Multi-Product Pricing Plans (${plans.length})`],
            ['LICENSES', `Signed Ed25519 Licenses (${licenses.length})`],
            ['BRANDING', `Tenant Branding Queue (${branding.length})`]
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={tab === k ? 'gbs-btn-primary text-xs' : 'gbs-btn-secondary text-xs'}
          >
            {lbl}
          </button>
        ))}
      </div>

      {tab === 'PRICING' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {plans.length === 0 ? (
            <div className="gbs-card p-6 text-sm text-gbs-muted col-span-full">No pricing plans returned for your role scope.</div>
          ) : (
            plans.map((p) => {
              const activeVer = p.versions?.find((v) => v.isActive) || p.versions?.[0];
              return (
                <div key={p.id} className="gbs-card p-5 space-y-2 border-t-4 border-t-gbs-gold">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-xs font-bold text-gbs-maroon">{p.planCode}</div>
                      <h3 className="text-base font-display font-bold text-gbs-ink">{p.displayName}</h3>
                    </div>
                    <CreditCard className="w-5 h-5 text-gbs-gold shrink-0" />
                  </div>
                  <div className="text-xs text-gbs-muted">
                    Sector: <strong>{p.productCategory}</strong> • Model: <span className="font-mono">{p.pricingModel}</span>
                  </div>
                  <div className="pt-2 border-t border-stone-100 flex items-baseline justify-between">
                    <span className="text-xl font-display font-bold text-gbs-maroon">
                      {activeVer ? `${activeVer.currencyCode} ${Number(activeVer.unitPrice).toFixed(2)}` : p.defaultCurrency}
                    </span>
                    <span className="text-xs font-mono text-gbs-muted">
                      {activeVer ? `v${activeVer.versionNumber} • Base: ${activeVer.baseFixedFee}` : 'Configurable'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'LICENSES' && (
        <div className="gbs-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-gbs-ivory border-b border-stone-200 text-xs font-display font-bold uppercase text-gbs-muted">
                  <th className="py-3 px-4">License UID / Serial</th>
                  <th className="py-3 px-4">Institution</th>
                  <th className="py-3 px-4">Tier & Key ID</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Expires At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {licenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-4 text-center text-gbs-muted">
                      No Ed25519 tenant licenses issued yet.
                    </td>
                  </tr>
                ) : (
                  licenses.map((lic) => (
                    <tr key={lic.id} className="hover:bg-gbs-ivory/50">
                      <td className="py-3 px-4 font-mono text-xs">
                        <div className="font-bold text-gbs-ink flex items-center gap-1.5">
                          <Award className="w-4 h-4 text-gbs-gold" />
                          {lic.licenseUid}
                        </div>
                        <div className="text-gbs-muted">{lic.licenseSerial}</div>
                      </td>
                      <td className="py-3 px-4 font-display font-bold text-gbs-ink">{lic.officialOrgName}</td>
                      <td className="py-3 px-4 font-mono text-xs">
                        <div>{lic.tierCode}</div>
                        <div className="text-gbs-muted">{lic.signingKeyId}</div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={lic.status} />
                      </td>
                      <td className="py-3 px-4 text-xs text-gbs-muted">{formatUtcTimestamp(lic.expiresAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'BRANDING' && (
        <div className="space-y-3">
          {branding.length === 0 ? (
            <div className="gbs-card p-6 text-sm text-gbs-muted">No tenant branding submissions awaiting review.</div>
          ) : (
            branding.map((b) => (
              <div key={b.id} className="gbs-card p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-gbs-maroon">{b.submissionRef}</span>
                    <StatusBadge status={b.status} />
                  </div>
                  <div className="font-display font-bold text-gbs-ink mt-1">{b.proposedInstitutionName}</div>
                  <div className="text-xs text-emerald-900 flex items-center gap-1 mt-0.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                    Attribution Lock: {b.gbsAttributionText} ({b.gbsAttributionLocked ? 'DB-LOCKED' : 'INVALID'})
                  </div>
                </div>
                {b.status === 'PENDING_REVIEW' && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => handleBrandingDecision(b.id, 'APPROVED')} className="gbs-btn-gold text-xs">
                      Approve Branding
                    </button>
                    <button type="button" onClick={() => handleBrandingDecision(b.id, 'REJECTED')} className="gbs-btn-danger text-xs">
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
