import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { login } from "../api/auth.api";
import { getRoleBackgroundImage } from "../../../utils/userAvatars";
import { useDynamicLoginBackground } from "../../../hooks/useDynamicLoginBackground";
import RoleLoginPhotoShowcase from "../components/RoleLoginPhotoShowcase";
import "./RoleLoginPage.css";

export default function StaffLogin({ defaultRole = "STAFF" }) {
  const navigate = useNavigate();
  const isAlumni = defaultRole === "ALUMNI" || window.location.pathname.includes("/alumni");
  const isHR = defaultRole === "HR" || window.location.pathname.includes("/hr");
  const isSecretary = defaultRole === "SECRETARY" || window.location.pathname.includes("/secretary");
  const isClinicNurse = defaultRole === "CLINIC_NURSE" || window.location.pathname.includes("/clinic_nurse");
  const isClinic =
    isClinicNurse ||
    defaultRole === "CLINIC_DOCTOR" ||
    window.location.pathname.includes("/clinic");
  const roleKey = isAlumni
    ? "ALUMNI"
    : isHR
      ? "HR"
      : isSecretary
        ? "SECRETARY"
        : isClinicNurse
          ? "CLINIC_NURSE"
          : isClinic
            ? "CLINIC_DOCTOR"
            : "STAFF";

  const [email, setEmail] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fallbackBg = getRoleBackgroundImage(roleKey);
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
      const effectivePortalRole = isClinic ? "CLINIC" : roleKey;
      const res = await login({ email: email.trim(), password, portalRole: effectivePortalRole });
      if (res?.status === "success") {
        const loggedRole = String(res?.data?.user?.role || roleKey).toUpperCase();
        if (isAlumni || loggedRole === "ALUMNI") {
          navigate("/portal/alumni/dashboard");
        } else if (isHR || loggedRole === "HR") {
          navigate("/portal/hr/dashboard");
        } else if (isSecretary || loggedRole === "SECRETARY") {
          navigate("/portal/secretary/dashboard");
        } else if (isClinic || ["CLINIC_DOCTOR", "CLINIC_NURSE", "DOCTOR", "NURSE"].includes(loggedRole)) {
          navigate("/portal/clinic/dashboard");
        } else {
          navigate("/portal/staff/dashboard");
        }
      } else {
        throw new Error(res?.message || `${roleKey} authentication failed`);
      }
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || "Invalid credentials");
    } finally {
      setLoading(false);
    }
  };

  const showcaseMeta = isAlumni
    ? {
      alt: "Alumni graduate in convocation ceremony",
      badge: "🏛️ Alumni & Convocation Network",
      heading: "Alumni & Graduate Heritage",
      duties: "Verify graduation credentials, request sealed official transcripts, reconnect with classmates, and support institutional endowment initiatives.",
      objectPosition: "center 18%"
    }
    : isHR
      ? {
        alt: "Human Resources Director managing school staff governance",
        badge: "👔 Human Resources Directorate",
        heading: "HR & Staff Governance",
        duties: "Direct staff onboarding, leave compliance reviews, salary grade progression, institutional position appointments, and Headmaster HR audits.",
        objectPosition: "center 18%"
      }
      : isSecretary
        ? {
          alt: "School Secretary managing front office desk and correspondence",
          badge: "🗂️ School Secretary & Front Office",
          heading: "Front Office & Secretariat",
          duties: "Visitor check-in registers, official school letters, parent & staff circulars, meeting minutes, Headmaster appointments, and direct SMS.",
          objectPosition: "center 18%"
        }
        : isClinic
          ? {
            alt: "School Clinic Doctor and Nurse reviewing confidential patient care chart",
            badge: "🏥 School Clinic — Doctors & Nurses",
            heading: "School Clinic Medical Desk",
            duties: "Confidential student and staff medical profiles, vital signs, sickbay admissions and discharges, hospital referrals, and clinic pharmacy.",
            objectPosition: "center 16%"
          }
          : {
            alt: "Campus Operations and Security Staff at school entry turnstile",
            badge: "💼 Campus Operations & Logistics",
            heading: "Campus Staff & Operations",
            duties: "Facility maintenance work orders, inventory stock and requisitions, campus incidents, admissions support, and daily workplace clock-in.",
            objectPosition: "center 18%"
          };

  return (
    <div className="role-login-container role-login-split">
      <RoleLoginPhotoShowcase
        imageSrc={backgroundSrc}
        fallbackImageSrc={fallbackBg}
        isPersonalised={isPersonalised}
        isResolving={isResolving}
        imageMeta={imageMeta}
        imageAlt={showcaseMeta.alt}
        badgeText={showcaseMeta.badge}
        roleHeading={showcaseMeta.heading}
        dutiesSummary={showcaseMeta.duties}
        objectPosition={showcaseMeta.objectPosition}
      />
      <div className="role-login-form-pane">
        <div className="role-login-card">
          <div className="role-login-crest-box">
            <div style={{ display: "flex", justifyContent: "center", alignItems: "center", marginBottom: "8px" }}>
              <img
                src="/assets/gbs_crest_badge.jpg"
                alt="GBS System Crest"
                className="role-login-crest-logo"
              />
            </div>
            <span className="role-login-brand-name">GBS SCHOOL MANAGEMENT SYSTEM</span>
          </div>
          <div style={{ color: "#d4af37", fontWeight: 800, fontSize: "0.82rem", letterSpacing: "2px", textTransform: "uppercase", marginBottom: "8px", textAlign: "center" }}>
            INTELLIGENCE TALKS TO WISDOM
          </div>
          <div
            className="role-badge-pill"
            style={{
              borderColor: isAlumni ? "rgba(99, 102, 241, 0.5)" : isHR ? "rgba(168, 85, 247, 0.4)" : isSecretary ? "rgba(14, 165, 233, 0.45)" : isClinic ? "rgba(16, 185, 129, 0.5)" : "rgba(100, 116, 139, 0.4)",
              color: isAlumni ? "#818cf8" : isHR ? "#c084fc" : isSecretary ? "#38bdf8" : isClinic ? "#34d399" : "#94a3b8",
              background: isAlumni ? "rgba(99, 102, 241, 0.15)" : isHR ? "rgba(168, 85, 247, 0.15)" : isSecretary ? "rgba(14, 165, 233, 0.15)" : isClinic ? "rgba(16, 185, 129, 0.16)" : "rgba(100, 116, 139, 0.15)"
            }}
          >
            {isAlumni ? "🏛️ ALUMNI & CONVOCATION NETWORK" : isHR ? "👔 HUMAN RESOURCES & COMPLIANCE PORTAL" : isSecretary ? "🗂️ SCHOOL SECRETARY & FRONT OFFICE PORTAL" : isClinic ? "🏥 SCHOOL CLINIC — DOCTORS & NURSES ONLY" : "💼 LOGISTICS & CAMPUS STAFF PORTAL"}
          </div>
          <h2 className="role-login-title">
            {isAlumni ? "ALUMNI NETWORK SIGN IN" : isHR ? "HR PORTAL SIGN IN" : isSecretary ? "SECRETARY PORTAL SIGN IN" : isClinic ? "SCHOOL CLINIC SIGN IN" : "STAFF SIGN IN"}
          </h2>
          <p className="role-login-sub">
            {isAlumni
              ? "GBS School Management System • Permanent Convocation Records"
              : isHR
                ? "GBS School Management System • Directorate of Human Resources"
                : isSecretary
                  ? "GBS School Management System • Front Office, Correspondence & Records"
                  : isClinic
                    ? "GBS School Management System • Authorized School Doctors & Nurses Only"
                    : "GBS School Management System • Shifts, Operations & Logistics"}
          </p>
          <form onSubmit={handleSubmit} className="role-login-form">
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "6px", flexWrap: "wrap", marginBottom: "8px" }}>
              {isClinic ? (
                <>
                  <button
                    type="button"
                    onClick={() => { setError(null); setEmail("doctor@gbs.com"); setPassword("Doctor123!"); }}
                    style={{ background: "rgba(16, 185, 129, 0.2)", border: "1px solid rgba(52, 211, 153, 0.5)", color: "#6ee7b7", padding: "3px 10px", borderRadius: "14px", fontSize: "0.74rem", fontWeight: "700", cursor: "pointer" }}
                  >
                    🩺 Fill Doctor Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => { setError(null); setEmail("nurse@gbs.com"); setPassword("Nurse123!"); }}
                    style={{ background: "rgba(20, 184, 166, 0.2)", border: "1px solid rgba(45, 212, 191, 0.5)", color: "#5eead4", padding: "3px 10px", borderRadius: "14px", fontSize: "0.74rem", fontWeight: "700", cursor: "pointer" }}
                  >
                    🏥 Fill Nurse Demo
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    if (isAlumni) { setEmail("alumni@gbs.com"); setPassword("Alumni123!"); }
                    else if (isHR) { setEmail("hr@gbs.com"); setPassword("Hr123!"); }
                    else if (isSecretary) { setEmail("secretary@gbs.com"); setPassword("Secretary123!"); }
                    else { setEmail("staff@gbs.com"); setPassword("Staff123!"); }
                  }}
                  style={{
                    background: "rgba(100, 116, 139, 0.2)",
                    border: "1px solid rgba(148, 163, 184, 0.4)",
                    color: "#cbd5e1",
                    padding: "3px 10px",
                    borderRadius: "14px",
                    fontSize: "0.74rem",
                    fontWeight: "700",
                    cursor: "pointer"
                  }}
                >
                  ⚡ Fill {isAlumni ? "Alumni" : isHR ? "HR" : isSecretary ? "Secretary" : "Staff"} Demo Login
                </button>
              )}
            </div>
            <div className="form-group">
              <label htmlFor="staff-email">
                {isAlumni ? "Alumni Email / Degree ID" : isHR ? "HR Email / Officer ID" : isSecretary ? "Secretary Email / ID" : isClinic ? "School Doctor / Nurse Email" : "Staff Email / Employee ID"}
              </label>
              <input
                id="staff-email"
                type="text"
                required
                placeholder={isAlumni ? "e.g. alumni@gbs.edu" : isHR ? "e.g. hr@gbs.edu" : isSecretary ? "e.g. secretary@gbs.edu" : isClinic ? "e.g. doctor@gbs.com or nurse@gbs.com" : "Enter staff email"}
                value={email}
                onChange={(e) => {
                  const v = e.target.value;
                  setEmail(v);
                  if (!v.trim()) setTenantCode("");
                }}
                onBlur={resolveNow}
              />
              {(requiresTenantContext || Boolean(tenantCode)) && (
                <div className="role-login-tenant-hint" data-testid="staff-login-tenant-disambig">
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
              <label htmlFor="staff-password">Account Password</label>
              <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                <input
                  id="staff-password"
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
            <button
              type="submit"
              className="role-login-submit"
              style={{
                background: isAlumni
                  ? "linear-gradient(135deg, #6366f1, #4f46e5)"
                  : isHR
                    ? "linear-gradient(135deg, #8b5cf6, #6d28d9)"
                    : "linear-gradient(135deg, #64748b, #475569)"
              }}
              disabled={loading}
            >
              {loading ? "VERIFYING CREDENTIALS..." : (isAlumni ? "ACCESS ALUMNI PORTAL" : isHR ? "ACCESS HR PORTAL" : isSecretary ? "ACCESS SECRETARY PORTAL" : isClinic ? "ACCESS SCHOOL CLINIC PORTAL" : "ACCESS STAFF PORTAL")}
            </button>
          </form>
          <div style={{ textAlign: "center", margin: "12px 0" }}>
            <Link
              to={isAlumni ? "/signup/alumni" : isHR ? "/signup/hr" : isSecretary ? "/signup/secretary" : isClinic ? "/signup/clinic" : "/signup/staff"}
              style={{ color: "#fde68a", fontSize: "0.9rem", textDecoration: "none", fontWeight: "700" }}
            >
              {isAlumni ? "✨ Graduated Scholar? Register Alumni Profile →" : isHR ? "✨ HR Executive? Register HR Directorate →" : isSecretary ? "✨ School Secretary? Register Front-Office Account →" : isClinic ? "✨ School Doctor or Nurse? Register Clinic Account →" : "✨ New operational employee? Register Staff Account →"}
            </Link>
          </div>
          <div className="role-switch-grid">
            <Link to="/login/admin" className="portal-switch-link">Headmaster</Link>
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