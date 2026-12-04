import React, { useState, useEffect } from "react";
import { applyClientDeviceAttributes } from "../../utils/deviceDetection";

/**
 * Persistent device-level key in localStorage (NOT sessionStorage!).
 * Immune to sessionStorage.clear() executed on Logout across dashboards,
 * ensuring the first-launch mobile notice displays strictly ONCE on a user's
 * mobile/tablet device and NEVER reappears after logging out to /login.
 */
const FIRST_LAUNCH_NOTICE_STORAGE_KEY = "gbs_mobile_first_launch_notice_shown_v3";

// In-memory runtime guard (handles strict private-browsing modes where localStorage may throw)
let hasShownNoticeInRuntime = false;

function hasAlreadyShownFirstNotice() {
  if (hasShownNoticeInRuntime) return true;
  try {
    if (localStorage.getItem(FIRST_LAUNCH_NOTICE_STORAGE_KEY) === "true") {
      return true;
    }
  } catch { }
  return false;
}

function markFirstNoticeShown() {
  hasShownNoticeInRuntime = true;
  try {
    localStorage.setItem(FIRST_LAUNCH_NOTICE_STORAGE_KEY, "true");
  } catch { }
}

/**
 * MobileExperienceNoticeModal
 * - Accurately detects Laptop/PC vs Mobile/Tablet via hardware OS/UA/pointer signals.
 * - NEVER displays on a Laptop or Desktop PC (regardless of window width, zoom, or touchscreen).
 * - Displays strictly ONCE when first launched on a Mobile or Tablet device; never re-displays
 *   on subsequent routes, resizes, or after logging out to the login page.
 * - Strictly zero HTML title tooltips.
 */
export default function MobileExperienceNoticeModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState("Mobile Device");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Always evaluate and stamp accurate device type onto <html data-gbs-device-type="...">
    const detected = applyClientDeviceAttributes();

    // Never display on Laptops or Desktop PCs
    if (!detected.isMobileOrTablet || detected.isDesktopOrLaptop) {
      setIsOpen(false);
      return;
    }

    // Display strictly ONCE when launched on a mobile/tablet device (never again on logout/login)
    if (hasAlreadyShownFirstNotice()) {
      setIsOpen(false);
      return;
    }

    markFirstNoticeShown();
    setDeviceLabel(detected.deviceLabel);
    setIsOpen(true);
  }, []);

  if (!isOpen) return null;

  const handleContinueOnDevice = () => {
    markFirstNoticeShown();
    setIsOpen(false);
  };

  const handleCopyLink = async () => {
    try {
      const url = window.location.href;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const input = document.createElement("input");
        input.value = url;
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        document.body.removeChild(input);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Laptop or PC Appearance Notice for Mobile and Tablet Users"
      data-testid="gbs-mobile-tablet-first-notice"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999999,
        background: "rgba(18, 4, 6, 0.90)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        overflowY: "auto"
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "460px",
          background: "linear-gradient(160deg, #4A0404 0%, #2D0303 100%)",
          border: "2.5px solid #D4AF37",
          borderRadius: "20px",
          boxShadow: "0 25px 65px rgba(0, 0, 0, 0.85), 0 0 32px rgba(212, 175, 55, 0.28)",
          padding: "24px 20px",
          color: "#FFFFFF",
          textAlign: "center",
          position: "relative",
          fontFamily: "'Times New Roman', Times, Georgia, serif"
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            background: "rgba(212, 175, 55, 0.16)",
            border: "1px solid #D4AF37",
            padding: "6px 14px",
            borderRadius: "999px",
            fontSize: "0.74rem",
            fontWeight: 800,
            letterSpacing: "0.08em",
            color: "#FEF3C7",
            marginBottom: "14px",
            textTransform: "uppercase"
          }}
        >
          <span aria-hidden="true">💻</span>
          <span>{deviceLabel} Detected • First Notice</span>
        </div>

        <div
          style={{
            background: "#FFFFFF",
            border: "2px solid #D4AF37",
            borderRadius: "14px",
            padding: "18px 14px",
            marginBottom: "16px",
            boxShadow: "0 8px 20px rgba(0, 0, 0, 0.25)"
          }}
        >
          <div style={{ fontSize: "1.9rem", marginBottom: "8px" }} aria-hidden="true">
            🖥️ ✨
          </div>
          <h2
            data-testid="gbs-mobile-notice-message"
            style={{
              fontSize: "1.08rem",
              fontWeight: 900,
              lineHeight: "1.45",
              color: "#4A0404",
              margin: 0,
              textTransform: "uppercase",
              letterSpacing: "0.03em"
            }}
          >
            YOU WOULD ENJOY THE APPEARANCE IF YOU LAUNCH ON A LAPTOP OR PC.
          </h2>
        </div>

        <p
          style={{
            fontSize: "0.88rem",
            color: "#F8FAFC",
            lineHeight: "1.55",
            margin: "0 0 18px 0"
          }}
        >
          You have launched the GBS School Management System on a <strong>{deviceLabel}</strong>.
          For the richest widescreen dashboards, live CCTV wall, examination studios, and full multi-panel
          experience, we recommend launching on a <strong>Laptop or Desktop PC</strong>.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <button
            type="button"
            data-no-hud-notice="true"
            data-testid="gbs-mobile-notice-continue-btn"
            onClick={handleContinueOnDevice}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              padding: "12px 18px",
              background: "linear-gradient(135deg, #D4AF37, #B8860B)",
              border: "none",
              borderRadius: "10px",
              color: "#2D0303",
              fontWeight: 900,
              fontSize: "0.9rem",
              cursor: "pointer",
              boxShadow: "0 4px 16px rgba(212, 175, 55, 0.35)"
            }}
          >
            <span aria-hidden="true">📱</span>
            <span>Continue on {deviceLabel}</span>
          </button>

          <button
            type="button"
            data-no-hud-notice="true"
            onClick={handleCopyLink}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              padding: "11px 16px",
              background: copied ? "#059669" : "rgba(255, 255, 255, 0.14)",
              border: "1.5px solid #D4AF37",
              borderRadius: "10px",
              color: "#FFFFFF",
              fontWeight: 800,
              fontSize: "0.84rem",
              cursor: "pointer"
            }}
          >
            {copied ? (
              <>
                <span aria-hidden="true">✓</span>
                <span>System Link Copied — Open on Laptop / PC</span>
              </>
            ) : (
              <>
                <span aria-hidden="true">📋</span>
                <span>Copy System Link for Laptop / PC</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
