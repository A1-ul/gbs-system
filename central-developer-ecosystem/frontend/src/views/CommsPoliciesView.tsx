import React, { useEffect, useState } from 'react';
import { FileText, Mail, RefreshCw, Video } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

export function CommsPoliciesView() {
  const [rooms, setRooms] = useState<Array<{ id: string; roomCode: string; title: string; roomType: string; status: string; recordingEnabled: boolean; createdAt: string }>>([]);
  const [policies, setPolicies] = useState<Array<{ id: string; policyRef: string; version: number; category: string; title: string; targetScope: string; status: string; effectiveAt: string }>>([]);
  const [gmailStatus, setGmailStatus] = useState<{ configured?: boolean; connected?: boolean; connectedEmail?: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'info' | 'success'; code?: string; message: string } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    const [rRes, pRes, gRes] = await Promise.all([
      centralApi.get<{ rooms?: typeof rooms }>('/api/v1/conferencing/rooms'),
      centralApi.get<{ policies?: typeof policies }>('/api/v1/policies'),
      centralApi.get<typeof gmailStatus>('/api/v1/policies/gmail/status')
    ]);
    if (rRes.ok && rRes.data?.rooms) setRooms(rRes.data.rooms);
    if (pRes.ok && pRes.data?.policies) setPolicies(pRes.data.policies);
    if (gRes.ok && gRes.data) setGmailStatus(gRes.data);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleStartGmailOAuth = async () => {
    setFeedback(null);
    const res = await centralApi.post<{ authorizationUrl?: string }>('/api/v1/policies/gmail/connect/start', {});
    if (!res.ok) {
      setFeedback({ tone: 'info', code: res.code, message: res.message || 'Official Gmail OAuth 2.0 is not configured.' });
      return;
    }
    if (res.data?.authorizationUrl) {
      window.location.href = res.data.authorizationUrl;
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Conferencing, Company Policy Centre & Official Gmail OAuth"
        subtitle="Authenticated WebRTC/SFU communication rooms (recording locked OFF by default), versioned multi-target policy broadcasts across 9 categories, and least-privilege Gmail OAuth 2.0."
        actions={
          <button type="button" onClick={loadAll} disabled={loading} className="gbs-btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      {/* Official Gmail OAuth 2.0 Card */}
      <div className="gbs-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-l-4 border-l-gbs-gold">
        <div className="space-y-1">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <Mail className="w-4 h-4" />
            Official Gmail API OAuth 2.0 Integration (Zero Password Storage)
          </h3>
          <p className="text-xs text-gbs-muted">
            Uses least-privilege `gmail.send` scope with AES-256-GCM encrypted refresh tokens and one-click revocation.
            Status:{' '}
            <strong className="text-gbs-ink">
              {gmailStatus?.connected
                ? `Connected (${gmailStatus.connectedEmail})`
                : gmailStatus?.configured
                  ? 'Ready to Connect'
                  : 'OAuth Env Credentials Not Configured (Honest 503 Gate)'}
            </strong>
          </p>
        </div>
        <button type="button" onClick={handleStartGmailOAuth} className="gbs-btn-primary text-xs shrink-0">
          Connect Official Gmail OAuth
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="gbs-card p-5 space-y-3">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <Video className="w-4 h-4" />
            Authenticated Conferencing Rooms ({rooms.length})
          </h3>
          {rooms.length === 0 ? (
            <p className="text-sm text-gbs-muted">No developer-to-tenant or multi-tenant conference rooms created yet.</p>
          ) : (
            <div className="space-y-2.5">
              {rooms.map((r) => (
                <div key={r.id} className="rounded-lg border border-stone-200 bg-gbs-ivory p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-gbs-maroon">{r.roomCode}</span>
                    <StatusBadge status={r.status} />
                  </div>
                  <div className="font-display font-bold text-sm text-gbs-ink">{r.title}</div>
                  <div className="text-xs text-gbs-muted">
                    Type: {r.roomType} • Recording: <strong>{r.recordingEnabled ? 'EXPLICITLY CONSENTED' : 'OFF (Default Lock)'}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="gbs-card p-5 space-y-3">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <FileText className="w-4 h-4" />
            Versioned Company Policy Broadcasts ({policies.length})
          </h3>
          {policies.length === 0 ? (
            <p className="text-sm text-gbs-muted">No company policies published yet.</p>
          ) : (
            <div className="space-y-2.5">
              {policies.map((p) => (
                <div key={p.id} className="rounded-lg border border-stone-200 bg-gbs-ivory p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-gbs-maroon">
                      {p.policyRef} • v{p.version}
                    </span>
                    <StatusBadge status={p.status} />
                  </div>
                  <div className="font-display font-bold text-sm text-gbs-ink">{p.title}</div>
                  <div className="text-xs text-gbs-muted">
                    Category: {p.category} • Scope: {p.targetScope} • Effective: {formatUtcTimestamp(p.effectiveAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
