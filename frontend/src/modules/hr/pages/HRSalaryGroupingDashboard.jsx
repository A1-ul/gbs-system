import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";
import WindowControlsBar from "../../../components/common/WindowControlsBar";
import TopCenterSystemBanner from "../../../components/common/TopCenterSystemBanner";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../utils/currencyEngine";
import { clearAuthStorage } from "../../../utils/tokenStorage";
import "./HRSalaryGrouping.css";

export default function HRSalaryGroupingDashboard() {
  const navigate = useNavigate();
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());
  const currencySymbol = activeCurrency?.symbol || "GH₵";
  const [baseStepAmount, setBaseStepAmount] = useState(3000);
  const [qualificationRatio, setQualificationRatio] = useState(1.15); // Master's Degree
  const [yearsOfService, setYearsOfService] = useState(7); // Band C
  const [branchAllowance, setBranchAllowance] = useState(500);
  const [responsibilityAllowance, setResponsibilityAllowance] = useState(300);
  const [housingTransportAllowance, setHousingTransportAllowance] = useState(450);
  const [performanceBonus, setPerformanceBonus] = useState(250);

  const [calculationResult, setCalculationResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer().then((c) => {
      if (mounted && c) {
        setActiveCurrency({ ...c, code: c.currencyCode || c.code || "GHS", symbol: c.currencySymbol || c.symbol || "GH₵" });
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const handleCalculateSalary = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.post("/hr/salary-grouping/calculate", {
        baseStepAmount: parseFloat(baseStepAmount),
        qualificationRatio: parseFloat(qualificationRatio),
        yearsOfService: parseFloat(yearsOfService),
        branchAllowance: parseFloat(branchAllowance),
        responsibilityAllowance: parseFloat(responsibilityAllowance),
        housingTransportAllowance: parseFloat(housingTransportAllowance),
        performanceBonus: parseFloat(performanceBonus)
      });
      setCalculationResult(res.data?.data || res.data?.result || null);
    } catch (err) {
      if (err?.response?.status === 401) {
        clearAuthStorage();
        navigate("/login/hr");
        return;
      }
      setCalculationResult(null);
      setErrorMsg(err?.response?.data?.message || "Could not evaluate salary progression on server.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="hr-page-container">
      <WindowControlsBar title="HR Salary Grouping & Progression" />
      <TopCenterSystemBanner roleTitle="HR Salary Grouping & Progression" />
      <header className="hr-header">
        <div>
          <h2>👔 HR EMPLOYEE SALARY GROUPING & PROGRESSION</h2>
          <p>AUTOMATIC LONG SERVICE BANDING & GROSS SALARY EVALUATOR</p>
        </div>
        <button type="button" onClick={() => navigate(-1)}>← Back</button>
      </header>

      {/* Real-Life HR & Faculty Progression Hero Banner */}
      <section
        className="hr-hero-banner"
        style={{
          backgroundImage: `linear-gradient(135deg, rgba(15, 23, 42, 0.60), rgba(15, 23, 42, 0.75)), url('/assets/staff-dashboard-bg.jpg')`
        }}
      >
        <div className="hero-text-block">
          <div className="hero-pill-badge">FACULTY HR & PROGRESSION</div>
          <h2>Staff Salary Banding & Longevity Evaluator</h2>
          <p>
            Automated qualification ratio scaling, long-service progression bands, and comprehensive gross compensation calculation running on institutional payroll rules.
          </p>
        </div>

        <div className="hero-photo-showcase-frame">
          <div className="showcase-photo-wrapper">
            <img
              src="/assets/staff-dashboard-bg.jpg"
              alt="Institutional Faculty & Administrative Suite"
              className="real-life-dashboard-photo"
            />
            <div className="showcase-verified-badge">
              <span className="live-camera-pulse"></span>
              <span>REAL-LIFE CAMPUS VIEW</span>
            </div>
          </div>
          <div className="showcase-photo-caption">
            <span>📍 Faculty Directorate & Staff Resource Enclave • Verified Daylight View</span>
          </div>
        </div>
      </section>

      <main className="hr-main">
        <div className="hr-card">
          <h3>SALARY PARAMETER CALCULATOR</h3>

          <form onSubmit={handleCalculateSalary} className="hr-form">
            <div className="form-row">
              <div className="form-group">
                <label>Salary Grade Step Base ({activeCurrency.code} {currencySymbol})</label>
                <input
                  type="number"
                  min="0"
                  value={baseStepAmount}
                  onChange={(e) => setBaseStepAmount(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Educational Qualification Level</label>
                <select value={qualificationRatio} onChange={(e) => setQualificationRatio(e.target.value)}>
                  <option value="1.0">Bachelor's Degree (Ratio: 1.0)</option>
                  <option value="1.15">Master's Degree (Ratio: 1.15)</option>
                  <option value="1.30">Doctorate / PhD (Ratio: 1.30)</option>
                  <option value="0.90">Higher Diploma (Ratio: 0.90)</option>
                </select>
              </div>

              <div className="form-group">
                <label>Years of Long Service</label>
                <input
                  type="number"
                  value={yearsOfService}
                  onChange={(e) => setYearsOfService(e.target.value)}
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Branch Allowance ({currencySymbol})</label>
                <input type="number" min="0" value={branchAllowance} onChange={(e) => setBranchAllowance(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Responsibility Allowance ({currencySymbol})</label>
                <input type="number" min="0" value={responsibilityAllowance} onChange={(e) => setResponsibilityAllowance(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Housing/Transport ({currencySymbol})</label>
                <input type="number" min="0" value={housingTransportAllowance} onChange={(e) => setHousingTransportAllowance(e.target.value)} />
              </div>
            </div>

            {errorMsg && (
              <div style={{ background: "#FEF2F2", border: "1px solid #DC2626", color: "#991B1B", padding: "10px 14px", borderRadius: "8px", marginBottom: "10px", fontSize: "0.85rem", fontWeight: 700 }}>
                ⚠️ {errorMsg}
              </div>
            )}

            <button type="submit" className="calc-btn" disabled={loading}>
              {loading ? "CALCULATING GROSS SALARY..." : "⚡ CALCULATE EMPLOYEE GROSS SALARY"}
            </button>
          </form>
        </div>

        {calculationResult && (
          <div className="hr-result-card">
            <h3>GROSS SALARY EVALUATION RESULT</h3>
            <div className="eval-grid">
              <div className="eval-box">
                <span className="lbl">Service Band</span>
                <span className="val highlight">{calculationResult.serviceBand?.bandName}</span>
              </div>
              <div className="eval-box">
                <span className="lbl">Band Bonus</span>
                <span className="val">+{currencySymbol}{Number(calculationResult.serviceBand?.bonusAllowance || 0).toLocaleString()}</span>
              </div>
              <div className="eval-box">
                <span className="lbl">Gross Salary</span>
                <span className="val total">{currencySymbol}{Number(calculationResult.grossSalary || 0).toLocaleString()}</span>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
