import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  XCircle
} from 'lucide-react';

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const normalized = String(status || 'UNKNOWN').toUpperCase();

  if (
    ['ACTIVE', 'ONLINE', 'CONNECTED', 'VERIFIED', 'VERIFIED_SUCCESS', 'HEALTHY', 'COMPLIANT', 'SUCCEEDED', 'APPROVED', 'PAID', 'DEPLOYED', 'VALID'].includes(
      normalized
    )
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-300 px-2.5 py-0.5 text-xs font-display font-bold text-emerald-900">
        {normalized === 'ACTIVE' ? <Unlock className="w-3.5 h-3.5 text-emerald-700" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />}
        {normalized.replace(/_/g, ' ')}
      </span>
    );
  }

  if (
    ['LOCKED', 'OFFLINE', 'UNAVAILABLE', 'SUSPENDED', 'REVOKED', 'REJECTED', 'FAILED', 'UNHEALTHY', 'NON_COMPLIANT', 'RESTORE_TEST_FAILED', 'CRITICAL', 'HIGH', 'SEV1', 'OPEN'].includes(
      normalized
    )
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 border border-red-300 px-2.5 py-0.5 text-xs font-display font-bold text-red-900">
        {normalized === 'LOCKED' ? <Lock className="w-3.5 h-3.5 text-red-700" /> : <XCircle className="w-3.5 h-3.5 text-red-700" />}
        {normalized.replace(/_/g, ' ')}
      </span>
    );
  }

  if (
    ['PENDING', 'PENDING_APPROVAL', 'PENDING_REVIEW', 'APPROVED_AWAITING_PAYMENT', 'DEGRADED', 'GRACE_PERIOD', 'EXPIRED', 'OFFSITE_REPLICATED', 'CREATED_UNVERIFIED', 'MEDIUM', 'WARNING', 'PLANNED', 'VERIFIED_STAGING', 'ROLLED_BACK', 'DISPATCHED'].includes(
      normalized
    )
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-300 px-2.5 py-0.5 text-xs font-display font-bold text-amber-950">
        <Clock className="w-3.5 h-3.5 text-amber-700" />
        {normalized.replace(/_/g, ' ')}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 border border-stone-300 px-2.5 py-0.5 text-xs font-display font-bold text-stone-800">
      <AlertTriangle className="w-3.5 h-3.5 text-stone-600" />
      {normalized.replace(/_/g, ' ')}
    </span>
  );
}

export function FeedbackBanner({
  tone,
  code,
  message,
  onDismiss
}: {
  tone: 'error' | 'success' | 'info' | 'warning';
  code?: string;
  message: string;
  onDismiss?: () => void;
}) {
  const styles = {
    error: 'bg-red-50 border-red-300 text-red-950',
    success: 'bg-emerald-50 border-emerald-300 text-emerald-950',
    warning: 'bg-amber-50 border-amber-300 text-amber-950',
    info: 'bg-stone-100 border-stone-300 text-gbs-ink'
  }[tone];

  return (
    <div role="alert" className={`rounded-xl border px-4 py-3 text-sm flex items-start justify-between gap-3 ${styles}`}>
      <div className="flex items-start gap-2.5">
        {tone === 'error' ? (
          <ShieldAlert className="w-5 h-5 mt-0.5 shrink-0 text-red-700" />
        ) : tone === 'success' ? (
          <ShieldCheck className="w-5 h-5 mt-0.5 shrink-0 text-emerald-700" />
        ) : (
          <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0 text-amber-700" />
        )}
        <div>
          {code && <div className="font-mono text-xs font-bold uppercase tracking-wider opacity-85">{code}</div>}
          <div className="font-body leading-snug">{message}</div>
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-display font-bold underline underline-offset-2 shrink-0"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export function MetricCard({
  label,
  value,
  subtext,
  accent = 'maroon',
  icon
}: {
  label: string;
  value: string | number;
  subtext?: string;
  accent?: 'maroon' | 'gold' | 'emerald' | 'crimson';
  icon?: React.ReactNode;
}) {
  const borderAccent = {
    maroon: 'border-t-4 border-t-gbs-maroon',
    gold: 'border-t-4 border-t-gbs-gold',
    emerald: 'border-t-4 border-t-emerald-700',
    crimson: 'border-t-4 border-t-red-700'
  }[accent];

  return (
    <div className={`gbs-card p-4 ${borderAccent}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-display font-bold uppercase tracking-wider text-gbs-muted">{label}</div>
          <div className="mt-1.5 text-2xl font-display font-bold text-gbs-ink">{value}</div>
          {subtext && <div className="mt-1 text-xs text-gbs-muted leading-snug">{subtext}</div>}
        </div>
        {icon && <div className="p-2 rounded-lg bg-gbs-ivory border border-stone-200 text-gbs-maroon">{icon}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  danger,
  confirmLabel,
  busy,
  onCancel,
  onConfirm,
  children
}: {
  open: boolean;
  title: string;
  description: string;
  danger?: boolean;
  confirmLabel: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  children?: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gbs-confirm-title"
    >
      <div className="bg-white rounded-2xl border border-stone-300 shadow-2xl max-w-lg w-full overflow-hidden">
        <div className={`px-6 py-4 ${danger ? 'bg-red-800 text-white' : 'bg-gbs-maroon text-white'}`}>
          <h3 id="gbs-confirm-title" className="text-lg font-display font-bold text-white">
            {title}
          </h3>
        </div>
        <div className="p-6 space-y-4">
          <p className="text-sm text-gbs-ink leading-relaxed">{description}</p>
          {children}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-stone-200">
            <button type="button" onClick={onCancel} disabled={busy} className="gbs-btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={busy}
              className={danger ? 'gbs-btn-danger' : 'gbs-btn-primary'}
            >
              {busy ? 'Executing...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  actions
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-stone-200">
      <div>
        <h2 className="text-2xl font-display font-bold text-gbs-maroon">{title}</h2>
        <p className="text-sm text-gbs-muted mt-0.5">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
