import React, { useEffect, useState } from 'react';
import { Globe2, Languages, MapPin, RefreshCw } from 'lucide-react';
import { centralApi, formatUtcTimestamp } from '../lib/apiClient';
import { FeedbackBanner, SectionHeader, StatusBadge } from '../components/UiPrimitives';

export function CurrencyMapsView() {
  const [rates, setRates] = useState<Array<{ id: string; baseCurrency: string; quoteCurrency: string; rate: string; providerSource: string; validUntil: string }>>([]);
  const [langs, setLangs] = useState<Array<{ id: string; languageCode: string; displayName: string; nativeName: string; fallbackLanguageCode: string; approved: boolean }>>([]);
  const [mapPins, setMapPins] = useState<Array<{ id: string; city: string; countryCode: string; captureMethod: string; verificationStatus: string; latitude?: string | null; longitude?: string | null; tenant?: { officialName: string; lifecycleStatus: string } }>>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'info' | 'success'; code?: string; message: string } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    const [rRes, lRes, mRes] = await Promise.all([
      centralApi.get<{ rates?: typeof rates }>('/api/v1/i18n/currency/rates'),
      centralApi.get<{ languagePacks?: typeof langs }>('/api/v1/i18n/languages'),
      centralApi.get<{ pins?: typeof mapPins }>('/api/v1/locations/map')
    ]);
    if (rRes.ok && rRes.data?.rates) setRates(rRes.data.rates);
    if (lRes.ok && lRes.data?.languagePacks) setLangs(lRes.data.languagePacks);
    if (mRes.ok && mRes.data?.pins) setMapPins(mRes.data.pins);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleGeocodeProbe = async () => {
    setFeedback(null);
    const res = await centralApi.post('/api/v1/locations/maps/geocode', { addressQuery: 'Accra, Ghana' });
    if (!res.ok) {
      setFeedback({ tone: 'info', code: res.code, message: res.message || 'Maps provider not configured.' });
    } else {
      setFeedback({ tone: 'success', code: 'MAPS_PROXY_ACTIVE', message: 'Google Maps Platform backend proxy responded cleanly.' });
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Central Currency, Multilingual Packs & Global Tenant Map"
        subtitle="Multi-currency FX provenance (separated from immutable settlement obligations), verified LEGAL/FINANCIAL translation locks, and explicit-consent tenant location registry."
        actions={
          <>
            <button type="button" onClick={handleGeocodeProbe} className="gbs-btn-secondary text-xs">
              <MapPin className="w-4 h-4 text-gbs-maroon" />
              Test Maps Proxy Status
            </button>
            <button type="button" onClick={loadAll} disabled={loading} className="gbs-btn-secondary text-xs">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} code={feedback.code} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="gbs-card p-5 space-y-3">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <Globe2 className="w-4 h-4" />
            Exchange Rate Snapshots ({rates.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-stone-200 font-display font-bold uppercase text-gbs-muted">
                  <th className="py-2 pr-3">Pair</th>
                  <th className="py-2 pr-3">Rate</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2">Valid Until</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rates.slice(0, 10).map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 font-mono font-bold">
                      {r.baseCurrency}/{r.quoteCurrency}
                    </td>
                    <td className="py-2 pr-3 font-mono">{Number(r.rate).toFixed(4)}</td>
                    <td className="py-2 pr-3">{r.providerSource}</td>
                    <td className="py-2 text-gbs-muted">{formatUtcTimestamp(r.validUntil)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="gbs-card p-5 space-y-3">
          <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
            <Languages className="w-4 h-4" />
            Registered Language Packs ({langs.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {langs.map((l) => (
              <div key={l.id} className="rounded-lg border border-stone-200 bg-gbs-ivory p-3 flex items-center justify-between">
                <div>
                  <div className="font-display font-bold text-sm text-gbs-ink">
                    {l.displayName} ({l.nativeName})
                  </div>
                  <div className="font-mono text-xs text-gbs-muted">
                    Code: {l.languageCode} • Fallback: {l.fallbackLanguageCode}
                  </div>
                </div>
                <StatusBadge status={l.approved ? 'APPROVED' : 'PENDING'} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Global Multi-Product Tenant Location Directory */}
      <div className="gbs-card p-5 space-y-3">
        <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
          <MapPin className="w-4 h-4" />
          Global Multi-Product Tenant Locations ({mapPins.length} pins — Zero Covert Worker Tracking)
        </h3>
        {mapPins.length === 0 ? (
          <p className="text-sm text-gbs-muted">No tenant institutional locations registered yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {mapPins.map((pin) => (
              <div key={pin.id} className="rounded-xl border border-stone-200 bg-gbs-ivory p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-display font-bold text-sm text-gbs-ink">{pin.tenant?.officialName || 'Tenant'}</div>
                  <StatusBadge status={pin.verificationStatus} />
                </div>
                <div className="text-xs text-gbs-muted">
                  {pin.city}, {pin.countryCode} • Capture: <span className="font-mono">{pin.captureMethod}</span>
                </div>
                {pin.latitude && pin.longitude && (
                  <div className="font-mono text-[11px] text-gbs-maroon">
                    Coords: {pin.latitude}, {pin.longitude}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
