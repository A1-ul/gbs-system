import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  GLOBAL_CURRENCY_CATALOG,
  fetchExchangeRates,
  convertCurrencyAmount,
  refreshDeveloperMarketRates,
  saveDeveloperVerifiedRate
} from "../../../utils/currencyEngine";

const QUICK_PAIRS = [
  { from: "USD", to: "GHS", label: "USD → GHS" },
  { from: "GHS", to: "USD", label: "GHS → USD" },
  { from: "GBP", to: "GHS", label: "GBP → GHS" },
  { from: "EUR", to: "GHS", label: "EUR → GHS" },
  { from: "USD", to: "NGN", label: "USD → NGN" },
  { from: "USD", to: "KES", label: "USD → KES" },
  { from: "USD", to: "INR", label: "USD → INR" },
  { from: "USD", to: "ZAR", label: "USD → ZAR" }
];

/**
 * DeveloperCurrencyExchangePanel — Organized Global Currency Exchange Rate & Converter Dashboard
 *
 * Strictly Live Production (Developer Control Center only, Standard English LTR):
 *  - Converts any amount between any pair of 38 world currencies (e.g. USD <-> GHS Cedis, GBP, EUR, NGN, KES, INR, etc.)
 *  - Displays live/verified exchange rates matrix (per 1 USD and per 1 GHS)
 *  - Allows Developer to refresh live market FX rates and verify/set official institution settlement rates
 *  - Maintains a timestamped Rate Change & Verification Audit Log
 */
