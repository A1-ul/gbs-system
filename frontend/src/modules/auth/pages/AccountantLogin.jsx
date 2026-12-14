import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { login } from "../api/auth.api";
import { getRoleBackgroundImage } from "../../../utils/userAvatars";
import { useDynamicLoginBackground } from "../../../hooks/useDynamicLoginBackground";
import RoleLoginPhotoShowcase from "../components/RoleLoginPhotoShowcase";
import "./RoleLoginPage.css";

export default function AccountantLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fallbackBg = getRoleBackgroundImage("ACCOUNTANT");
  const { backgroundSrc, isPersonalised, isResolving, requiresTenantContext, imageMeta, resolveNow } =
    useDynamicLoginBackground({
      identifier: email,
      fallbackImage: fallbackBg,
      productId: "GBS_SCHOOL",
      tenantCode: tenantCode || null
    });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await login({ email: email.trim(), password, portalRole: "ACCOUNTANT" });
      if (res?.status === "success") {
        navigate("/portal/accountant/dashboard");
      } else {
        throw new Error(res?.message || "Accountant authentication failed");
      }
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || "Invalid credentials");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="role-login-container role-login-split">
      <RoleLoginPhotoShowcase
        imageSrc={backgroundSrc}
        fallbackImageSrc={fallbackBg}
        isPersonalised={isPersonalised}
        isResolving={isResolving}
        imageMeta={imageMeta}
        imageAlt="School Accountant managing school fees and financial ledgers"
        badgeText="📊 Finance & Billing Portal"
        roleHeading="School Bursar & Accounting"
        dutiesSummary="Class fee structures, tuition invoicing, multi-currency reconciliation, payroll & SSNIT compliance, debtors tracking, and audited fiscal wraps."
        objectPosition="center 20%"
      />
      <div className="role-login-form-pane">
      <div className="role-login-card">
        <div className="role-login-crest-box">
          <img 
            src="/assets/gbs_crest_badge.jpg" 
            alt="GBS Crest" 
            className="role-login-crest-logo" 
          />
          <span className="role-login-brand-name">GBS SCHOOL MANAGEMENT SYSTEM</span>
        </div>
        <div style={{ color: "#d4af37", fontWeight: 800, fontSize: "0.82rem", letterSpacing: "2px", textTransform: "uppercase", marginBottom: "8px", textAlign: "center" }}>
          INTELLIGENCE TALKS TO WISDOM
        </div>
        <div className="role-badge-pill" style={{ borderColor: "rgba(236, 72, 153, 0.4)", color: "#f472b6", background: "rgba(236, 72, 153, 0.15)" }}>
          📊 FINANCE & BILLING PORTAL
        </div>
        <h2 className="role-login-title">ACCOUNTANT SIGN IN</h2>
        <p className="role-login-sub">GBS School Management System • Tuition, Payroll & Invoices</p>
        <form onSubmit={handleSubmit} className="role-login-form">
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "8px" }}>
            <button
              type="button"
              onClick={() => { setEmail("accountant@gbs.com"); setPassword("Accountant123!"); setError(null); }}
              style={{
                background: "rgba(236, 72, 153, 0.15)",
                border: "1px solid rgba(236, 72, 153, 0.4)",
                color: "#f472b6",
                padding: "3px 10px",
                borderRadius: "14px",
                fontSize: "0.74rem",
                fontWeight: "700",
                cursor: "pointer"
              }}
            >
              ⚡ Fill Finance Demo Login
            </button>
          </div>
          <div className="form-group">
            <label htmlFor="accountant-email">Finance Officer Email</label>
            <input 
              id="accountant-email" 
              type="text" 
              required 
              placeholder="e.g. accountant@gbs.com or finance1" 
              value={email} 
              onChange={(e) => {
                const v = e.target.value;
                setEmail(v);
                if (!v.trim()) setTenantCode("");
              }}
              onBlur={resolveNow}
            />
            {(requiresTenantContext || Boolean(tenantCode)) && (
              <div className="role-login-tenant-hint" data-testid="accountant-login-tenant-disambig">
                Multiple institutions match this identifier. Enter your School Code to load your personalised HD backdrop:
                <input
                  type="text"
                  placeholder="e.g. GBS-MAIN or SCH-01"
                  value={tenantCode}
                  onChange={(e) => setTenantCode(e.target.value)}
                />
              </div>
            )}
          </div>
          <div className="form-group">
            <label htmlFor="accountant-password">Account Password</label>
            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <input 
                id="accountant-password" 
                type={showPassword ? "text" : "password"} 
                required 
                placeholder="Enter password" 
                value={password} 
                onChange={(e) => setPassword(e.target.value)} 
                style={{ width: "100%", paddingRight: "42px" }}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "View password"}
                onClick={() => setShowPassword((prev) => !prev)}
                style={{ position: "absolute", right: "10px", background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "1rem", padding: "4px" }}
              >
                {showPassword ? "🙈" : "👁️"}
              </button>
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "10px" }}>
            <Link to="/forgot-password" style={{ color: "#f5d061", fontSize: "0.82rem", fontWeight: 700, textDecoration: "none" }}>
              🔑 Forgot Password?
            </Link>
          </div>
          {error && <div className="error-alert" style={{ color: "#ef4444", marginBottom: "12px", fontSize: "0.85rem" }}>{error}</div>}
          <button type="submit" className="role-login-submit" style={{ background: "linear-gradient(135deg, #ec4899, #db2777)" }} disabled={loading}>
            {loading ? "VERIFYING FINANCE CREDENTIALS..." : "ACCESS FINANCE PORTAL"}
          </button>
        </form>
        <div style={{ textAlign: "center", margin: "12px 0" }}>
          <Link to="/signup/accountant" style={{ color: "#fbcfe8", fontSize: "0.9rem", textDecoration: "none", fontWeight: "700" }}>
            ✨ Finance or Bursar Personnel? Register Account →
          </Link>
        </div>
        <div className="role-switch-grid">
          <Link to="/login/admin" className="portal-switch-link">Headmaster</Link>
          <Link to="/login/teacher" className="portal-switch-link">Teacher</Link>
          <Link to="/login/student" className="portal-switch-link">Student</Link>
          <Link to="/login/parent" className="portal-switch-link">Parent</Link>
          <Link to="/login/secretary" className="portal-switch-link">Secretary</Link>
          <Link to="/login/hr" className="portal-switch-link">HR</Link>
          <Link to="/login/clinic" className="portal-switch-link">Clinic</Link>
          <Link to="/login/staff" className="portal-switch-link">Staff</Link>
          <Link to="/login/alumni" className="portal-switch-link">Alumni</Link>
        </div>
        <Link to="/login" className="main-portal-link">← Return to Main Portal</Link>
        <div className="role-login-site-footer">www.gbs-system.onrender.com • INTELLIGENCE TALKS TO WISDOM</div>
      </div>
      </div>
    </div>
  );
}