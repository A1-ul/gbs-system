import React, { useEffect, useState } from 'react';
import { RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { centralApi, formatUtcTimestamp, randomIdempotencyKey } from '../lib/apiClient';
import { ConfirmDialog, FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

const LIFECYCLE_OPS = [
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
] as const;

const DUAL_APPROVAL_OPS = new Set(['REVOKE_LICENSE', 'INITIATE_CONTROLLED_DELETION']);

interface CommandReceiptRow {
  commandId: string;
  requestedOperation: string;
  previousState: string;
  newState: string;
  executionResult: string;
  signingKeyId: string;
  timestamp: string;
  errorDetails?: string | null;
  targetSystem?: { systemCode: string; displayName: string };
  tenant?: { tenantUid: string; officialName: string };
}

export function CommandCenterView() {
  const [systems, setSystems] = useState<Array<{ id: string; systemCode: string; displayName: string; verificationStatus: string }>>([]);
  const [tenants, setTenants] = useState<Array<{ id: string; tenantUid: string; officialName: string; lifecycleStatus: string; system?: { systemCode: string } }>>([]);
  const [commands, setCommands] = useState<CommandReceiptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'info'; code?: string; message: string } | null>(null);

  const [systemCode, setSystemCode] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [operation, setOperation] = useState<string>('LOCK');
  const [reason, setReason] = useState('');
  const [approvalRequestId, setApprovalRequestId] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    const [sysRes, tenRes, cmdRes] = await Promise.all([
      centralApi.get<{ systems?: typeof systems }>('/api/v1/systems'),
      centralApi.get<{ tenants?: typeof tenants }>('/api/v1/tenants?limit=100'),
      centralApi.get<{ commands?: CommandReceiptRow[] }>('/api/v1/commands?limit=25')
    ]);
    if (sysRes.ok && sysRes.data?.systems) {
      setSystems(sysRes.data.systems);
      if (!systemCode && sysRes.data.systems.length > 0) {
        setSystemCode(sysRes.data.systems[0].systemCode);
      }
    }
    if (tenRes.ok && tenRes.data?.tenants) {
      setTenants(tenRes.data.tenants);
    }
    if (cmdRes.ok && cmdRes.data?.commands) {
      setCommands(cmdRes.data.commands);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const scopedTenants = tenants.filter((t) => !systemCode || t.system?.systemCode === systemCode);

  const dispatchCommand = async () => {
    setBusy(true);
    setFeedback(null);
    const payload: Record<string, unknown> = {
      systemCode,
      tenantId,
      operation,
      idempotencyKey: randomIdempotencyKey(`cmd-${operation.toLowerCase()}`),
      reason: reason.trim() || `Authorized Control Plane command: ${operation}`,
      parameters: {}
    };
    if (approvalRequestId.trim()) {
      payload.approvalRequestId = approvalRequestId.trim();
    }

    const res = await centralApi.post<{ command?: CommandReceiptRow }>('/api/v1/commands/dispatch', payload);
    setBusy(false);
    setConfirmOpen(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Signed command dispatch failed.' });
    } else {
      setFeedback({
        tone: 'success',
        code: 'COMMAND_ACKNOWLEDGED',
        message: `Ed25519 signed command '${operation}' confirmed by target product adapter and persisted.`
      });
      setReason('');
      setApprovalRequestId('');
    }
    void loadAll();
  };

  const needsDualApproval = DUAL_APPROVAL_OPS.has(operation);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Ed25519 Signed Command Orchestration Centre"
        subtitle="Dispatch cryptographically signed, idempotent, replay-protected lifecycle operations to verified GBS product adapters — zero arbitrary SQL or unverified state mutations."
        actions={
          <button type="button" onClick={loadAll} disabled={loading} className="gbs-btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh Receipts
          </button>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      <div className="gbs-card p-5 space-y-4">
        <h3 className="text-lg font-display font-bold text-gbs-maroon">Compose Structured Lifecycle Command</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="gbs-label">Target Verified GBS Product</label>
            <select value={systemCode} onChange={(e) => { setSystemCode(e.target.value); setTenantId(''); }} className="gbs-input">
              <option value="">Select Registered System</option>
              {systems.map((s) => (
                <option key={s.id} value={s.systemCode}>
                  {s.systemCode} ({s.verificationStatus})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="gbs-label">Target Tenant</label>
            <select value={tenantId} onChange={(e) => setTenantId(e.target.value)} className="gbs-input">
              <option value="">Select Tenant</option>
              {scopedTenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.officialName} [{t.lifecycleStatus}]
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="gbs-label">Approved Lifecycle Operation (14 Allowlisted)</label>
            <select value={operation} onChange={(e) => setOperation(e.target.value)} className="gbs-input font-mono">
              {LIFECYCLE_OPS.map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="gbs-label">Operational Reason (Recorded in Immutable Audit Ledger)</label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Overdue subscription grace period elapsed after invoice reminder"
              className="gbs-input"
            />
          </div>
          <div>
            <label className="gbs-label">
              Dual-Approval Reference UUID {needsDualApproval ? '(REQUIRED)' : '(Optional)'}
            </label>
            <input
              value={approvalRequestId}
              onChange={(e) => setApprovalRequestId(e.target.value)}
              placeholder="UUID of APPROVED dual-approval request from Governance"
              className="gbs-input font-mono"
            />
          </div>
        </div>

        {needsDualApproval && (
          <div className="flex items-center gap-2 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg p-3">
            <ShieldAlert className="w-4 h-4 shrink-0 text-red-700" />
            High-impact operation <strong>{operation}</strong> enforces mandatory dual-approval by a second authorized developer before Layer A will sign or dispatch the command.
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={!systemCode || !tenantId || !reason.trim()}
            onClick={() => setConfirmOpen(true)}
            className="gbs-btn-primary"
          >
            <Send className="w-4 h-4" />
            Review & Dispatch Signed Command
          </button>
        </div>
      </div>

      {/* Persisted Execution Receipts */}
      <div className="gbs-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 bg-gbs-ivory">
          <h3 className="text-base font-display font-bold text-gbs-maroon">Signed Command Execution Receipts</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-stone-200 text-xs font-display font-bold uppercase text-gbs-muted">
                <th className="py-2.5 px-4">Command ID</th>
                <th className="py-2.5 px-4">Product & Tenant</th>
                <th className="py-2.5 px-4">Operation</th>
                <th className="py-2.5 px-4">State Transition</th>
                <th className="py-2.5 px-4">Result</th>
                <th className="py-2.5 px-4">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {commands.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center text-gbs-muted">
                    No signed commands have been dispatched yet.
                  </td>
                </tr>
              ) : (
                commands.map((c) => (
                  <tr key={c.commandId} className="hover:bg-gbs-ivory/50">
                    <td className="py-2.5 px-4 font-mono text-xs font-bold text-gbs-ink">
                      {c.commandId}
                      <div className="text-[11px] font-normal text-gbs-muted">Key: {c.signingKeyId}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      <div className="font-mono font-bold text-gbs-maroon">{c.targetSystem?.systemCode}</div>
                      <div className="text-gbs-ink">{c.tenant?.officialName}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs font-bold">{c.requestedOperation}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">
                      {c.previousState} → <strong className="text-gbs-maroon">{c.newState}</strong>
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusBadge status={c.executionResult} />
                      {c.errorDetails && <div className="text-[11px] text-red-700 mt-0.5 max-w-xs">{c.errorDetails}</div>}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-gbs-muted">{formatUtcTimestamp(c.timestamp)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={`Confirm Ed25519 Signed Command: ${operation}`}
        description={`Layer A will sign this '${operation}' envelope with its active Ed25519 key, dispatch it over SSRF-verified transport to '${systemCode}', and persist the new tenant state ONLY after genuine remote adapter confirmation.`}
        danger={['LOCK', 'SUSPEND', 'REVOKE_LICENSE', 'INITIATE_CONTROLLED_DELETION'].includes(operation)}
        confirmLabel={`Sign & Dispatch ${operation}`}
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={dispatchCommand}
      />
    </div>
  );
}
