import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { login } from "../api/auth.api";
import { getRoleBackgroundImage } from "../../../utils/userAvatars";
import { useDynamicLoginBackground } from "../../../hooks/useDynamicLoginBackground";
import RoleLoginPhotoShowcase from "../components/RoleLoginPhotoShowcase";
import "./RoleLoginPage.css";

export default function TeacherLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fallbackBg = getRoleBackgroundImage("TEACHER");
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
      const res = await login({ email: email.trim(), password, portalRole: "TEACHER" });
      if (res?.status === "success") {
        navigate("/portal/teacher/dashboard");
      } else {
        throw new Error(res?.message || "Teacher authentication failed");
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
        imageAlt="Teacher guiding students and scanning exam scripts in a classroom"
        badgeText="👨‍🏫 Teacher Academic Portal"
        roleHeading="Classroom Instruction & Grading"
        dutiesSummary="Daily roll-call attendance, 16-element Ghana NaCCA lesson plans, exam script scanning, live exam proctoring, and class topic videos."
        objectPosition="center 18%"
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
        <div className="role-badge-pill" style={{ borderColor: "rgba(16, 185, 129, 0.4)", color: "#34d399", background: "rgba(16, 185, 129, 0.15)" }}>
          👨‍🏫 TEACHER ACADEMIC PORTAL
        </div>
        <h2 className="role-login-title">TEACHER SIGN IN</h2>
        <p className="role-login-sub">GBS School Management System • Attendance, Grading & Classes</p>
        <form onSubmit={handleSubmit} className="role-login-form">
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "8px" }}>
            <button
              type="button"
              onClick={() => { setEmail("teacher@gbs.com"); setPassword("Teacher123!"); setError(null); }}
              style={{
                background: "rgba(16, 185, 129, 0.15)",
                border: "1px solid rgba(16, 185, 129, 0.4)",
                color: "#34d399",
                padding: "3px 10px",
                borderRadius: "14px",
                fontSize: "0.74rem",
                fontWeight: "700",
                cursor: "pointer"
              }}
            >
              ⚡ Fill Teacher Demo Login
            </button>
          </div>
          <div className="form-group">
            <label htmlFor="teacher-email">Teacher Email / Staff ID</label>
            <input
              id="teacher-email"
              type="text"
              required
              placeholder="e.g. teacher@gbs.com or teacher1"
              value={email}
              onChange={(e) => {
                const v = e.target.value;
                setEmail(v);
                if (!v.trim()) setTenantCode("");
              }}
              onBlur={resolveNow}
            />
            {(requiresTenantContext || Boolean(tenantCode)) && (
              <div className="role-login-tenant-hint" data-testid="teacher-login-tenant-disambig">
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
            <label htmlFor="teacher-password">Account Password</label>
            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <input
                id="teacher-password"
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
          <button type="submit" className="role-login-submit" style={{ background: "linear-gradient(135deg, #10b981, #059669)" }} disabled={loading}>
            {loading ? "VERIFYING TEACHER CREDENTIALS..." : "ACCESS TEACHER PORTAL"}
          </button>
        </form>
        <div style={{ textAlign: "center", margin: "12px 0" }}>
          <Link to="/signup/teacher" style={{ color: "#86efac", fontSize: "0.9rem", textDecoration: "none", fontWeight: "700" }}>
            ✨ New faculty member? Register as a Teacher →
          </Link>
        </div>
        <div className="role-switch-grid">
          <Link to="/login/admin" className="portal-switch-link">Headmaster</Link>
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