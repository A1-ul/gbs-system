import React, { useState, useEffect } from "react";

/**
 * RoleLoginPhotoShowcase
 * Displays crisp HD real-life photography unobstructed by the login card:
 * - Initially shows the crisp HD standard GBS real-life photograph (`fallbackImageSrc` / `imageSrc`).
 * - Once an individual account's personal HD profile photograph resolves (`isPersonalised`),
 *   smoothly cross-fades to that exact unaltered HD photograph with face-safe framing (`center 20%`).
 * - Automatically falls back to the HD standard image if an image fails to decode, never blocking sign-in.
 */
export default function RoleLoginPhotoShowcase({
  imageSrc,
  fallbackImageSrc = null,
  imageAlt,
  badgeText,
  roleHeading,
  dutiesSummary,
  objectPosition = "center 20%",
  accentTone = "maroon",
  isPersonalised = false,
  isResolving = false,
  imageMeta = null
}) {
  const safeFallback = fallbackImageSrc || imageSrc;
  const [failedPersonalSrc, setFailedPersonalSrc] = useState(null);

  useEffect(() => {
    setFailedPersonalSrc(null);
  }, [imageSrc]);

  const showPersonalisedLayer = Boolean(
    isPersonalised && imageSrc && imageSrc !== safeFallback && failedPersonalSrc !== imageSrc
  );

  return (
    <aside
      className={`role-login-showcase ${accentTone === "developer" ? "role-login-showcase--developer" : ""} ${showPersonalisedLayer ? "role-login-showcase--personalised" : ""}`}
      data-testid="role-login-photo-showcase"
      data-bg-mode={showPersonalisedLayer ? "PERSONALISED" : "STANDARD"}
      aria-label={`${roleHeading} visual showcase`}
    >
      {/* Layer 1: Crisp HD Standard GBS Real-Life Fallback Backdrop */}
      <img
        src={safeFallback}
        alt={imageAlt}
        className={`role-login-showcase-img role-login-showcase-img--base ${showPersonalisedLayer ? "is-dimmed" : ""}`}
        style={{ objectPosition }}
        loading="eager"
        decoding="async"
        fetchPriority="high"
      />

      {/* Layer 2: Exact Resolved Individual Account HD Photograph (zero filter distortion, zero blur) */}
      {showPersonalisedLayer && (
        <img
          src={imageSrc}
          alt="Personalised HD account login background"
          data-testid="role-login-personalised-hd-img"
          className="role-login-showcase-img role-login-showcase-img--personalised"
          style={{ objectPosition: "center 20%" }}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          onError={() => setFailedPersonalSrc(imageSrc)}
        />
      )}

      <div className="role-login-showcase-top-bar">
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

        {(showPersonalisedLayer || isResolving) && (
          <div
            className={`role-login-hd-status-pill ${showPersonalisedLayer ? "is-personalised" : "is-loading"}`}
            data-testid="login-bg-status-pill"
          >
            <span className="role-login-hd-dot" aria-hidden="true" />
            <span>
              {isResolving
                ? "Checking Account Backdrop..."
                : `HD Personalised Backdrop${imageMeta?.width && imageMeta?.height ? ` • ${imageMeta.width}×${imageMeta.height}` : ""}`}
            </span>
          </div>
        )}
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
