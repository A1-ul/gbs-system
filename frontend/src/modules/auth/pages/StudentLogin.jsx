import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { login } from "../api/auth.api";
import { getRoleBackgroundImage } from "../../../utils/userAvatars";
import { useDynamicLoginBackground } from "../../../hooks/useDynamicLoginBackground";
import RoleLoginPhotoShowcase from "../components/RoleLoginPhotoShowcase";
import "./RoleLoginPage.css";

export default function StudentLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fallbackBg = getRoleBackgroundImage("STUDENT");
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
      const res = await login({ email: email.trim(), password, portalRole: "STUDENT" });
      if (res?.status === "success") {
        navigate("/portal/student/dashboard");
      } else {
        throw new Error(res?.message || "Student authentication failed");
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
        imageAlt="Student studying with digital learning lessons in the school library"
        badgeText="🎓 Student Learning Portal"
        roleHeading="Student Academic & Exam Hub"
        dutiesSummary="Access live timetables, class topic videos, assignments, online proctored examinations, published results, and the school e-library."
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
        <div className="role-badge-pill" style={{ borderColor: "rgba(139, 92, 246, 0.4)", color: "#c084fc", background: "rgba(139, 92, 246, 0.15)" }}>
          🎓 STUDENT LEARNING PORTAL
        </div>
        <h2 className="role-login-title">STUDENT SIGN IN</h2>
        <p className="role-login-sub">GBS School Management System • Results, Classes & Timetable</p>
        <form onSubmit={handleSubmit} className="role-login-form">
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "8px" }}>
            <button
              type="button"
              onClick={() => { setEmail("student@gbs.com"); setPassword("Student123!"); setError(null); }}
              style={{
                background: "rgba(139, 92, 246, 0.15)",
                border: "1px solid rgba(139, 92, 246, 0.4)",
                color: "#c084fc",
                padding: "3px 10px",
                borderRadius: "14px",
                fontSize: "0.74rem",
                fontWeight: "700",
                cursor: "pointer"
              }}
            >
              ⚡ Fill Student Demo Login
            </button>
          </div>
          <div className="form-group">
            <label htmlFor="student-email">Student Email / Admission No.</label>
            <input 
              id="student-email" 
              type="text" 
              required 
              placeholder="e.g. student@gbs.com or student1" 
              value={email} 
              onChange={(e) => {
                const v = e.target.value;
                setEmail(v);
                if (!v.trim()) setTenantCode("");
              }}
              onBlur={resolveNow}
            />
            {(requiresTenantContext || Boolean(tenantCode)) && (
              <div className="role-login-tenant-hint" data-testid="student-login-tenant-disambig">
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
            <label htmlFor="student-password">Account Password</label>
            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <input 
                id="student-password" 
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
          <button type="submit" className="role-login-submit" style={{ background: "linear-gradient(135deg, #8b5cf6, #7c3aed)" }} disabled={loading}>
            {loading ? "VERIFYING STUDENT CREDENTIALS..." : "ACCESS STUDENT PORTAL"}
          </button>
        </form>
        <div style={{ textAlign: "center", margin: "12px 0" }}>
          <Link to="/signup/student" style={{ color: "#e9d5ff", fontSize: "0.9rem", textDecoration: "none", fontWeight: "700" }}>
            ✨ New student? Register / Apply for Enrollment →
          </Link>
        </div>
        <div className="role-switch-grid">
          <Link to="/login/admin" className="portal-switch-link">Headmaster</Link>
          <Link to="/login/teacher" className="portal-switch-link">Teacher</Link>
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