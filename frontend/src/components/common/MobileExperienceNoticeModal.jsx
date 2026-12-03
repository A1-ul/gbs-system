import React, { useState, useEffect } from "react";

const SESSION_DISMISS_KEY = "gbs_mobile_tablet_first_notice_dismissed_v2";

function detectMobileOrTabletDevice() {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { isMobileOrTablet: false, deviceLabel: "Desktop / Laptop" };
  }

  const ua = String(navigator.userAgent || "");
  const width = Number(window.innerWidth || 0);
  const maxTouchPoints = Number(navigator.maxTouchPoints || 0);
  const coarsePointer = Boolean(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  const uaMobileHint = Boolean(navigator.userAgentData && navigator.userAgentData.mobile === true);

  const isIPadOS = /Macintosh/i.test(ua) && maxTouchPoints > 1;
  const isTabletUA =
    isIPadOS ||
    /iPad|Tablet|PlayBook|Silk|Kindle|SM-T|Tab/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isPhoneUA =
    uaMobileHint ||
    /iPhone|iPod|BlackBerry|IEMobile|Opera Mini|webOS/i.test(ua) ||
    (/Android/i.test(ua) && /Mobile/i.test(ua));

  const isTabletViewport = width > 767 && width <= 1024;
  const isPhoneViewport = width > 0 && width <= 767;
  const isTouchTablet = coarsePointer && width > 0 && width <= 1280;

  if (isPhoneUA || isPhoneViewport) {
    return { isMobileOrTablet: true, deviceLabel: "Mobile Device" };
  }
  if (isTabletUA || isTabletViewport || isTouchTablet) {
    return { isMobileOrTablet: true, deviceLabel: "Tablet Device" };
  }
  return { isMobileOrTablet: false, deviceLabel: "Laptop / PC" };
}

/**
 * MobileExperienceNoticeModal
 * Displays immediately as the very first message when users open or launch the GBS System
 * on Mobile devices or Tablets:
 * "YOU WOULD ENJOY THE APPEARANCE IF YOU LAUNCH ON A LAPTOP OR PC."
 * Strictly zero HTML title tooltips.
 */
export default function MobileExperienceNoticeModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState("Mobile / Tablet Device");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const checkAndShow = () => {
      try {
        if (sessionStorage.getItem(SESSION_DISMISS_KEY) === "true") {
          return;
        }
      } catch { }

      const detected = detectMobileOrTabletDevice();
      if (detected.isMobileOrTablet) {
        setDeviceLabel(detected.deviceLabel);
        setIsOpen(true);
      } else {
        setIsOpen(false);
      }
    };

    checkAndShow();
    window.addEventListener("resize", checkAndShow);
    window.addEventListener("orientationchange", checkAndShow);
    return () => {
      window.removeEventListener("resize", checkAndShow);
      window.removeEventListener("orientationchange", checkAndShow);
    };
  }, []);

  if (!isOpen) return null;

  const handleContinueOnDevice = () => {
    try {
      sessionStorage.setItem(SESSION_DISMISS_KEY, "true");
    } catch { }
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
