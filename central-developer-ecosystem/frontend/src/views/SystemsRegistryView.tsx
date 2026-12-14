import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, RefreshCw, Server, Shield } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

interface RegisteredSystemRow {
  id: string;
  systemCode: string;
  displayName: string;
  productCategory: string;
  apiVersion: string;
  baseUrl: string;
  healthEndpoint: string;
  commandEndpoint: string;
  verificationStatus: string;
  supportedCommands: string[];
  createdAt: string;
}

export function SystemsRegistryView({ globalSearch }: { globalSearch: string }) {
  const [systems, setSystems] = useState<RegisteredSystemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showRegister, setShowRegister] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'info'; code?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    systemCode: '',
    displayName: '',
    productCategory: 'SCHOOL',
    apiVersion: '1.0.0',
    baseUrl: '',
    healthEndpoint: '',
    commandEndpoint: '',
    description: ''
  });

  const loadSystems = async () => {
    setLoading(true);
    const res = await centralApi.get<{ systems?: RegisteredSystemRow[] }>('/api/v1/systems');
    if (res.ok && res.data?.systems) {
      setSystems(res.data.systems);
    } else if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Failed to load registered GBS systems.' });
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadSystems();
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    const cleanCode = form.systemCode.trim().toUpperCase();
    const res = await centralApi.post('/api/v1/systems', {
      systemCode: cleanCode,
      displayName: form.displayName.trim(),
      productCategory: form.productCategory,
      serviceIdentity: `${cleanCode.toLowerCase().replace(/_/g, '-')}-adapter`,
      apiBaseUrl: form.baseUrl.trim(),
      apiVersion: form.apiVersion.trim() || '1.0.0',
      healthEndpoint: form.healthEndpoint.trim(),
      commandEndpoint: form.commandEndpoint.trim(),
      tenantMappingSchema: { primaryKey: 'externalTenantId', codeField: 'tenantCode' },
      supportedCommands: [
        'LOCK',
        'UNLOCK',
        'SUSPEND',
        'REACTIVATE',
        'RENEW',
        'CHANGE_LICENSE',
        'REVOKE_LICENSE',
        'APPROVE',
        'REJECT',
        'REQUEST_CORRECTIONS',
        'REQUEST_MAINTENANCE',
        'REVOKE_SESSION',
        'REVOKE_INTEGRATION_CREDENTIAL',
        'INITIATE_CONTROLLED_DELETION'
      ],
      capabilities: {
        healthChecks: true,
        securityReporting: true,
        auditIntegration: true,
        licenseIntegration: true,
        pricingIntegration: true
      }
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Product registration failed.' });
      return;
    }
    setShowRegister(false);
    setForm({
      systemCode: '',
      displayName: '',
      productCategory: 'SCHOOL',
      apiVersion: '1.0.0',
      baseUrl: '',
      healthEndpoint: '',
      commandEndpoint: '',
      description: ''
    });
    setFeedback({
      tone: 'success',
      code: 'SYSTEM_REGISTERED',
      message: 'GBS product registered in PENDING_VERIFICATION state. Run Security Verification and Owner Approval before production dispatch.'
    });
    void loadSystems();
  };

  const handleVerifySystem = async (sys: RegisteredSystemRow) => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post(`/api/v1/systems/${sys.id}/verify`, {
      securityReviewNotes: 'Verified SSRF boundaries, Ed25519 signature verification, and isolated service credentials.'
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Security verification failed.' });
      return;
    }
    setFeedback({ tone: 'success', code: 'SECURITY_VERIFIED', message: `Technical & security checks passed for '${sys.systemCode}'. Ready for Owner Approval.` });
    void loadSystems();
  };

  const handleApproveSystem = async (sys: RegisteredSystemRow) => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post(`/api/v1/systems/${sys.id}/approve`, {});
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'System approval failed.' });
      return;
    }
    setFeedback({ tone: 'success', code: 'SYSTEM_VERIFIED', message: `System '${sys.systemCode}' is now VERIFIED and active for signed Layer A commands.` });
    void loadSystems();
  };

  const filtered = systems.filter((s) => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.systemCode.toLowerCase().includes(q) ||
      s.displayName.toLowerCase().includes(q) ||
      s.productCategory.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <SectionHeader
        title="System Registry & Reusable Integration SDK"
        subtitle="Register, verify, approve, and manage independent GBS product adapters across Schools, Hospitals, Exams, Loans, Police, and Real Estate."
        actions={
          <>
            <button type="button" onClick={loadSystems} disabled={loading} className="gbs-btn-secondary">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button type="button" onClick={() => setShowRegister((v) => !v)} className="gbs-btn-primary">
              <Plus className="w-4 h-4" />
              Register GBS Product
            </button>
          </>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      {showRegister && (
        <form onSubmit={handleRegister} className="gbs-card p-5 space-y-4">
          <h3 className="text-lg font-display font-bold text-gbs-maroon">Register New GBS Product Adapter</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="gbs-label">Unique System Code</label>
              <input
                required
                value={form.systemCode}
                onChange={(e) => setForm({ ...form, systemCode: e.target.value })}
                placeholder="e.g. GBS_SCHOOL"
                className="gbs-input font-mono"
              />
            </div>
            <div>
              <label className="gbs-label">Display Name</label>
              <input
                required
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                placeholder="GBS School Management System"
                className="gbs-input"
              />
            </div>
            <div>
              <label className="gbs-label">Product Sector</label>
              <select
                value={form.productCategory}
                onChange={(e) => setForm({ ...form, productCategory: e.target.value })}
                className="gbs-input"
              >
                {['SCHOOL', 'HOSPITAL', 'EXAM', 'LOAN', 'POLICE', 'REAL_ESTATE', 'NETWORK_SECURITY', 'CUSTOM'].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="gbs-label">Base URL (SSRF-Validated)</label>
              <input
                required
                type="url"
                value={form.baseUrl}
                onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                placeholder="https://gbs-system.onrender.com"
                className="gbs-input font-mono"
              />
            </div>
            <div>
              <label className="gbs-label">Health Endpoint</label>
              <input
                required
                type="url"
                value={form.healthEndpoint}
                onChange={(e) => setForm({ ...form, healthEndpoint: e.target.value })}
                placeholder="https://gbs-system.onrender.com/api/v1/central-adapter/health"
                className="gbs-input font-mono"
              />
            </div>
            <div>
              <label className="gbs-label">Signed Command Endpoint</label>
              <input
                required
                type="url"
                value={form.commandEndpoint}
                onChange={(e) => setForm({ ...form, commandEndpoint: e.target.value })}
                placeholder="https://gbs-system.onrender.com/api/v1/central-adapter/commands"
                className="gbs-input font-mono"
              />
            </div>
          </div>
          <div>
            <label className="gbs-label">Technical Description</label>
            <input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Independent operational system connected via @gbs/central-control-sdk"
              className="gbs-input"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowRegister(false)} className="gbs-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="gbs-btn-primary">
              {busy ? 'Registering...' : 'Submit for Security Verification'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4">
        {filtered.length === 0 ? (
          <div className="gbs-card p-6 text-sm text-gbs-muted">
            No registered GBS products match the current filter. Use “Register GBS Product” above to onboard a product adapter.
          </div>
        ) : (
          filtered.map((sys) => (
            <div key={sys.id} className="gbs-card p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Server className="w-5 h-5 text-gbs-maroon" />
                  <h3 className="text-lg font-display font-bold text-gbs-ink">{sys.displayName}</h3>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-gbs-ivory border border-stone-300 font-bold">
                    {sys.systemCode}
                  </span>
                  <StatusBadge status={sys.verificationStatus} />
                </div>
                <div className="text-xs text-gbs-muted space-y-0.5 font-mono">
                  <div>Sector: {sys.productCategory} • API v{sys.apiVersion} • Registered: {formatUtcTimestamp(sys.createdAt)}</div>
                  <div>Command Adapter: {sys.commandEndpoint}</div>
                  <div>Health Probe: {sys.healthEndpoint}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {sys.verificationStatus === 'PENDING_VERIFICATION' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleVerifySystem(sys)}
                    className="gbs-btn-secondary text-xs"
                  >
                    Run Security Checks
                  </button>
                )}
                {sys.verificationStatus !== 'VERIFIED' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleApproveSystem(sys)}
                    className="gbs-btn-gold text-xs"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Approve System
                  </button>
                )}
                <span className="text-xs font-mono text-gbs-muted px-2.5 py-1 rounded-lg bg-stone-100 border border-stone-200 flex items-center gap-1">
                  <Shield className="w-3.5 h-3.5 text-gbs-maroon" />
                  {sys.supportedCommands.length} Signed Ops
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
