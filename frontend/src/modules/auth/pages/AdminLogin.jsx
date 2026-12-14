import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { login } from "../api/auth.api";
import { getRoleBackgroundImage } from "../../../utils/userAvatars";
import { useDynamicLoginBackground } from "../../../hooks/useDynamicLoginBackground";
import RoleLoginPhotoShowcase from "../components/RoleLoginPhotoShowcase";
import "./RoleLoginPage.css";

export default function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fallbackBg = getRoleBackgroundImage("ADMIN");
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
      const res = await login({ email: email.trim(), password, portalRole: "ADMIN" });
      if (res?.status === "success") {
        navigate("/portal/admin/dashboard");
      } else {
        throw new Error(res?.message || "Admin authentication failed");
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
        imageAlt="Headmaster working in the school executive office"
        badgeText="🎓 Headmaster Executive Portal"
        roleHeading="Headmaster & Chancellor Leadership"
        dutiesSummary="Institutional governance, staff & student approvals, NaCCA lesson plan and exam vetting, attendance oversight, and campus management."
        objectPosition="center 22%"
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
        <div className="role-badge-pill">🎓 HEADMASTER EXECUTIVE PORTAL</div>
        <h2 className="role-login-title">HEADMASTER SIGN IN</h2>
        <p className="role-login-sub">GBS School Management System Enterprise Executive Suite</p>
        <form onSubmit={handleSubmit} className="role-login-form">
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "8px" }}>
            <button
              type="button"
              onClick={() => { setEmail("admin@gbs.com"); setPassword("Admin123!"); setError(null); }}
              style={{
                background: "rgba(56, 189, 248, 0.15)",
                border: "1px solid rgba(56, 189, 248, 0.4)",
                color: "#38bdf8",
                padding: "3px 10px",
                borderRadius: "14px",
                fontSize: "0.74rem",
                fontWeight: "700",
                cursor: "pointer"
              }}
            >
              ⚡ Fill Headmaster Demo Login
            </button>
          </div>
          <div className="form-group">
            <label htmlFor="admin-email">Headmaster Email / Staff ID</label>
            <input 
              id="admin-email" 
              type="text" 
              required 
              placeholder="e.g. admin@gbs.com or superadmin" 
              value={email} 
              onChange={(e) => {
                const v = e.target.value;
                setEmail(v);
                if (!v.trim()) setTenantCode("");
              }}
              onBlur={resolveNow}
            />
            {(requiresTenantContext || Boolean(tenantCode)) && (
              <div className="role-login-tenant-hint" data-testid="admin-login-tenant-disambig">
                Multiple institutions match this username. Enter your School Code to load your personalised HD backdrop:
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
            <label htmlFor="admin-password">Security Password</label>
            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <input 
                id="admin-password" 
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
                style={{
                  position: "absolute",
                  right: "10px",
                  background: "none",
                  border: "none",
                  color: "#94a3b8",
                  cursor: "pointer",
                  fontSize: "1rem",
                  padding: "4px"
                }}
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
          <button type="submit" className="role-login-submit" disabled={loading}>
            {loading ? "VERIFYING HEADMASTER CREDENTIALS..." : "ACCESS HEADMASTER PORTAL"}
          </button>
        </form>
        <div style={{ textAlign: "center", margin: "12px 0" }}>
          <Link to="/signup/institution" style={{ color: "#fde68a", fontSize: "0.9rem", textDecoration: "none", fontWeight: "700" }}>
            🏛️ New School / Institution? Onboard Your Institution →
          </Link>
        </div>
        <div className="role-switch-grid">
          <Link to="/login/teacher" className="portal-switch-link">Teacher</Link>
          <Link to="/login/student" className="portal-switch-link">Student</Link>
          <Link to="/login/parent" className="portal-switch-link">Parent</Link>
          <Link to="/login/accountant" className="portal-switch-link">Accountant</Link>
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