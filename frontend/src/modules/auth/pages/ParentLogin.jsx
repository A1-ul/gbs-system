import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { login } from "../api/auth.api";
import { getRoleBackgroundImage } from "../../../utils/userAvatars";
import { useDynamicLoginBackground } from "../../../hooks/useDynamicLoginBackground";
import RoleLoginPhotoShowcase from "../components/RoleLoginPhotoShowcase";
import "./RoleLoginPage.css";

export default function ParentLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fallbackBg = getRoleBackgroundImage("PARENT");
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
      const res = await login({ email: email.trim(), password, portalRole: "PARENT" });
      if (res?.status === "success") {
        navigate("/portal/parent/dashboard");
      } else {
        throw new Error(res?.message || "Parent authentication failed");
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
        imageAlt="Parent reviewing child academic progress and school notices"
        badgeText="👨‍👩‍👧 Parent & Guardian Portal"
        roleHeading="Parent & Guardian Oversight"
        dutiesSummary="Monitor your child's daily attendance, report cards, tuition statements, mobile money receipts, transport GPS, and direct teacher messages."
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
        <div className="role-badge-pill" style={{ borderColor: "rgba(245, 158, 11, 0.4)", color: "#fbbf24", background: "rgba(245, 158, 11, 0.15)" }}>
          👨‍👩‍👧 PARENT & GUARDIAN PORTAL
        </div>
        <h2 className="role-login-title">PARENT SIGN IN</h2>
        <p className="role-login-sub">GBS School Management System • Attendance, Fees & Performance</p>
        <form onSubmit={handleSubmit} className="role-login-form">
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "8px" }}>
            <button
              type="button"
              onClick={() => { setEmail("parent@gbs.com"); setPassword("Parent123!"); setError(null); }}
              style={{
                background: "rgba(245, 158, 11, 0.15)",
                border: "1px solid rgba(245, 158, 11, 0.4)",
                color: "#fbbf24",
                padding: "3px 10px",
                borderRadius: "14px",
                fontSize: "0.74rem",
                fontWeight: "700",
                cursor: "pointer"
              }}
            >
              ⚡ Fill Parent Demo Login
            </button>
          </div>
          <div className="form-group">
            <label htmlFor="parent-email">Parent Email / Registered Mobile</label>
            <input
              id="parent-email"
              type="text"
              required
              placeholder="e.g. parent@gbs.com or parent1"
              value={email}
              onChange={(e) => {
                const v = e.target.value;
                setEmail(v);
                if (!v.trim()) setTenantCode("");
              }}
              onBlur={resolveNow}
            />
            {(requiresTenantContext || Boolean(tenantCode)) && (
              <div className="role-login-tenant-hint" data-testid="parent-login-tenant-disambig">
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
            <label htmlFor="parent-password">Account Password</label>
            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <input
                id="parent-password"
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
          <button type="submit" className="role-login-submit" style={{ background: "linear-gradient(135deg, #f59e0b, #d97706)" }} disabled={loading}>
            {loading ? "VERIFYING PARENT CREDENTIALS..." : "ACCESS PARENT PORTAL"}
          </button>
        </form>
        <div style={{ textAlign: "center", margin: "12px 0" }}>
          <Link to="/signup/parent" style={{ color: "#fde68a", fontSize: "0.9rem", textDecoration: "none", fontWeight: "700" }}>
            ✨ New parent or guardian? Register Parent Account →
          </Link>
        </div>
        <div className="role-switch-grid">
          <Link to="/login/admin" className="portal-switch-link">Headmaster</Link>
          <Link to="/login/teacher" className="portal-switch-link">Teacher</Link>
          <Link to="/login/student" className="portal-switch-link">Student</Link>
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