import React, { useState, useEffect, useCallback, useMemo } from "react";
import { io } from "socket.io-client";
import { getApiBaseUrl } from "../../../api/client/apiConfig";
import { updateOnboardingRates } from "../../../utils/pricingEngine";

/**
 * Developer Control Center — Live All-Tenants Student Growth & Exact Billing Ledger
 * + Official System Policy & Student-Based Pricing Policy Increment Broadcast Engine
 *
 * Strictly LIVE_PRODUCTION: zero fake data, zero tooltips, exact server API responses.
 */
export default function DeveloperTenantBillingAndPolicyPanel({ devFetch, onBroadcastComplete }) {
  const apiBase = useMemo(() => {
    const base = typeof getApiBaseUrl === "function" ? getApiBaseUrl() : "/api/v1";
    return `${String(base).replace(/\/+$/, "")}/dev-control`;
  }, []);

  const [subView, setSubView] = useState("ledger"); // "ledger" | "policy_broadcast"
  const [ledger, setLedger] = useState(null);
  const [broadcasts, setBroadcasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusBanner, setStatusBanner] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("ALL");
  const [expandedTenantId, setExpandedTenantId] = useState(null);
  const [expandedBroadcastId, setExpandedBroadcastId] = useState(null);

  // Policy Broadcast & Student-Based Rate Increment Form State
  const [policyCategory, setPolicyCategory] = useState("STUDENT_PRICING_INCREMENT");
  const [targetScope, setTargetScope] = useState("ALL_TENANTS");
  const [targetTier, setTargetTier] = useState("ALL");
  const [selectedTenantCodes, setSelectedTenantCodes] = useState([]);
  const [title, setTitle] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [urgency, setUrgency] = useState("CRITICAL");
  const [messageBody, setMessageBody] = useState("");
  const [applyRatesLive, setApplyRatesLive] = useState(true);
  const [sendSms, setSendSms] = useState(false);
  const [submittingBroadcast, setSubmittingBroadcast] = useState(false);

  const [proposedRates, setProposedRates] = useState({
    JHS: "3",
    SHS: "5",
    TVET: "10",
    UNIVERSITY: "10"
  });

  const authedFetch = useCallback(
    async (url, options = {}) => {
      if (typeof devFetch === "function") {
        return devFetch(url, options);
      }
      const token =
        sessionStorage.getItem("gbs_dev_token") ||
        localStorage.getItem("gbs_dev_token") ||
        localStorage.getItem("gbs_token") ||
        "";
      return fetch(url, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.headers || {})
        }
      });
    },
    [devFetch]
  );

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setErrorMsg("");
      try {
        const [ledgerRes, bcRes] = await Promise.all([
          authedFetch(`${apiBase}/tenants-billing-ledger`),
          authedFetch(`${apiBase}/policy-broadcasts`)
        ]);

        const ledgerJson = await ledgerRes.json().catch(() => ({}));
        const bcJson = await bcRes.json().catch(() => ({}));

        if (!ledgerRes.ok) {
          throw new Error(ledgerJson?.message || `Failed to load tenants billing ledger (HTTP ${ledgerRes.status}).`);
        }

        const ledgerData = ledgerJson?.data || null;
        setLedger(ledgerData);

        if (ledgerData?.policy?.rates) {
          const r = ledgerData.policy.rates;
          updateOnboardingRates(r);
          setProposedRates((prev) => {
            if (!silent) {
              return {
                JHS: String(r.JHS ?? 3),
                SHS: String(r.SHS ?? 5),
                TVET: String(r.TVET ?? 10),
                UNIVERSITY: String(r.UNIVERSITY ?? 10)
              };
            }
            return prev;
          });
        }

        if (bcRes.ok && Array.isArray(bcJson?.data?.broadcasts)) {
          setBroadcasts(bcJson.data.broadcasts);
        }
      } catch (err) {
        setErrorMsg(err?.message || "Unable to load Developer Tenants Billing & Policy ledger.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [apiBase, authedFetch]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Real-time Socket.IO subscription: auto-updates the instant ANY school admits a student or acknowledges a policy
  useEffect(() => {
    let socket = null;
    try {
      const origin = window.location.origin;
      socket = io(origin, { transports: ["websocket", "polling"], reconnectionAttempts: 5 });
      const handleLiveUpdate = () => {
        loadData(true);
      };
      socket.on("gbs_tenant_student_growth", handleLiveUpdate);
      socket.on("gbs_pricing_policy_updated", handleLiveUpdate);
      socket.on("gbs_policy_broadcast_acknowledged", handleLiveUpdate);
      socket.on("gbs_developer_policy_broadcast", handleLiveUpdate);
    } catch { }
    return () => {
      try {
        socket?.disconnect();
      } catch { }
    };
  }, [loadData]);

  const tenants = useMemo(() => (Array.isArray(ledger?.tenants) ? ledger.tenants : []), [ledger]);
  const summary = ledger?.summary || {};
  const activeRates = ledger?.policy?.rates || { JHS: 3, SHS: 5, TVET: 10, UNIVERSITY: 10 };

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((t) => {
      if (tierFilter !== "ALL" && String(t.tierKey || "").toUpperCase() !== tierFilter) {
        return false;
      }
      if (!q) return true;
      return (
        String(t.tenantName || "").toLowerCase().includes(q) ||
        String(t.tenantCode || "").toLowerCase().includes(q) ||
        String(t.headmasterName || "").toLowerCase().includes(q) ||
        String(t.headmasterEmail || "").toLowerCase().includes(q) ||
        String(t.tierLabel || "").toLowerCase().includes(q)
      );
    });
  }, [tenants, searchQuery, tierFilter]);

  const targetAudienceTenants = useMemo(() => {
    if (targetScope === "INSTITUTION_TIER" && targetTier !== "ALL") {
      return tenants.filter((t) => String(t.tierKey || "").toUpperCase() === targetTier);
    }
    if (targetScope === "SELECTED_TENANTS") {
      return tenants.filter((t) => selectedTenantCodes.includes(String(t.tenantCode)));
    }
    return tenants;
  }, [tenants, targetScope, targetTier, selectedTenantCodes]);

  const rateImpactPreview = useMemo(() => {
    const pRates = {
      JHS: Math.max(0, Number(proposedRates.JHS) || activeRates.JHS),
      SHS: Math.max(0, Number(proposedRates.SHS) || activeRates.SHS),
      TVET: Math.max(0, Number(proposedRates.TVET) || activeRates.TVET),
      UNIVERSITY: Math.max(0, Number(proposedRates.UNIVERSITY) || activeRates.UNIVERSITY)
    };
    let oldMonthly = 0;
    let newMonthly = 0;
    let totalStudentsTargeted = 0;

    for (const t of targetAudienceTenants) {
      const tier = String(t.tierKey || "JHS").toUpperCase();
      const stu = Number(t.currentBillableStudents || 0);
      totalStudentsTargeted += stu;
      oldMonthly += stu * (Number(activeRates[tier]) || 3);
      newMonthly += stu * (Number(pRates[tier]) || 3);
    }
    const oldTerm = Math.round(oldMonthly * 4 * 100) / 100;
    const newTerm = Math.round(newMonthly * 4 * 100) / 100;
    return {
      totalTenantsTargeted: targetAudienceTenants.length,
      totalStudentsTargeted,
      oldMonthly: Math.round(oldMonthly * 100) / 100,
      newMonthly: Math.round(newMonthly * 100) / 100,
      oldTerm,
      newTerm,
      termDelta: Math.round((newTerm - oldTerm) * 100) / 100
    };
  }, [targetAudienceTenants, proposedRates, activeRates]);

  const toggleSelectTenant = (code) => {
    setSelectedTenantCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const applyIncrementTemplate = () => {
    setPolicyCategory("STUDENT_PRICING_INCREMENT");
    setUrgency("CRITICAL");
    setTitle("Official Student-Based Subscription Policy Rate Adjustment Notice");
    setMessageBody(
      `Dear School Headmaster / Chancellor,\n\nPlease be officially notified of an update to the GBS School Management System student-based subscription pricing policy effective ${effectiveDate}. Institutional subscription totals remain strictly proportional to your institution's live active registered student count. Please review the updated per-student rate and projected term breakdown below and formally acknowledge receipt on your dashboard.`
    );
  };

  const handleSubmitBroadcast = async (e) => {
    e.preventDefault();
    setStatusBanner(null);

    if (!title.trim() || !messageBody.trim()) {
      setStatusBanner({
        type: "error",
        text: "Please provide both an official policy subject/title and detailed policy message before broadcasting."
      });
      return;
    }

    if (targetScope === "SELECTED_TENANTS" && selectedTenantCodes.length === 0) {
      setStatusBanner({
        type: "error",
        text: "Please select at least one registered school tenant, or switch Target Scope to All Tenant Admins."
      });
      return;
    }

    const payload = {
      title: title.trim(),
      message: messageBody.trim(),
      policyCategory,
      urgency,
      targetScope,
      targetTier,
      tenantIds: targetScope === "SELECTED_TENANTS" ? selectedTenantCodes : [],
      effectiveDate,
      sendSms
    };

    if (policyCategory === "STUDENT_PRICING_INCREMENT") {
      const rJhs = Number(proposedRates.JHS);
      const rShs = Number(proposedRates.SHS);
      const rTvet = Number(proposedRates.TVET);
      const rUni = Number(proposedRates.UNIVERSITY);
      if (![rJhs, rShs, rTvet, rUni].every((n) => Number.isFinite(n) && n > 0)) {
        setStatusBanner({
          type: "error",
          text: "All student-based policy rates (Nursery-JHS, SHS, TVET, University) must be positive numbers greater than 0."
        });
        return;
      }
      payload.newRates = { JHS: rJhs, SHS: rShs, TVET: rTvet, UNIVERSITY: rUni };
      payload.applyRatesLive = applyRatesLive;
    }

    setSubmittingBroadcast(true);
    try {
      const res = await authedFetch(`${apiBase}/policy-broadcast`, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.message || `Policy broadcast rejected by server (HTTP ${res.status}).`);
      }

      if (json?.data?.policy?.rates) {
        updateOnboardingRates(json.data.policy.rates);
      }

      setStatusBanner({
        type: "success",
        text: json?.message || "Policy update broadcast successfully to all targeted Tenant Admins."
      });
      setTitle("");
      setMessageBody("");
      await loadData(false);
      if (typeof onBroadcastComplete === "function") {
        onBroadcastComplete(json?.data);
      }
    } catch (err) {
      setStatusBanner({
        type: "error",
        text: err?.message || "Failed to send policy broadcast."
      });
    } finally {
      setSubmittingBroadcast(false);
    }
  };

  const fmtGhs = (val) =>
    `GH₵ ${Number(val || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Executive Header Strip */}
      <div
        style={{
          background: "linear-gradient(135deg, #4A0404 0%, #2D0303 100%)",
          color: "#FFFFFF",
          borderRadius: "16px",
          padding: "22px 26px",
          border: "2px solid #D4AF37",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "16px"
        }}
      >
        <div>
          <h2 style={{ margin: 0, color: "#FDE68A", fontSize: "1.45rem", fontWeight: 800 }}>
            Live Tenant Student Growth, Exact Billing &amp; Policy Broadcast Center
          </h2>
          <p style={{ margin: "6px 0 0", color: "#F8FAFC", fontSize: "0.96rem" }}>
            Track every onboarded school&apos;s live student count as admissions grow, inspect exact payable amounts in real time, and broadcast governing policy or student-rate increments to all Tenant Admins.
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
          <button
            type="button"
            onClick={() => setSubView("ledger")}
            style={{
              padding: "10px 18px",
              borderRadius: "10px",
              fontWeight: 700,
              cursor: "pointer",
              border: "2px solid #D4AF37",
              background: subView === "ledger" ? "#D4AF37" : "rgba(255,255,255,0.12)",
              color: subView === "ledger" ? "#1A0505" : "#FFFFFF"
            }}
          >
            Tenants Student Billing Ledger ({tenants.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("policy_broadcast")}
            style={{
              padding: "10px 18px",
              borderRadius: "10px",
              fontWeight: 700,
              cursor: "pointer",
              border: "2px solid #D4AF37",
              background: subView === "policy_broadcast" ? "#D4AF37" : "rgba(255,255,255,0.12)",
              color: subView === "policy_broadcast" ? "#1A0505" : "#FFFFFF"
            }}
          >
            Broadcast Policy / Rate Increment ({broadcasts.length})
          </button>
          <button
            type="button"
            onClick={() => loadData(false)}
            disabled={loading}
            style={{
              padding: "10px 16px",
              borderRadius: "10px",
              fontWeight: 700,
              cursor: "pointer",
              border: "1px solid rgba(255,255,255,0.45)",
              background: "rgba(255,255,255,0.14)",
              color: "#FFFFFF"
            }}
          >
            {loading ? "Syncing..." : "Refresh Live Counts"}
          </button>
        </div>
      </div>

      {/* Active Policy Rates Strip */}
      <div
        style={{
          background: "#FFFBEB",
          border: "1.5px solid #D4AF37",
          borderRadius: "12px",
          padding: "14px 20px",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          color: "#111827"
        }}
      >
        <div style={{ fontWeight: 700, color: "#4A0404", fontSize: "0.98rem" }}>
          Active Student-Based Policy Rates ({ledger?.policy?.policyVersion || "v2026.1"} • Effective {ledger?.policy?.effectiveDate || "2026-01-01"}):
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "0.94rem", fontWeight: 700 }}>
          <span style={{ background: "#FFFFFF", border: "1px solid #D4AF37", padding: "5px 12px", borderRadius: "8px", color: "#4A0404" }}>
            Nursery–JHS: GH₵ {activeRates.JHS}/mo (GH₵ {Number(activeRates.JHS) * 4}/term)
          </span>
          <span style={{ background: "#FFFFFF", border: "1px solid #D4AF37", padding: "5px 12px", borderRadius: "8px", color: "#4A0404" }}>
            SHS: GH₵ {activeRates.SHS}/mo (GH₵ {Number(activeRates.SHS) * 4}/term)
          </span>
          <span style={{ background: "#FFFFFF", border: "1px solid #D4AF37", padding: "5px 12px", borderRadius: "8px", color: "#4A0404" }}>
            TVET: GH₵ {activeRates.TVET}/mo (GH₵ {Number(activeRates.TVET) * 4}/sem)
          </span>
          <span style={{ background: "#FFFFFF", border: "1px solid #D4AF37", padding: "5px 12px", borderRadius: "8px", color: "#4A0404" }}>
            University: GH₵ {activeRates.UNIVERSITY}/mo (GH₵ {Number(activeRates.UNIVERSITY) * 4}/sem)
          </span>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            background: "#FEF2F2",
            border: "1.5px solid #B91C1C",
            color: "#991B1B",
            padding: "14px 18px",
            borderRadius: "10px",
            fontWeight: 700,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px"
          }}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => loadData(false)}
            style={{
              background: "#991B1B",
              color: "#FFFFFF",
              border: "none",
              padding: "6px 14px",
              borderRadius: "8px",
              fontWeight: 700,
              cursor: "pointer"
            }}
          >
            Retry
          </button>
        </div>
      )}

      {statusBanner && (
        <div
          style={{
            background: statusBanner.type === "error" ? "#FEF2F2" : "#ECFDF5",
            border: `1.5px solid ${statusBanner.type === "error" ? "#B91C1C" : "#047857"}`,
            color: statusBanner.type === "error" ? "#991B1B" : "#065F46",
            padding: "14px 18px",
            borderRadius: "10px",
            fontWeight: 700
          }}
        >
          {statusBanner.text}
        </div>
      )}

      {/* Executive Summary KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
        <div style={{ background: "#FFFFFF", border: "1.5px solid #E5D9C3", borderBottom: "4px solid #4A0404", borderRadius: "14px", padding: "18px" }}>
          <div style={{ fontSize: "0.88rem", color: "#4B5563", fontWeight: 700 }}>Total Registered Tenants</div>
          <div style={{ fontSize: "1.9rem", fontWeight: 800, color: "#4A0404", marginTop: "6px" }}>
            {Number(summary.totalTenants || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "0.86rem", color: "#047857", fontWeight: 700, marginTop: "4px" }}>
            {summary.activeTenants || 0} Active • {summary.trialTenants || 0} On Free Term Trial
          </div>
        </div>

        <div style={{ background: "#FFFFFF", border: "1.5px solid #E5D9C3", borderBottom: "4px solid #D4AF37", borderRadius: "14px", padding: "18px" }}>
          <div style={{ fontSize: "0.88rem", color: "#4B5563", fontWeight: 700 }}>Total Live Billable Students</div>
          <div style={{ fontSize: "1.9rem", fontWeight: 800, color: "#111827", marginTop: "6px" }}>
            {Number(summary.totalBillableStudents || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "0.86rem", color: "#047857", fontWeight: 700, marginTop: "4px" }}>
            Onboarded: {Number(summary.totalOnboardedStudents || 0).toLocaleString()} • Growth: +{Number(summary.totalStudentGrowth || 0).toLocaleString()}
          </div>
        </div>

        <div style={{ background: "#FFFFFF", border: "1.5px solid #E5D9C3", borderBottom: "4px solid #047857", borderRadius: "14px", padding: "18px" }}>
          <div style={{ fontSize: "0.88rem", color: "#4B5563", fontWeight: 700 }}>Total Monthly Payable (All Tenants)</div>
          <div style={{ fontSize: "1.7rem", fontWeight: 800, color: "#047857", marginTop: "6px" }}>
            {fmtGhs(summary.totalMonthlyPayableGhs)}
          </div>
          <div style={{ fontSize: "0.86rem", color: "#92400E", fontWeight: 700, marginTop: "4px" }}>
            Growth Add-On: +{fmtGhs(summary.totalGrowthMonthlyAdditionalGhs)} / mo
          </div>
        </div>

        <div style={{ background: "#FFFFFF", border: "1.5px solid #E5D9C3", borderBottom: "4px solid #4A0404", borderRadius: "14px", padding: "18px" }}>
          <div style={{ fontSize: "0.88rem", color: "#4B5563", fontWeight: 700 }}>Total 4-Month Term / Semester Bill</div>
          <div style={{ fontSize: "1.7rem", fontWeight: 800, color: "#4A0404", marginTop: "6px" }}>
            {fmtGhs(summary.totalTerm4MonthsPayableGhs)}
          </div>
          <div style={{ fontSize: "0.86rem", color: "#0369A1", fontWeight: 700, marginTop: "4px" }}>
            12-Mo Annual (10% off): {fmtGhs(summary.totalAnnualPayableGhs)}
          </div>
        </div>
      </div>

      {/* SUBVIEW 1: LIVE TENANTS STUDENT GROWTH & BILLING LEDGER */}
      {subView === "ledger" && (
        <div style={{ background: "#FFFFFF", border: "1.5px solid #E5D9C3", borderRadius: "16px", padding: "20px" }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              marginBottom: "16px"
            }}
          >
            <div>
              <h3 style={{ margin: 0, color: "#4A0404", fontSize: "1.2rem", fontWeight: 800 }}>
                All Registered Tenants — Student Population Growth &amp; Exact Payable Breakdown
              </h3>
              <p style={{ margin: "4px 0 0", color: "#374151", fontSize: "0.92rem" }}>
                Updates automatically whenever a school onboards, registers new students, or approves admissions.
                {ledger?.generatedAt ? ` Last synced: ${new Date(ledger.generatedAt).toLocaleTimeString()}` : ""}
              </p>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tenant name, code, Headmaster..."
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "1.5px solid #CBD5E1",
                  minWidth: "240px",
                  color: "#111827",
                  background: "#FFFFFF"
                }}
              />
              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value)}
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "1.5px solid #CBD5E1",
                  color: "#111827",
                  background: "#FFFFFF",
                  fontWeight: 700
                }}
              >
                <option value="ALL">All Institution Tiers</option>
                <option value="JHS">Nursery – JHS</option>
                <option value="SHS">Senior High (SHS)</option>
                <option value="TVET">Technical / TVET</option>
                <option value="UNIVERSITY">University / Tertiary</option>
              </select>
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "1080px" }}>
              <thead>
                <tr style={{ background: "#4A0404", color: "#FFFFFF", textAlign: "left" }}>
                  <th style={{ padding: "12px", fontWeight: 800 }}>Tenant School &amp; Admin</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>Tier &amp; Rate</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>At Onboarding</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>Live Students</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>Growth (+New)</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>Monthly Bill</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>4-Mo Term Bill</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>Growth Add-On (Term)</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>Annual (12 Mo)</th>
                  <th style={{ padding: "12px", fontWeight: 800 }}>Status &amp; Details</th>
                </tr>
              </thead>
              <tbody>
                {filteredTenants.length === 0 ? (
                  <tr>
                    <td colSpan={10} style={{ padding: "24px", textAlign: "center", color: "#4B5563", fontWeight: 700 }}>
                      {loading ? "Loading live tenant billing ledger..." : "No registered tenants match your search filter."}
                    </td>
                  </tr>
                ) : (
                  filteredTenants.map((t) => {
                    const isExpanded = expandedTenantId === `${t.tenantId}_${t.tenantCode}`;
                    return (
                      <React.Fragment key={`${t.tenantId}_${t.tenantCode}`}>
                        <tr style={{ borderBottom: "1px solid #E5E7EB", background: isExpanded ? "#FFFBEB" : "#FFFFFF" }}>
                          <td style={{ padding: "12px", color: "#111827" }}>
                            <div style={{ fontWeight: 800, color: "#4A0404" }}>{t.tenantName}</div>
                            <div style={{ fontSize: "0.86rem", color: "#374151" }}>
                              Code: <strong>{t.tenantCode}</strong> • {t.countryFlag} {t.countryName}
                            </div>
                            <div style={{ fontSize: "0.84rem", color: "#4B5563" }}>
                              Admin: {t.headmasterName}{t.headmasterEmail ? ` (${t.headmasterEmail})` : ""}
                            </div>
                          </td>
                          <td style={{ padding: "12px", color: "#111827" }}>
                            <div style={{ fontWeight: 700 }}>{t.tierLabel}</div>
                            <div style={{ fontSize: "0.86rem", color: "#92400E", fontWeight: 700 }}>
                              GH₵ {t.ratePerStudentMonthlyGhs}/stu/mo
                            </div>
                          </td>
                          <td style={{ padding: "12px", fontWeight: 700, color: "#374151" }}>
                            {Number(t.onboardedStudents || 0).toLocaleString()}
                            <div style={{ fontSize: "0.82rem", color: "#6B7280" }}>
                              {fmtGhs(t.onboardingTermAmountGhs)} / term
                            </div>
                          </td>
                          <td style={{ padding: "12px", fontWeight: 800, fontSize: "1.08rem", color: "#111827" }}>
                            {Number(t.currentBillableStudents || 0).toLocaleString()}
                            <div style={{ fontSize: "0.8rem", color: "#6B7280", fontWeight: 600 }}>
                              DB Records: {Number(t.liveDbStudents || 0).toLocaleString()}
                            </div>
                          </td>
                          <td style={{ padding: "12px" }}>
                            <span
                              style={{
                                display: "inline-block",
                                padding: "4px 10px",
                                borderRadius: "999px",
                                fontWeight: 800,
                                fontSize: "0.88rem",
                                background: t.studentGrowthDelta > 0 ? "#DCFCE7" : "#F3F4F6",
                                color: t.studentGrowthDelta > 0 ? "#065F46" : "#374151",
                                border: `1px solid ${t.studentGrowthDelta > 0 ? "#10B981" : "#CBD5E1"}`
                              }}
                            >
                              +{Number(t.studentGrowthDelta || 0).toLocaleString()} ({t.growthPercent || 0}%)
                            </span>
                          </td>
                          <td style={{ padding: "12px", fontWeight: 800, color: "#111827" }}>
                            {fmtGhs(t.currentMonthlyAmountGhs)}
                          </td>
                          <td style={{ padding: "12px", fontWeight: 800, color: "#4A0404" }}>
                            {fmtGhs(t.currentTerm4MonthsAmountGhs)}
                            {t.currencyCode && t.currencyCode !== "GHS" && (
                              <div style={{ fontSize: "0.82rem", color: "#0369A1" }}>{t.formattedTermLocalAmount}</div>
                            )}
                          </td>
                          <td style={{ padding: "12px", fontWeight: 800, color: t.growthAdditionalTermGhs > 0 ? "#047857" : "#6B7280" }}>
                            +{fmtGhs(t.growthAdditionalTermGhs)}
                          </td>
                          <td style={{ padding: "12px", fontWeight: 700, color: "#111827" }}>
                            {fmtGhs(t.currentAnnual12MonthsAmountGhs)}
                          </td>
                          <td style={{ padding: "12px" }}>
                            <div
                              style={{
                                display: "inline-block",
                                padding: "3px 9px",
                                borderRadius: "6px",
                                fontSize: "0.82rem",
                                fontWeight: 800,
                                background: t.status === "ACTIVE" ? "#DCFCE7" : "#FEE2E2",
                                color: t.status === "ACTIVE" ? "#065F46" : "#991B1B",
                                marginBottom: "6px"
                              }}
                            >
                              {t.status} {t.isTrial ? "• TRIAL" : ""}
                            </div>
                            <div>
                              <button
                                type="button"
                                onClick={() => setExpandedTenantId(isExpanded ? null : `${t.tenantId}_${t.tenantCode}`)}
                                style={{
                                  padding: "5px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid #4A0404",
                                  background: "#FFFFFF",
                                  color: "#4A0404",
                                  fontWeight: 700,
                                  fontSize: "0.82rem",
                                  cursor: "pointer"
                                }}
                              >
                                {isExpanded ? "Hide Details" : "Full Breakdown"}
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr style={{ background: "#FFFBEB", borderBottom: "2px solid #D4AF37" }}>
                            <td colSpan={10} style={{ padding: "16px 20px", color: "#111827" }}>
                              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
                                <div style={{ background: "#FFFFFF", border: "1px solid #E5D9C3", borderRadius: "10px", padding: "12px" }}>
                                  <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "6px" }}>Discounted Multi-Month Plans</div>
                                  <div style={{ fontSize: "0.9rem" }}>3 Months (3% off): <strong>{fmtGhs(t.current3MonthsAmountGhs)}</strong></div>
                                  <div style={{ fontSize: "0.9rem" }}>6 Months (5% off): <strong>{fmtGhs(t.current6MonthsAmountGhs)}</strong></div>
                                  <div style={{ fontSize: "0.9rem" }}>9 Months (7% off): <strong>{fmtGhs(t.current9MonthsAmountGhs)}</strong></div>
                                  <div style={{ fontSize: "0.9rem" }}>12 Months (10% off): <strong>{fmtGhs(t.currentAnnual12MonthsAmountGhs)}</strong></div>
                                </div>
                                <div style={{ background: "#FFFFFF", border: "1px solid #E5D9C3", borderRadius: "10px", padding: "12px" }}>
                                  <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "6px" }}>Payment Reconciliation</div>
                                  <div style={{ fontSize: "0.9rem" }}>Plan: <strong>{t.subscriptionPlan}</strong></div>
                                  <div style={{ fontSize: "0.9rem" }}>Verified Paid to Date: <strong style={{ color: "#047857" }}>{fmtGhs(t.totalPaidGhs)}</strong></div>
                                  <div style={{ fontSize: "0.9rem" }}>Estimated Term Balance Due: <strong style={{ color: "#B91C1C" }}>{fmtGhs(t.outstandingTermDueGhs)}</strong></div>
                                  <div style={{ fontSize: "0.9rem" }}>Headmaster Contact: <strong>{t.headmasterPhone || "Not recorded"}</strong></div>
                                </div>
                                <div style={{ background: "#FFFFFF", border: "1px solid #E5D9C3", borderRadius: "10px", padding: "12px" }}>
                                  <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "6px" }}>Recent Student Additions ({t.trackedAdditionsCount || 0})</div>
                                  {Array.isArray(t.recentStudentGrowthEvents) && t.recentStudentGrowthEvents.length > 0 ? (
                                    t.recentStudentGrowthEvents.map((ev) => (
                                      <div key={ev.id} style={{ fontSize: "0.86rem", marginBottom: "4px" }}>
                                        • <strong>{ev.studentName}</strong> ({ev.source}) — {new Date(ev.addedAt).toLocaleString()}
                                      </div>
                                    ))
                                  ) : (
                                    <div style={{ fontSize: "0.88rem", color: "#4B5563" }}>
                                      No post-onboarding additions logged yet. Count updates automatically when this school admits or registers students.
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBVIEW 2: POLICY UPDATES & STUDENT-BASED PRICING INCREMENT BROADCAST CENTER */}
      {subView === "policy_broadcast" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: "20px", alignItems: "start" }}>
          {/* Composer Card */}
          <form
            onSubmit={handleSubmitBroadcast}
            style={{
              background: "#FFFFFF",
              border: "1.5px solid #E5D9C3",
              borderRadius: "16px",
              padding: "22px",
              display: "flex",
              flexDirection: "column",
              gap: "14px"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <h3 style={{ margin: 0, color: "#4A0404", fontSize: "1.2rem", fontWeight: 800 }}>
                Broadcast Policy Update to All Tenant Admins
              </h3>
              <button
                type="button"
                onClick={applyIncrementTemplate}
                style={{
                  padding: "6px 12px",
                  borderRadius: "8px",
                  border: "1.5px solid #D4AF37",
                  background: "#FFFBEB",
                  color: "#4A0404",
                  fontWeight: 700,
                  cursor: "pointer",
                  fontSize: "0.86rem"
                }}
              >
                Load Student-Rate Increment Template
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <div>
                <label style={{ display: "block", fontWeight: 700, color: "#111827", marginBottom: "5px" }}>Policy Category</label>
                <select
                  value={policyCategory}
                  onChange={(e) => setPolicyCategory(e.target.value)}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", color: "#111827", background: "#FFFFFF", fontWeight: 700 }}
                >
                  <option value="STUDENT_PRICING_INCREMENT">Student-Based Policy Rate Increment</option>
                  <option value="SYSTEM_POLICY_UPDATE">System Governance Policy Update</option>
                  <option value="SUBSCRIPTION_TERMS">Subscription Terms &amp; Billing Rules</option>
                  <option value="SECURITY_COMPLIANCE">Security &amp; Compliance Directive</option>
                  <option value="GENERAL_NOTICE">General Developer Notice</option>
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontWeight: 700, color: "#111827", marginBottom: "5px" }}>Effective Date</label>
                <input
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", color: "#111827", background: "#FFFFFF" }}
                />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <div>
                <label style={{ display: "block", fontWeight: 700, color: "#111827", marginBottom: "5px" }}>Target Audience</label>
                <select
                  value={targetScope}
                  onChange={(e) => setTargetScope(e.target.value)}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", color: "#111827", background: "#FFFFFF", fontWeight: 700 }}
                >
                  <option value="ALL_TENANTS">ALL Tenant Admins ({tenants.length} Schools)</option>
                  <option value="INSTITUTION_TIER">Filter by Institution Tier</option>
                  <option value="SELECTED_TENANTS">Select Specific Schools</option>
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontWeight: 700, color: "#111827", marginBottom: "5px" }}>Priority Level</label>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value)}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", color: "#111827", background: "#FFFFFF", fontWeight: 700 }}
                >
                  <option value="CRITICAL">CRITICAL (Mandatory Policy Acknowledgment)</option>
                  <option value="HIGH">HIGH (Official Executive Directive)</option>
                  <option value="NORMAL">NORMAL (Standard Policy Update)</option>
                </select>
              </div>
            </div>

            {targetScope === "INSTITUTION_TIER" && (
              <div>
                <label style={{ display: "block", fontWeight: 700, color: "#111827", marginBottom: "5px" }}>Institution Tier</label>
                <select
                  value={targetTier}
                  onChange={(e) => setTargetTier(e.target.value)}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", color: "#111827", background: "#FFFFFF" }}
                >
                  <option value="ALL">All Tiers</option>
                  <option value="JHS">Nursery – JHS Only</option>
                  <option value="SHS">Senior High (SHS) Only</option>
                  <option value="TVET">Technical / TVET Only</option>
                  <option value="UNIVERSITY">University / Tertiary Only</option>
                </select>
              </div>
            )}

            {targetScope === "SELECTED_TENANTS" && (
              <div style={{ border: "1px solid #CBD5E1", borderRadius: "10px", padding: "10px", maxHeight: "150px", overflowY: "auto", background: "#F9FAFB" }}>
                <div style={{ fontWeight: 700, fontSize: "0.88rem", marginBottom: "6px", color: "#4A0404" }}>
                  Select Target Tenant Admins ({selectedTenantCodes.length} selected):
                </div>
                {tenants.map((t) => (
                  <label key={t.tenantCode} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "4px 0", cursor: "pointer", color: "#111827", fontSize: "0.9rem" }}>
                    <input
                      type="checkbox"
                      checked={selectedTenantCodes.includes(String(t.tenantCode))}
                      onChange={() => toggleSelectTenant(String(t.tenantCode))}
                    />
                    <span>
                      <strong>{t.tenantName}</strong> ({t.tenantCode}) — {t.currentBillableStudents} students
                    </span>
                  </label>
                ))}
              </div>
            )}

            {/* Student-Based Policy Rate Increment Box */}
            {policyCategory === "STUDENT_PRICING_INCREMENT" && (
              <div style={{ background: "#FFFBEB", border: "1.5px solid #D4AF37", borderRadius: "12px", padding: "14px" }}>
                <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "10px", fontSize: "0.98rem" }}>
                  Student-Based Policy Rate Adjustment (GH₵ / Student / Month)
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "10px" }}>
                  {[
                    { key: "JHS", label: "Nursery – JHS" },
                    { key: "SHS", label: "Senior High (SHS)" },
                    { key: "TVET", label: "Technical / TVET" },
                    { key: "UNIVERSITY", label: "University / Tertiary" }
                  ].map((item) => (
                    <div key={item.key}>
                      <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "#374151", marginBottom: "4px" }}>
                        {item.label} (Current: GH₵ {activeRates[item.key]})
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0.5"
                        value={proposedRates[item.key]}
                        onChange={(e) => setProposedRates((p) => ({ ...p, [item.key]: e.target.value }))}
                        style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", border: "1.5px solid #D4AF37", color: "#111827", background: "#FFFFFF", fontWeight: 800 }}
                      />
                    </div>
                  ))}
                </div>

                {/* Live Impact Projection */}
                <div style={{ marginTop: "12px", padding: "10px 12px", background: "#FFFFFF", borderRadius: "8px", border: "1px solid #E5D9C3", fontSize: "0.88rem", color: "#111827" }}>
                  <div>
                    <strong>Projected Impact across {rateImpactPreview.totalTenantsTargeted} Targeted School(s) ({rateImpactPreview.totalStudentsTargeted.toLocaleString()} students):</strong>
                  </div>
                  <div style={{ marginTop: "4px" }}>
                    Monthly Total: <strong>{fmtGhs(rateImpactPreview.oldMonthly)}</strong> → <strong style={{ color: "#4A0404" }}>{fmtGhs(rateImpactPreview.newMonthly)}</strong>
                  </div>
                  <div>
                    4-Month Term Total: <strong>{fmtGhs(rateImpactPreview.oldTerm)}</strong> → <strong style={{ color: "#047857" }}>{fmtGhs(rateImpactPreview.newTerm)}</strong>{" "}
                    ({rateImpactPreview.termDelta >= 0 ? "+" : ""}{fmtGhs(rateImpactPreview.termDelta)})
                  </div>
                </div>

                <label style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "10px", fontWeight: 700, color: "#4A0404", cursor: "pointer", fontSize: "0.9rem" }}>
                  <input
                    type="checkbox"
                    checked={applyRatesLive}
                    onChange={(e) => setApplyRatesLive(e.target.checked)}
                  />
                  <span>Apply updated student-based rates live across the entire system immediately</span>
                </label>
              </div>
            )}

            <div>
              <label style={{ display: "block", fontWeight: 700, color: "#111827", marginBottom: "5px" }}>Policy Update Title / Subject *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Official Revision of Student-Based Subscription Policy Effective Next Term"
                style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", color: "#111827", background: "#FFFFFF" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontWeight: 700, color: "#111827", marginBottom: "5px" }}>Official Policy Explanation &amp; Governing Notice *</label>
              <textarea
                rows={5}
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="Write clear official policy changes, effective dates, and instructions for all Headmasters / Chancellors..."
                style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #CBD5E1", color: "#111827", background: "#FFFFFF", resize: "vertical" }}
              />
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, color: "#111827", cursor: "pointer", fontSize: "0.9rem" }}>
              <input type="checkbox" checked={sendSms} onChange={(e) => setSendSms(e.target.checked)} />
              <span>Also dispatch Direct SMS alert to Tenant Admins with registered mobile numbers</span>
            </label>

            <button
              type="submit"
              disabled={submittingBroadcast}
              style={{
                padding: "12px 20px",
                borderRadius: "10px",
                border: "2px solid #D4AF37",
                background: "linear-gradient(135deg, #4A0404 0%, #6D0909 100%)",
                color: "#FFFFFF",
                fontWeight: 800,
                fontSize: "1rem",
                cursor: submittingBroadcast ? "not-allowed" : "pointer"
              }}
            >
              {submittingBroadcast
                ? "Broadcasting to Tenant Admins..."
                : `Send Policy Broadcast to ${targetAudienceTenants.length} Tenant Admin(s)`}
            </button>
          </form>

          {/* Broadcast History & Acknowledgment Tracker */}
          <div
            style={{
              background: "#FFFFFF",
              border: "1.5px solid #E5D9C3",
              borderRadius: "16px",
              padding: "22px",
              display: "flex",
              flexDirection: "column",
              gap: "14px"
            }}
          >
            <h3 style={{ margin: 0, color: "#4A0404", fontSize: "1.2rem", fontWeight: 800 }}>
              Sent Policy Broadcasts &amp; Admin Acknowledgments ({broadcasts.length})
            </h3>
            {broadcasts.length === 0 ? (
              <div style={{ padding: "24px", textAlign: "center", color: "#4B5563", background: "#F9FAFB", borderRadius: "10px", border: "1px dashed #CBD5E1" }}>
                No policy broadcasts have been dispatched yet. Use the form to notify all Tenant Admins of policy changes or student-based rate adjustments.
              </div>
            ) : (
              broadcasts.map((bc) => {
                const isOpen = expandedBroadcastId === bc.id;
                const recips = Array.isArray(bc.recipients) ? bc.recipients : [];
                const ackCount = recips.filter((r) => r.acknowledged).length;
                return (
                  <div
                    key={bc.id}
                    style={{
                      border: "1.5px solid #E5D9C3",
                      borderLeft: "5px solid #4A0404",
                      borderRadius: "12px",
                      padding: "14px 16px",
                      background: "#FFFDF9"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                      <div>
                        <div style={{ fontWeight: 800, color: "#4A0404", fontSize: "1rem" }}>{bc.title}</div>
                        <div style={{ fontSize: "0.84rem", color: "#4B5563", marginTop: "3px" }}>
                          {bc.policyCategory} • Effective: <strong>{bc.effectiveDate}</strong> • Sent: {new Date(bc.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <span
                        style={{
                          padding: "4px 10px",
                          borderRadius: "999px",
                          fontWeight: 800,
                          fontSize: "0.82rem",
                          background: ackCount === recips.length && recips.length > 0 ? "#DCFCE7" : "#FEF3C7",
                          color: ackCount === recips.length && recips.length > 0 ? "#065F46" : "#92400E"
                        }}
                      >
                        Acknowledged: {ackCount} / {recips.length}
                      </span>
                    </div>

                    <p style={{ margin: "10px 0", color: "#1F2937", fontSize: "0.92rem", whiteSpace: "pre-line" }}>
                      {bc.message}
                    </p>

                    {Array.isArray(bc.rateChanges) && bc.rateChanges.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                        {bc.rateChanges.map((rc) => (
                          <span
                            key={rc.tier}
                            style={{
                              background: "#FEE2E2",
                              color: "#991B1B",
                              padding: "4px 10px",
                              borderRadius: "6px",
                              fontSize: "0.84rem",
                              fontWeight: 700
                            }}
                          >
                            {rc.tier}: GH₵ {rc.previousRate} → GH₵ {rc.newRate}/stu/mo
                          </span>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedBroadcastId(isOpen ? null : bc.id)}
                      style={{
                        padding: "6px 12px",
                        borderRadius: "8px",
                        border: "1px solid #4A0404",
                        background: "#FFFFFF",
                        color: "#4A0404",
                        fontWeight: 700,
                        fontSize: "0.84rem",
                        cursor: "pointer"
                      }}
                    >
                      {isOpen ? "Hide Recipient Status" : `Inspect ${recips.length} Tenant Admin Recipient(s)`}
                    </button>

                    {isOpen && (
                      <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                        {recips.map((r) => (
                          <div
                            key={`${bc.id}_${r.tenantCode}`}
                            style={{
                              background: "#FFFFFF",
                              border: "1px solid #E5E7EB",
                              borderRadius: "8px",
                              padding: "10px 12px",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: "8px",
                              fontSize: "0.88rem"
                            }}
                          >
                            <div>
                              <strong style={{ color: "#4A0404" }}>{r.tenantName}</strong> ({r.tenantCode}) — {r.headmasterName}
                              <div style={{ fontSize: "0.82rem", color: "#4B5563" }}>
                                {r.studentCountAtBroadcast} students • Term Bill: {fmtGhs(r.previousTermAmountGhs)} → <strong>{fmtGhs(r.newTermAmountGhs)}</strong>
                              </div>
                            </div>
                            <span
                              style={{
                                padding: "4px 10px",
                                borderRadius: "6px",
                                fontWeight: 800,
                                fontSize: "0.8rem",
                                background: r.acknowledged ? "#DCFCE7" : "#FEF3C7",
                                color: r.acknowledged ? "#065F46" : "#92400E"
                              }}
                            >
                              {r.acknowledged
                                ? `Acknowledged by ${r.acknowledgedBy} (${new Date(r.acknowledgedAt).toLocaleDateString()})`
                                : "Awaiting Admin Acknowledgment"}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
