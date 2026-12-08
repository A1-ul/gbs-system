import React from "react";

/**
 * RoleLoginPhotoShowcase
 * Displays each user role's real-life institutional photograph in full clarity,
 * completely unobstructed by the login card (left showcase stage on desktop,
 * crisp top showcase banner on mobile/tablet).
 */
export default function RoleLoginPhotoShowcase({
  imageSrc,
  imageAlt,
  badgeText,
  roleHeading,
  dutiesSummary,
  objectPosition = "center 20%",
  accentTone = "maroon"
}) {
  return (
    <aside
      className={`role-login-showcase ${accentTone === "developer" ? "role-login-showcase--developer" : ""}`}
      data-testid="role-login-photo-showcase"
      aria-label={`${roleHeading} visual showcase`}
    >
      <img
        src={imageSrc}
        alt={imageAlt}
        className="role-login-showcase-img"
        style={{ objectPosition }}
        loading="eager"
        decoding="async"
      />
      <div className="role-login-showcase-top-brand">
        <img
          src="/assets/gbs_crest_badge.jpg"
          alt="GBS Official Crest"
          className="role-login-showcase-crest"
        />
        <div className="role-login-showcase-brand-copy">
          <span className="role-login-showcase-brand-title">GBS SCHOOL MANAGEMENT SYSTEM</span>
          <span className="role-login-showcase-brand-motto">INTELLIGENCE TALKS TO WISDOM</span>
        </div>
      </div>

      <div className="role-login-showcase-caption">
        {badgeText && <div className="role-login-showcase-pill">{badgeText}</div>}
        <h1 className="role-login-showcase-heading">{roleHeading}</h1>
        <p className="role-login-showcase-desc">{dutiesSummary}</p>
        <div className="role-login-showcase-url">www.gbs-system.onrender.com</div>
      </div>
    </aside>
  );
}