export default function DeveloperCurrencyExchangePanel({ onFeedback = null }) {
  const [snapshot, setSnapshot] = useState(null);
  const [loadingRates, setLoadingRates] = useState(false);
  const [refreshingMarket, setRefreshingMarket] = useState(false);
  const [statusNotice, setStatusNotice] = useState(null);

  // Interactive Converter State
  const [amount, setAmount] = useState("100");
  const [fromCurrency, setFromCurrency] = useState("USD");
  const [toCurrency, setToCurrency] = useState("GHS");
  const [converting, setConverting] = useState(false);
  const [conversionResult, setConversionResult] = useState(null);

  // Rate Matrix Filter & Developer Verification Form
  const [matrixSearch, setMatrixSearch] = useState("");
  const [verifyCode, setVerifyCode] = useState("GHS");
  const [verifyRateInput, setVerifyRateInput] = useState("");
  const [verifyNote, setVerifyNote] = useState("");
  const [savingVerify, setSavingVerify] = useState(false);

  const notify = useCallback(
    (message, type = "success") => {
      setStatusNotice({ message, type, time: new Date().toLocaleTimeString() });
      if (typeof onFeedback === "function") {
        onFeedback(message, type === "error");
      }
      if (typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
        window.showGBSOpenNotice(
          message,
          type,
          type === "error" ? "EXCHANGE RATE ISSUE" : "DEVELOPER CURRENCY EXCHANGE"
        );
      }
    },
    [onFeedback]
  );

  const loadRates = useCallback(async () => {
    setLoadingRates(true);
    try {
      const data = await fetchExchangeRates();
      if (data) {
        setSnapshot(data);
        const match = (data.currencies || []).find((c) => c.code === verifyCode);
        if (match && !verifyRateInput) {
          setVerifyRateInput(String(match.ratePerUsd));
        }
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Failed to load exchange rates from server.";
      notify(msg, "error");
    } finally {
      setLoadingRates(false);
    }
  }, [notify, verifyCode, verifyRateInput]);

  const runConversion = useCallback(
    async (amtVal = amount, fromVal = fromCurrency, toVal = toCurrency) => {
      const parsed = Number(amtVal);
      if (!Number.isFinite(parsed) || parsed < 0) {
        notify("Please enter a valid non-negative number to convert.", "error");
        return;
      }
      setConverting(true);
      try {
        const res = await convertCurrencyAmount({ amount: parsed, from: fromVal, to: toVal });
        if (res) {
          setConversionResult(res);
        }
      } catch (err) {
        const msg = err?.response?.data?.message || err?.message || "Currency conversion request failed.";
        notify(msg, "error");
      } finally {
        setConverting(false);
      }
    },
    [amount, fromCurrency, toCurrency, notify]
  );

  useEffect(() => {
    loadRates();
    runConversion("100", "USD", "GHS");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRefreshLiveRates = async () => {
    setRefreshingMarket(true);
    try {
      const res = await refreshDeveloperMarketRates();
      if (res?.snapshot) {
        setSnapshot(res.snapshot);
      }
      if (res?.refreshedFromLiveFeed) {
        notify(
          `Live market rates refreshed and verified (${res.changedCurrencies ?? 0} currency rate change(s) detected).`,
          "success"
        );
      } else {
        notify(res?.warning || "Showing last verified exchange rates.", "warning");
      }
      await runConversion(amount, fromCurrency, toCurrency);
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Could not refresh live exchange rates.";
      notify(msg, "error");
    } finally {
      setRefreshingMarket(false);
    }
  };

  const handleSwapCurrencies = () => {
    const nextFrom = toCurrency;
    const nextTo = fromCurrency;
    setFromCurrency(nextFrom);
    setToCurrency(nextTo);
    runConversion(amount, nextFrom, nextTo);
  };

  const handleVerifyCurrencyChange = (code) => {
    setVerifyCode(code);
    const match = (snapshot?.currencies || []).find((c) => c.code === code);
    if (match) {
      setVerifyRateInput(String(match.ratePerUsd));
      setVerifyNote(match.overrideNote || "");
    }
  };

  const handleSaveOfficialRate = async (e) => {
    e.preventDefault();
    const numericRate = Number(verifyRateInput);
    if (!Number.isFinite(numericRate) || numericRate <= 0) {
      notify("Please enter a valid positive rate per 1 USD.", "error");
      return;
    }
    setSavingVerify(true);
    try {
      const updated = await saveDeveloperVerifiedRate({
        currencyCode: verifyCode,
        ratePerUsd: numericRate,
        note: verifyNote.trim() || "Verified official exchange rate by System Developer",
        clearOverride: false
      });
      if (updated) {
        setSnapshot(updated);
      }
      notify(`Official rate verified: 1 USD = ${numericRate} ${verifyCode}.`, "success");
      await runConversion(amount, fromCurrency, toCurrency);
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Failed to save verified exchange rate.";
      notify(msg, "error");
    } finally {
      setSavingVerify(false);
    }
  };

  const handleClearOverride = async (code) => {
    setSavingVerify(true);
    try {
      const updated = await saveDeveloperVerifiedRate({
        currencyCode: code,
        clearOverride: true
      });
      if (updated) {
        setSnapshot(updated);
      }
      notify(`Cleared manual override for ${code}; market rate restored.`, "success");
      await runConversion(amount, fromCurrency, toCurrency);
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Could not clear manual override.";
      notify(msg, "error");
    } finally {
      setSavingVerify(false);
    }
  };

  const currencyRows = useMemo(() => {
    const rows = Array.isArray(snapshot?.currencies) && snapshot.currencies.length > 0
      ? snapshot.currencies
      : GLOBAL_CURRENCY_CATALOG.map((c) => ({ ...c, ratePerUsd: 1, usdPerUnit: 1, ghsPerUnit: 1 }));
    const q = String(matrixSearch || "").trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      `${row.code} ${row.name} ${row.symbol} ${row.countryName} ${row.countryCode}`.toLowerCase().includes(q)
    );
  }, [snapshot, matrixSearch]);

  const ratesMap = snapshot?.rates || {};
  const ghsPerUsd = Number(ratesMap.GHS || 11.9135);
  const gbpToGhs = ghsPerUsd / Number(ratesMap.GBP || 0.7674);
  const eurToGhs = ghsPerUsd / Number(ratesMap.EUR || 0.9194);
  const lastVerifiedLabel = snapshot?.verifiedAt || snapshot?.fetchedAt
    ? new Date(snapshot.verifiedAt || snapshot.fetchedAt).toLocaleString()
    : "Official Current Baseline";
  const sourceBadgeLabel =
    snapshot?.source === "LIVE_OPEN_ER_API"
      ? "Live Official Interbank Feed"
      : snapshot?.source === "LIVE_CENTRAL_BANK_FEED"
        ? "Live Central Bank Feed"
        : snapshot?.source === "LIVE_ECB_FRANKFURTER"
          ? "Live ECB Official Feed"
          : "Official Current Baseline";

  return (
    <div
      data-gbs-developer-portal="true"
      data-gbs-no-translate="true"
      dir="ltr"
      style={{ display: "flex", flexDirection: "column", gap: "18px", width: "100%", minWidth: 0 }}
    >
      {/* Top Action Header Banner */}
      <div className="gbs-bp-section-head">
        <div>
          <h2 className="gbs-bp-section-title">
            <span aria-hidden="true">💱</span>
            <span>Global Currency Exchange Rate &amp; Converter Desk</span>
          </h2>
          <p className="gbs-bp-section-desc">
            Verify current live exchange rates across 38 countries (USD ↔ GHS Cedis &amp; global currencies), convert any amount instantly, and audit every rate update.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <span className="gbs-bp-badge gold">
            Source: {sourceBadgeLabel}
          </span>
          <button
            type="button"
            className="gbs-bp-btn-primary"
            onClick={handleRefreshLiveRates}
            disabled={refreshingMarket}
          >
            {refreshingMarket ? "Refreshing Live Rates..." : "🔄 Fetch & Verify Latest Live Rates"}
          </button>
        </div>
      </div>

      {/* Inline Feedback Notice */}
      {statusNotice && (
        <div
          style={{
            padding: "11px 16px",
            borderRadius: "10px",
            border: `1.5px solid ${statusNotice.type === "error" ? "#fca5a5" : statusNotice.type === "warning" ? "#fcd34d" : "#86efac"}`,
            background: statusNotice.type === "error" ? "#fef2f2" : statusNotice.type === "warning" ? "#fffbeb" : "#f0fdf4",
            color: statusNotice.type === "error" ? "#991b1b" : statusNotice.type === "warning" ? "#92400e" : "#166534",
            fontSize: "0.86rem",
            fontWeight: 700,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            flexWrap: "wrap"
          }}
        >
          <span>{statusNotice.message}</span>
          <span style={{ fontSize: "0.75rem", opacity: 0.8 }}>{statusNotice.time}</span>
        </div>
      )}

      {/* 4 Crisp Blueprint Key Rate Cards */}
      <div className="gbs-bp-kpi-grid">
        <div className="gbs-bp-kpi-card" onClick={() => { setFromCurrency("USD"); setToCurrency("GHS"); runConversion(amount, "USD", "GHS"); }}>
          <div className="gbs-bp-kpi-icon">🇺🇸</div>
          <div className="gbs-bp-kpi-body">
            <div className="gbs-bp-kpi-value">GH₵ {ghsPerUsd.toFixed(4)}</div>
            <div className="gbs-bp-kpi-label">1 USD to Ghana Cedis (GHS)</div>
          </div>
        </div>
        <div className="gbs-bp-kpi-card" onClick={() => { setFromCurrency("GBP"); setToCurrency("GHS"); runConversion(amount, "GBP", "GHS"); }}>
          <div className="gbs-bp-kpi-icon">🇬🇧</div>
          <div className="gbs-bp-kpi-body">
            <div className="gbs-bp-kpi-value">GH₵ {gbpToGhs.toFixed(4)}</div>
            <div className="gbs-bp-kpi-label">1 GBP to Ghana Cedis (GHS)</div>
          </div>
        </div>
        <div className="gbs-bp-kpi-card" onClick={() => { setFromCurrency("EUR"); setToCurrency("GHS"); runConversion(amount, "EUR", "GHS"); }}>
          <div className="gbs-bp-kpi-icon">🇪🇺</div>
          <div className="gbs-bp-kpi-body">
            <div className="gbs-bp-kpi-value">GH₵ {eurToGhs.toFixed(4)}</div>
            <div className="gbs-bp-kpi-label">1 EUR to Ghana Cedis (GHS)</div>
          </div>
        </div>
        <div className="gbs-bp-kpi-card" onClick={loadRates}>
          <div className="gbs-bp-kpi-icon">🌍</div>
          <div className="gbs-bp-kpi-body">
            <div className="gbs-bp-kpi-value">{currencyRows.length} Currencies</div>
            <div className="gbs-bp-kpi-label">Last Verified: {lastVerifiedLabel}</div>
          </div>
        </div>
      </div>

      {/* Converter + Developer Official Rate Verification (2-Column Organized Grid) */}
      <div className="gbs-bp-grid-main-side">
        {/* LEFT CARD: Instant Multi-Currency Converter */}
        <div className="gbs-bp-card">
          <div className="gbs-bp-card-header">
            <h3 className="gbs-bp-card-title">🧮 Instant Global Currency Converter</h3>
            <span className="gbs-bp-badge gold">Real-Time Pair Engine</span>
          </div>
          <div className="gbs-bp-card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {QUICK_PAIRS.map((pair) => {
                const active = fromCurrency === pair.from && toCurrency === pair.to;
                return (
                  <button
                    key={pair.label}
                    type="button"
                    className={active ? "gbs-bp-btn-gold" : "gbs-bp-btn-outline"}
                    style={{ padding: "5px 11px", minHeight: "32px", fontSize: "0.76rem" }}
                    onClick={() => {
                      setFromCurrency(pair.from);
                      setToCurrency(pair.to);
                      runConversion(amount, pair.from, pair.to);
                    }}
                  >
                    {pair.label}
                  </button>
                );
              })}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))",
                gap: "10px",
                alignItems: "end"
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontSize: "0.76rem", fontWeight: 700, color: "#4a0404" }}>Amount</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Enter amount"
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontSize: "0.76rem", fontWeight: 700, color: "#4a0404" }}>From Currency</label>
                <select
                  value={fromCurrency}
                  onChange={(e) => {
                    setFromCurrency(e.target.value);
                    runConversion(amount, e.target.value, toCurrency);
                  }}
                >
                  {GLOBAL_CURRENCY_CATALOG.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.flag} {c.code} — {c.name} ({c.symbol})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="gbs-bp-btn-outline"
                onClick={handleSwapCurrencies}
                aria-label="Swap source and target currencies"
                style={{ padding: "9px 12px" }}
              >
                ⇄
              </button>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontSize: "0.76rem", fontWeight: 700, color: "#4a0404" }}>To Currency</label>
                <select
                  value={toCurrency}
                  onChange={(e) => {
                    setToCurrency(e.target.value);
                    runConversion(amount, fromCurrency, e.target.value);
                  }}
                >
                  {GLOBAL_CURRENCY_CATALOG.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.flag} {c.code} — {c.name} ({c.symbol})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="gbs-bp-btn-primary"
                onClick={() => runConversion(amount, fromCurrency, toCurrency)}
                disabled={converting}
              >
                {converting ? "Converting..." : "💱 Convert Currency"}
              </button>
              <span style={{ fontSize: "0.78rem", color: "#5b6577" }}>
                Calculated on backend live rate matrix with 6-decimal precision.
              </span>
            </div>

            {conversionResult && (
              <div
                style={{
                  background: "#fdf6e2",
                  border: "1.5px solid #d4af37",
                  borderRadius: "12px",
                  padding: "16px 18px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px"
                }}
              >
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#5e0a0a" }}>
                  {conversionResult.fromMeta?.flag} {conversionResult.formattedSource} ({conversionResult.from}) equals
                </div>
                <div style={{ fontSize: "1.7rem", fontWeight: 900, color: "#4a0404", lineHeight: 1.2 }}>
                  {conversionResult.toMeta?.flag} {conversionResult.formattedTarget} ({conversionResult.to})
                </div>
                <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", fontSize: "0.8rem", color: "#334155", marginTop: "4px" }}>
                  <span>
                    <strong>Exchange Rate:</strong> 1 {conversionResult.from} = {conversionResult.exchangeRate} {conversionResult.to}
                  </span>
                  <span>
                    <strong>Inverse:</strong> 1 {conversionResult.to} = {conversionResult.inverseRate} {conversionResult.from}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT CARD: Developer Official Rate Verification & Lock */}
        <div className="gbs-bp-card">
          <div className="gbs-bp-card-header">
            <h3 className="gbs-bp-card-title">✅ Developer Official Rate Verification</h3>
          </div>
          <div className="gbs-bp-card-body">
            <form onSubmit={handleSaveOfficialRate} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <p style={{ fontSize: "0.82rem", color: "#475569", margin: 0, lineHeight: 1.45 }}>
                Verify or set an authoritative settlement rate per <strong>1 USD</strong> whenever central bank or market rates change. Every change is permanently recorded in the Rate Audit Log below.
              </p>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#4a0404" }}>Select Currency</label>
                <select value={verifyCode} onChange={(e) => handleVerifyCurrencyChange(e.target.value)}>
                  {GLOBAL_CURRENCY_CATALOG.filter((c) => c.code !== "USD").map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.flag} {c.code} — {c.name} ({c.countryName})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#4a0404" }}>
                  Verified Rate (1 USD = ? {verifyCode})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.000001"
                  required
                  value={verifyRateInput}
                  onChange={(e) => setVerifyRateInput(e.target.value)}
                  placeholder={`e.g. ${verifyCode === "GHS" ? "11.91" : "1.00"}`}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#4a0404" }}>Verification Reference / Note</label>
                <input
                  type="text"
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder="e.g. Bank of Ghana daily interbank rate verified"
                />
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "4px" }}>
                <button type="submit" className="gbs-bp-btn-gold" disabled={savingVerify}>
                  {savingVerify ? "Saving..." : "✅ Verify & Save Official Rate"}
                </button>
                {(snapshot?.currencies || []).some((c) => c.code === verifyCode && c.isDeveloperVerifiedOverride) && (
                  <button
                    type="button"
                    className="gbs-bp-btn-outline"
                    disabled={savingVerify}
                    onClick={() => handleClearOverride(verifyCode)}
                  >
                    ↩ Restore Market Rate
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* FULL ORGANIZED EXCHANGE RATES MATRIX TABLE (ALL 38 CURRENCIES) */}
      <div className="gbs-bp-card">
        <div className="gbs-bp-card-header">
          <h3 className="gbs-bp-card-title">📊 Verified Global Exchange Rates Table (All Countries)</h3>
          <input
            type="search"
            value={matrixSearch}
            onChange={(e) => setMatrixSearch(e.target.value)}
            placeholder="Filter by country, currency code, or symbol..."
            aria-label="Filter currencies"
            style={{
              background: "#ffffff",
              color: "#161925",
              border: "1.5px solid #d4af37",
              borderRadius: "8px",
              padding: "6px 12px",
              fontSize: "0.82rem",
              minWidth: "240px"
            }}
          />
        </div>
        <div className="gbs-bp-card-body" style={{ padding: "14px" }}>
          {loadingRates && !snapshot ? (
            <div style={{ padding: "24px", textAlign: "center", color: "#5b6577", fontWeight: 600 }}>
              Loading global exchange rate matrix...
            </div>
          ) : (
            <div className="gbs-bp-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Country</th>
                    <th>Currency</th>
                    <th>Symbol</th>
                    <th>1 USD =</th>
                    <th>1 Unit = USD</th>
                    <th>1 Unit = GHS (Cedis)</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {currencyRows.map((row) => (
                    <tr key={row.code}>
                      <td>
                        <strong>{row.flag} {row.countryName}</strong>
                      </td>
                      <td>
                        <strong>{row.code}</strong> — {row.name}
                      </td>
                      <td>{row.symbol}</td>
                      <td className="bp-mono" style={{ fontWeight: 800, color: "#4a0404" }}>
                        {Number(row.ratePerUsd).toLocaleString("en-US", { maximumFractionDigits: 4 })} {row.code}
                      </td>
                      <td className="bp-mono">
                        $ {Number(row.usdPerUnit).toFixed(4)}
                      </td>
                      <td className="bp-mono" style={{ fontWeight: 700 }}>
                        GH₵ {Number(row.ghsPerUnit).toFixed(4)}
                      </td>
                      <td>
                        {row.isDeveloperVerifiedOverride ? (
                          <span className="gbs-bp-badge gold">Developer Official</span>
                        ) : (
                          <span className="gbs-bp-badge approved">Verified Active</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="gbs-bp-btn-outline"
                            style={{ padding: "4px 9px", minHeight: "30px", fontSize: "0.75rem" }}
                            onClick={() => {
                              setFromCurrency("USD");
                              setToCurrency(row.code);
                              runConversion(amount, "USD", row.code);
                            }}
                          >
                            Convert
                          </button>
                          {row.code !== "USD" && (
                            <button
                              type="button"
                              className="gbs-bp-btn-outline"
                              style={{ padding: "4px 9px", minHeight: "30px", fontSize: "0.75rem" }}
                              onClick={() => handleVerifyCurrencyChange(row.code)}
                            >
                              Verify Rate
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {currencyRows.length === 0 && (
                    <tr>
                      <td colSpan={8} style={{ textAlign: "center", padding: "20px", color: "#5b6577" }}>
                        No currency matches "{matrixSearch}".
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* RATE VERIFICATION & CHANGE AUDIT LOG */}
      <div className="gbs-bp-card">
        <div className="gbs-bp-card-header">
          <h3 className="gbs-bp-card-title">🕒 Rate Verification &amp; Update Audit History</h3>
          <span className="gbs-bp-badge maroon" style={{ background: "#ffffff", color: "#4a0404" }}>
            {(snapshot?.rateHistory || []).length} Recorded Event(s)
          </span>
        </div>
        <div className="gbs-bp-card-body" style={{ padding: "14px" }}>
          {(snapshot?.rateHistory || []).length === 0 ? (
            <p style={{ margin: 0, fontSize: "0.84rem", color: "#5b6577" }}>
              No rate refreshes or manual verifications recorded yet. Click <strong>Fetch &amp; Verify Latest Live Rates</strong> or verify an official rate above to record the first audit entry.
            </p>
          ) : (
            <div className="gbs-bp-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Event Type</th>
                    <th>Details</th>
                    <th>Verified By</th>
                  </tr>
                </thead>
                <tbody>
                  {(snapshot?.rateHistory || []).slice(0, 20).map((entry, idx) => (
                    <tr key={entry.id || idx}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {entry.timestamp ? new Date(entry.timestamp).toLocaleString() : "—"}
                      </td>
                      <td>
                        <span className={`gbs-bp-badge ${entry.action === "DEVELOPER_RATE_VERIFIED" ? "gold" : "approved"}`}>
                          {entry.action}
                        </span>
                      </td>
                      <td>
                        {entry.currencyCode
                          ? `${entry.currencyCode}: ${entry.previousRate ?? "—"} → ${entry.newRate ?? "Market"} ${entry.note ? `(${entry.note})` : ""}`
                          : `Live market sync (${entry.changedCount ?? 0} currency rate change(s))`}
                      </td>
                      <td>{entry.actor || "System Developer"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
