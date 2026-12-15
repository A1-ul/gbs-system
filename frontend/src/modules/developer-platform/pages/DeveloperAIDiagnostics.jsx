import React, { useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";
import { clearAuthStorage } from "../../../utils/tokenStorage";
import "./DeveloperPlatform.css";

export default function DeveloperAIDiagnostics() {
  const navigate = useNavigate();
  const [stackTrace, setStackTrace] = useState("");
  const [analysisResult, setAnalysisResult] = useState(null);
  const [blueprintReport, setBlueprintReport] = useState(null);
  const [errorNotice, setErrorNotice] = useState("");
  const [loading, setLoading] = useState(false);

  const handleAuth401 = useCallback((err) => {
    if (err?.response?.status === 401) {
      clearAuthStorage({ includeDeveloper: true });
      try {
        sessionStorage.removeItem("gbs_dev_gate_unlocked");
      } catch { }
      navigate("/developer-control-center/login", { replace: true });
      return true;
    }
    return false;
  }, [navigate]);

  const handleAnalyzeCrash = async () => {
    const cleanTrace = stackTrace.trim();
    if (cleanTrace.length < 3) {
      setErrorNotice("Please paste an actual error log, stack trace, or symptom (at least 3 characters) before running crash analysis.");
      return;
    }
    setLoading(true);
    setErrorNotice("");
    setAnalysisResult(null);
    try {
      const res = await apiClient.post("/developer-control-center/ai/analyze-crash", {
        errorLog: cleanTrace,
        stackTrace: cleanTrace
      });
      const payload = res.data?.data || res.data?.analysis || null;
      if (!payload) {
        setErrorNotice("Server returned an empty diagnostic payload.");
      } else {
        setAnalysisResult(payload);
      }
    } catch (err) {
      if (handleAuth401(err)) return;
      setErrorNotice(
        err?.response?.data?.message ||
        `Crash log analysis failed (HTTP ${err?.response?.status || "NETWORK_ERROR"}).`
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyBlueprint = async () => {
    setLoading(true);
    setErrorNotice("");
    setBlueprintReport(null);
    try {
      const res = await apiClient.get("/developer-control-center/ai/verify-blueprint");
      const payload = res.data?.data || res.data?.report || null;
      if (!payload) {
        setErrorNotice("Server returned an empty blueprint verification report.");
      } else {
        setBlueprintReport(payload);
      }
    } catch (err) {
      if (handleAuth401(err)) return;
      setErrorNotice(
        err?.response?.data?.message ||
        `Blueprint verification failed (HTTP ${err?.response?.status || "NETWORK_ERROR"}).`
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="dev-dashboard-layout" data-gbs-developer-portal="true" data-gbs-no-translate="true" translate="no">
      <header className="dev-header">
        <div className="dev-title">
          <span className="dev-badge-nav">SYSTEM DIAGNOSTICS</span>
          <h2>CRASH LOG &amp; MODULE HEALTH CHECKER</h2>
        </div>
        <div className="dev-nav">
          <button type="button" onClick={() => navigate(-1)} style={{ borderColor: "#38bdf8", color: "#38bdf8", fontWeight: "700" }}>
            ⬅ Return / Back
          </button>
          <button type="button" onClick={() => navigate("/developer-control-center/dashboard")} style={{ borderColor: "#a855f7", color: "#c084fc", fontWeight: "700" }}>
            ⚙️ Developer Control Center
          </button>
        </div>
      </header>

      <main className="dev-main">
        {/* System Diagnostics Overview Banner */}
        <section
          className="dev-hero-showcase-banner"
          style={{
            backgroundImage: `linear-gradient(135deg, rgba(15, 23, 42, 0.60), rgba(15, 23, 42, 0.78)), url('/assets/ai-diagnostics-bg.jpg')`
          }}
        >
          <div className="hero-text-block">
            <div className="hero-pill-badge">PLATFORM HEALTH &amp; LOGS</div>
            <h2>Error Log Analyzer &amp; System Module Verifier</h2>
            <p>
              Inspect live application error stack traces against the verified GBS System Memory knowledge base and audit live database &amp; deployment compliance.
            </p>
          </div>

          <div className="hero-photo-showcase-frame">
            <div className="showcase-photo-wrapper">
              <img
                src="/assets/ai-diagnostics-bg.jpg"
                alt="GBS Server Operations Laboratory"
                className="real-life-dashboard-photo"
              />
              <div className="showcase-verified-badge">
                <span className="live-camera-pulse"></span>
                <span>SYSTEM OPERATIONS</span>
              </div>
            </div>
            <div className="showcase-photo-caption">
              <span>📍 GBS Server Diagnostics &amp; Module Verification Center</span>
            </div>
          </div>
        </section>

        {errorNotice && (
          <div
            role="alert"
            style={{
              background: "rgba(185, 28, 28, 0.22)",
              border: "1.5px solid #ef4444",
              color: "#fecaca",
              padding: "12px 16px",
              borderRadius: "10px",
              marginBottom: "16px",
              fontWeight: 700,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "10px"
            }}
          >
            <span>⚠️ {errorNotice}</span>
            <button
              type="button"
              onClick={() => setErrorNotice("")}
              aria-label="Dismiss error"
              style={{ background: "none", border: "none", color: "#fecaca", fontWeight: 900, cursor: "pointer" }}
            >
              ✕
            </button>
          </div>
        )}

        <section className="telemetry-section">
          <h3>AUTOMATIC STACK TRACE &amp; CRASH DIAGNOSTICS</h3>
          <textarea
            className="dev-textarea"
            rows={5}
            placeholder="Paste crash stack trace, error log, or diagnostic code here..."
            value={stackTrace}
            onChange={(e) => setStackTrace(e.target.value)}
          />
          <button type="button" className="ctrl-btn primary" onClick={handleAnalyzeCrash} disabled={loading}>
            {loading ? "Analyzing Trace..." : "🤖 Analyze Stack Trace Against System Memory"}
          </button>

          {analysisResult && (
            <div className="ai-report-card">
              <h4>Diagnostic Result ({analysisResult.issueCode || "ANALYZED"})</h4>
              <p><strong>Memory Match:</strong> {analysisResult.matched ? "Known Recorded Incident ✅" : "New Unrecorded Signature"}</p>
              <p><strong>Root Cause:</strong> {analysisResult.rootCause || analysisResult.cause}</p>
              <p><strong>Recommended Action:</strong> {analysisResult.recommendation || analysisResult.recommendedFix}</p>
              {analysisResult.confidence != null && (
                <p><strong>Confidence:</strong> {Math.round(Number(analysisResult.confidence) * 100)}%</p>
              )}
            </div>
          )}
        </section>

        <section className="controls-section">
          <h3>MASTER BLUEPRINT STRUCTURE VERIFIER</h3>
          <button type="button" className="ctrl-btn secondary" onClick={handleVerifyBlueprint} disabled={loading}>
            {loading ? "Scanning..." : "🔍 Scan Live System Structure & Database"}
          </button>

          {blueprintReport && (
            <div className="ai-report-card">
              <h4>Live Blueprint Verification Report</h4>
              <p>
                <strong>Database Status:</strong>{" "}
                {blueprintReport.verified ? "PRODUCTION DATABASE VERIFIED ✅" : "STANDBY / ATTENTION REQUIRED ⚠️"}
              </p>
              <p><strong>Status Label:</strong> {blueprintReport.statusLabel || "VERIFIED"}</p>
              <p><strong>System Version:</strong> {blueprintReport.version || "PRODUCTION"}</p>
              <p><strong>Latest Verified Commit:</strong> <code>{blueprintReport.latestVerifiedCommit || "N/A"}</code></p>
              <p><strong>Live Bundle Hash:</strong> <code>{blueprintReport.latestLiveBundleHash || "N/A"}</code></p>
              <p>
                <strong>Registered Portals / Guarded Diagnostics:</strong>{" "}
                {blueprintReport.portalsRegistered ?? 0} portals • {blueprintReport.guardedDiagnosticsCount ?? 0} guarded incident patterns
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
