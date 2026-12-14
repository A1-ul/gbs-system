import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import apiClient from "../../api/client/apiClient";
import { getServerBaseUrl } from "../../api/client/apiConfig";
import {
  getRoleBackgroundImage,
  getLocalFallbackAvatar,
  saveUserCustomPhoto
} from "../../utils/userAvatars";
import {
  encodeHdProfilePhotoFromFile,
  encodeHdProfilePhotoFromVideo
} from "../../utils/hdProfileImage";
import {
  acquireCameraStream,
  attachStreamToVideo,
  waitForVideoFrameReady,
  stopMediaStream,
  describeCameraError
} from "../../utils/universalCameraEngine";

const ORG_ADMIN_ROLES = new Set(["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR"]);

/**
 * PersonalisedLoginBackgroundModal
 * Universal HD Profile Photo & Personalised Login Background Studio across ALL GBS Dashboards.
 *
 * - Users: Upload HD photo, Capture Live HD Camera shot, Remove photo, Enable/Disable personalisation,
 *   and inspect live HD preview of how their exact Login Page background will render.
 * - Organisation Admins (Headmaster/Chancellor): Enable/disable org policy + inspect org stats.
 * - Platform Developer: Inspect live global engine telemetry, product breakdown, latency & global toggle.
 */
export default function PersonalisedLoginBackgroundModal({
  isOpen,
  onClose,
  currentUser = null,
  role = "ADMIN",
  isDeveloper = false
}) {
  const normRole = String(role || currentUser?.role || "ADMIN").trim().toUpperCase();
  const isOrgAdmin = !isDeveloper && ORG_ADMIN_ROLES.has(normRole);
  const fallbackBg = isDeveloper ? "/assets/real/developer_engineer.jpg" : getRoleBackgroundImage(normRole);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [statusData, setStatusData] = useState({
    hasCustomPhoto: false,
    personalisedLoginBackgroundEnabled: true,
    tenantPolicyEnabled: true,
    effectiveMode: "STANDARD",
    imageVersion: 0,
    width: 0,
    height: 0,
    previewUrl: null,
    updatedAt: null
  });

  const [localPreviewOverride, setLocalPreviewOverride] = useState(null);
  const [orgPolicy, setOrgPolicy] = useState(null);
  const [devHealth, setDevHealth] = useState(null);

  // Live HD Camera state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState("user");
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const stopCamera = useCallback(() => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setCameraOpen(false);
  }, []);

  const bindVideo = useCallback((el) => {
    videoRef.current = el;
    if (el && streamRef.current) {
      attachStreamToVideo(el, streamRef.current, { muted: true }).catch(() => { });
    }
  }, []);

  const toAbsoluteMediaUrl = (url) => {
    if (!url) return null;
    if (url.startsWith("http") || url.startsWith("data:")) return url;
    return `${getServerBaseUrl()}${url}`;
  };

  const fetchAllStatus = useCallback(async () => {
    setLoading(true);
    try {
      const reqs = [apiClient.get("/profile/login-background")];
      if (isOrgAdmin) reqs.push(apiClient.get("/tenants/me/login-background-policy"));
      if (isDeveloper) reqs.push(apiClient.get("/dev-control/login-background/health"));

      const results = await Promise.allSettled(reqs);
      const profileRes = results[0];
      if (profileRes?.status === "fulfilled" && profileRes.value?.data?.data) {
        const d = profileRes.value.data.data;
        setStatusData({
          ...d,
          previewUrl: toAbsoluteMediaUrl(d.previewUrl)
        });
        setLocalPreviewOverride(null);
      }

      if (isOrgAdmin && results[1]?.status === "fulfilled" && results[1].value?.data?.data) {
        setOrgPolicy(results[1].value.data.data);
      }
      if (isDeveloper && results[1]?.status === "fulfilled" && results[1].value?.data?.data) {
        setDevHealth(results[1].value.data.data);
      }
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || "Failed to load login background settings." });
    } finally {
      setLoading(false);
    }
  }, [isOrgAdmin, isDeveloper]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setFeedback(null);
      return undefined;
    }
    fetchAllStatus();
    return () => stopCamera();
  }, [isOpen, fetchAllStatus, stopCamera]);

  if (!isOpen) return null;

  const persistHdPhoto = async (encoded) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiClient.put("/profile/login-background/photo", {
        photoDataUrl: encoded.dataUrl,
        productId: "GBS_SCHOOL"
      });
      const d = res?.data?.data || {};
      const nextPreviewUrl = toAbsoluteMediaUrl(d.previewUrl) || encoded.dataUrl;
      setLocalPreviewOverride(encoded.dataUrl);
      setStatusData((prev) => ({
        ...prev,
        hasCustomPhoto: true,
        imageVersion: d.imageVersion || (prev.imageVersion || 0) + 1,
        width: d.width || encoded.width,
        height: d.height || encoded.height,
        effectiveMode: prev.personalisedLoginBackgroundEnabled && prev.tenantPolicyEnabled ? "PERSONALISED" : "STANDARD",
        previewUrl: nextPreviewUrl,
        updatedAt: new Date().toISOString()
      }));
      saveUserCustomPhoto(normRole, nextPreviewUrl, currentUser);
      setFeedback({
        type: "success",
        text: `HD photograph saved (${d.width || encoded.width}×${d.height || encoded.height}) and synchronized automatically with your Login Page background and ID Card.`
      });
      if (isOrgAdmin || isDeveloper) fetchAllStatus();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err?.response?.data?.message || err?.message || "Failed to save HD photograph."
      });
    } finally {
      setSaving(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setSaving(true);
    setFeedback(null);
    try {
      const encoded = await encodeHdProfilePhotoFromFile(file);
      await persistHdPhoto(encoded);
    } catch (err) {
      setSaving(false);
      setFeedback({ type: "error", text: err?.message || "Could not process selected photograph." });
    }
  };

  const handleStartHdCamera = async (facingOverride = cameraFacing) => {
    setFeedback(null);
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    try {
      const { stream } = await acquireCameraStream({
        facingMode: facingOverride,
        audio: false,
        width: 1920,
        height: 1080
      });
      streamRef.current = stream;
      setCameraFacing(facingOverride);
      setCameraOpen(true);
      if (videoRef.current) {
        await attachStreamToVideo(videoRef.current, stream, { muted: true });
      }
    } catch (err) {
      setCameraOpen(false);
      setFeedback({ type: "error", text: describeCameraError(err) });
    }
  };

  const handleCaptureHdCamera = async () => {
    const v = videoRef.current;
    if (!v) return;
    const ready = await waitForVideoFrameReady(v, 2200);
    if (!ready || !v.videoWidth) {
      setFeedback({ type: "error", text: "Camera is still focusing — please tap Capture HD Photo again." });
      return;
    }
    try {
      const encoded = encodeHdProfilePhotoFromVideo(v);
      stopCamera();
      await persistHdPhoto(encoded);
    } catch (err) {
      setFeedback({ type: "error", text: err?.message || "Failed to capture HD photo from camera." });
    }
  };

  const handleRemovePhoto = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await apiClient.delete("/profile/login-background/photo?productId=GBS_SCHOOL");
      setLocalPreviewOverride(null);
      setStatusData((prev) => ({
        ...prev,
        hasCustomPhoto: false,
        effectiveMode: "STANDARD",
        previewUrl: null,
        width: 0,
        height: 0
      }));
      saveUserCustomPhoto(normRole, "", currentUser);
      setFeedback({
        type: "success",
        text: "Personal photograph removed. Your login page has reverted to the standard HD real-life GBS background."
      });
      if (isOrgAdmin || isDeveloper) fetchAllStatus();
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || "Failed to remove photograph." });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleUserPref = async () => {
    const nextVal = !statusData.personalisedLoginBackgroundEnabled;
    setSaving(true);
    setFeedback(null);
    try {
      await apiClient.patch("/profile/login-background/preference", {
        enabled: nextVal,
        productId: "GBS_SCHOOL"
      });
      setStatusData((prev) => ({
        ...prev,
        personalisedLoginBackgroundEnabled: nextVal,
        effectiveMode: prev.hasCustomPhoto && nextVal && prev.tenantPolicyEnabled ? "PERSONALISED" : "STANDARD"
      }));
      setFeedback({
        type: "success",
        text: nextVal
          ? "Personalised HD login background enabled for your account."
          : "Personalised login background disabled. Standard HD GBS background will display when you sign in."
      });
      if (nextVal) fetchAllStatus();
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || "Failed to update preference." });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOrgPolicy = async () => {
    if (!orgPolicy) return;
    const nextVal = !orgPolicy.allowPersonalisedLoginBackgrounds;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiClient.patch("/tenants/me/login-background-policy", {
        enabled: nextVal,
        productId: "GBS_SCHOOL"
      });
      const updated = res?.data?.data;
      setOrgPolicy((prev) => ({ ...(prev || {}), allowPersonalisedLoginBackgrounds: updated?.allowPersonalisedLoginBackgrounds ?? nextVal }));
      setStatusData((prev) => ({
        ...prev,
        tenantPolicyEnabled: nextVal,
        effectiveMode: prev.hasCustomPhoto && prev.personalisedLoginBackgroundEnabled && nextVal ? "PERSONALISED" : "STANDARD"
      }));
      setFeedback({
        type: "success",
        text: `Organisation personalised login background policy ${nextVal ? "enabled" : "disabled"} for your institution.`
      });
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || "Failed to update organisation policy." });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleGlobalSetting = async () => {
    if (!devHealth) return;
    const nextVal = !devHealth.globalEnabled;
    setSaving(true);
    setFeedback(null);
    try {
      await apiClient.patch("/dev-control/login-background/global-settings", { globalEnabled: nextVal });
      await fetchAllStatus();
      setFeedback({
        type: "success",
        text: `Global platform personalised login background engine ${nextVal ? "enabled" : "disabled"}.`
      });
    } catch (err) {
      setFeedback({ type: "error", text: err?.response?.data?.message || "Failed to update global setting." });
    } finally {
      setSaving(false);
    }
  };

  const activePreviewSrc =
    statusData.hasCustomPhoto &&
    statusData.personalisedLoginBackgroundEnabled &&
    statusData.tenantPolicyEnabled &&
    (localPreviewOverride || statusData.previewUrl)
      ? (localPreviewOverride || statusData.previewUrl)
      : fallbackBg;

  const isPreviewPersonalised =
    statusData.hasCustomPhoto &&
    statusData.personalisedLoginBackgroundEnabled &&
    statusData.tenantPolicyEnabled &&
    Boolean(localPreviewOverride || statusData.previewUrl);

  const headerBg = isDeveloper
    ? "linear-gradient(135deg, #0b1528, #020617)"
    : "linear-gradient(135deg, #4a0404, #290202)";
  const accentBorder = isDeveloper ? "#38bdf8" : "#d4af37";

  const modalNode = (
    <div
      data-testid="personalised-login-bg-modal"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100050,
        background: "rgba(12, 8, 12, 0.72)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        overflowY: "auto"
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose?.();
        }
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "740px",
          maxHeight: "92vh",
          overflowY: "auto",
          background: "#ffffff",
          borderRadius: "18px",
          border: `2px solid ${accentBorder}`,
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.45)",
          color: "#161925",
          fontFamily: "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif"
        }}
      >
        {/* Header */}
        <div
          style={{
            background: headerBg,
            color: "#ffffff",
            padding: "16px 22px",
            borderBottom: `3px solid ${accentBorder}`,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px"
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1.14rem", fontFamily: "'Times New Roman', Times, serif", fontWeight: 900, letterSpacing: "0.4px" }}>
              🖼️ HD Personalised Login Background &amp; Profile Photo Studio
            </h3>
            <p style={{ margin: "3px 0 0", fontSize: "0.82rem", color: isDeveloper ? "#bae6fd" : "#f8d26e" }}>
              Your individual uploaded or camera-captured HD photograph automatically personalises your login background.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose?.();
            }}
            aria-label="Close Login Background Studio"
            style={{
              background: "rgba(255,255,255,0.12)",
              color: "#ffffff",
              border: `1px solid ${accentBorder}`,
              borderRadius: "8px",
              padding: "6px 12px",
              fontWeight: 800,
              cursor: "pointer"
            }}
          >
            ✕ Close
          </button>
        </div>

        <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "16px" }}>
          {feedback && (
            <div
              data-testid="login-bg-studio-feedback"
              style={{
                padding: "10px 14px",
                borderRadius: "10px",
                fontSize: "0.86rem",
                fontWeight: 700,
                background: feedback.type === "error" ? "#fef2f2" : "#ecfdf5",
                border: `1.5px solid ${feedback.type === "error" ? "#dc2626" : "#059669"}`,
                color: feedback.type === "error" ? "#991b1b" : "#065f46"
              }}
            >
              {feedback.type === "error" ? "⚠️ " : "✅ "}
              {feedback.text}
            </div>
          )}

          {/* Live HD Login Page Background Preview Stage */}
          <div
            data-testid="login-bg-live-preview"
            style={{
              position: "relative",
              width: "100%",
              aspectRatio: "16 / 9",
              borderRadius: "14px",
              overflow: "hidden",
              border: `2px solid ${accentBorder}`,
              background: "#111827"
            }}
          >
            <img
              src={activePreviewSrc}
              alt="Live HD Login Background Preview"
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "center 20%",
                display: "block",
                filter: "none"
              }}
              onError={(e) => {
                e.currentTarget.src = getLocalFallbackAvatar(normRole);
              }}
            />
            <div
              style={{
                position: "absolute",
                top: "12px",
                left: "12px",
                display: "flex",
                gap: "8px",
                flexWrap: "wrap"
              }}
            >
              <span
                style={{
                  background: isPreviewPersonalised ? "rgba(5, 150, 105, 0.9)" : "rgba(74, 4, 4, 0.88)",
                  color: "#ffffff",
                  padding: "5px 12px",
                  borderRadius: "999px",
                  fontSize: "0.76rem",
                  fontWeight: 800,
                  border: "1px solid rgba(255,255,255,0.4)"
                }}
              >
                {isPreviewPersonalised
                  ? `● HD Personalised Active${statusData.width && statusData.height ? ` (${statusData.width}×${statusData.height})` : ""}`
                  : "● Temporary Real-Life HD GBS Backdrop"}
              </span>
              {statusData.imageVersion > 0 && statusData.hasCustomPhoto && (
                <span
                  style={{
                    background: "rgba(15, 23, 42, 0.82)",
                    color: "#f8fafc",
                    padding: "5px 10px",
                    borderRadius: "999px",
                    fontSize: "0.74rem",
                    fontWeight: 700
                  }}
                >
                  Version v{statusData.imageVersion}
                </span>
              )}
            </div>
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                padding: "16px 16px 12px",
                background: "linear-gradient(to top, rgba(15,23,42,0.85), rgba(15,23,42,0))",
                color: "#ffffff",
                fontSize: "0.82rem",
                fontWeight: 700
              }}
            >
              {isPreviewPersonalised
                ? "This exact crystal-clear HD photograph automatically displays when you enter your account identifier on any GBS Login Page."
                : "Upload your official HD photograph or capture a live HD camera shot to replace this temporary real-life image."}
            </div>
          </div>

          {/* Live HD Camera Capture Drawer */}
          {cameraOpen && (
            <div
              style={{
                padding: "12px",
                borderRadius: "12px",
                background: "#f8fafc",
                border: `1.5px solid ${accentBorder}`,
                display: "flex",
                flexDirection: "column",
                gap: "10px"
              }}
            >
              <video
                ref={bindVideo}
                autoPlay
                playsInline
                muted
                style={{
                  width: "100%",
                  maxHeight: "300px",
                  objectFit: "cover",
                  borderRadius: "10px",
                  background: "#000000"
                }}
              />
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  data-testid="login-bg-snap-camera-btn"
                  disabled={saving}
                  onClick={handleCaptureHdCamera}
                  style={{
                    background: "#059669",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "8px",
                    padding: "9px 16px",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  📸 Capture HD Photograph
                </button>
                <button
                  type="button"
                  onClick={() => handleStartHdCamera(cameraFacing === "user" ? "environment" : "user")}
                  style={{
                    background: "#ffffff",
                    color: "#161925",
                    border: "1.5px solid #cbd5e1",
                    borderRadius: "8px",
                    padding: "9px 14px",
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  🔄 Flip Camera
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  style={{
                    background: "#ffffff",
                    color: "#991b1b",
                    border: "1.5px solid #fca5a5",
                    borderRadius: "8px",
                    padding: "9px 14px",
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  Cancel Camera
                </button>
              </div>
            </div>
          )}

          {/* User Photo Action Buttons */}
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            <label
              data-testid="login-bg-upload-label"
              style={{
                background: isDeveloper ? "#0284c7" : "#4a0404",
                color: "#ffffff",
                border: `1.5px solid ${accentBorder}`,
                borderRadius: "10px",
                padding: "9px 16px",
                fontWeight: 800,
                fontSize: "0.86rem",
                cursor: saving ? "wait" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px"
              }}
            >
              <span>{saving ? "⏳ Saving HD Photo..." : "📁 Upload HD Photograph"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={saving}
                onChange={handleFileChange}
                style={{ display: "none" }}
              />
            </label>

            <button
              type="button"
              data-testid="login-bg-open-camera-btn"
              disabled={saving}
              onClick={() => handleStartHdCamera(cameraFacing)}
              style={{
                background: "#059669",
                color: "#ffffff",
                border: "none",
                borderRadius: "10px",
                padding: "9px 16px",
                fontWeight: 800,
                fontSize: "0.86rem",
                cursor: "pointer"
              }}
            >
              📷 Live HD Camera Shot
            </button>

            {statusData.hasCustomPhoto && (
              <button
                type="button"
                data-testid="login-bg-remove-photo-btn"
                disabled={saving}
                onClick={handleRemovePhoto}
                style={{
                  background: "#fef2f2",
                  color: "#991b1b",
                  border: "1.5px solid #dc2626",
                  borderRadius: "10px",
                  padding: "9px 14px",
                  fontWeight: 800,
                  fontSize: "0.85rem",
                  cursor: "pointer"
                }}
              >
                🗑️ Remove Photo
              </button>
            )}
          </div>

          {/* Personal Preference Toggle */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
              padding: "12px 16px",
              borderRadius: "12px",
              background: "#f8fafc",
              border: "1.5px solid #e2e8f0"
            }}
          >
            <div>
              <strong style={{ display: "block", fontSize: "0.92rem", color: "#161925" }}>
                Personalised Login Background Preference
              </strong>
              <span style={{ fontSize: "0.8rem", color: "#475569" }}>
                {statusData.personalisedLoginBackgroundEnabled
                  ? "Enabled: Your individual HD photograph displays when you enter your identifier on the login page."
                  : "Disabled: The standard GBS HD backdrop displays even while your profile photograph stays saved."}
              </span>
            </div>
            <button
              type="button"
              data-testid="login-bg-pref-toggle-btn"
              disabled={saving || loading}
              onClick={handleToggleUserPref}
              style={{
                background: statusData.personalisedLoginBackgroundEnabled ? "#059669" : "#64748b",
                color: "#ffffff",
                border: "none",
                borderRadius: "999px",
                padding: "8px 18px",
                fontWeight: 800,
                fontSize: "0.82rem",
                cursor: "pointer"
              }}
            >
              {statusData.personalisedLoginBackgroundEnabled ? "✅ Enabled" : "⏸ Disabled"}
            </button>
          </div>

          {/* Organisation Admin Policy Panel (Headmaster / Chancellor) */}
          {isOrgAdmin && orgPolicy && (
            <div
              data-testid="login-bg-org-policy-panel"
              style={{
                padding: "14px 16px",
                borderRadius: "12px",
                background: "#fffbeb",
                border: "1.5px solid #d4af37",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px"
              }}
            >
              <div>
                <strong style={{ display: "block", color: "#4a0404", fontSize: "0.92rem" }}>
                  🏛️ Organisation Policy Control (Headmaster Authority)
                </strong>
                <span style={{ fontSize: "0.8rem", color: "#475569" }}>
                  Active Personalised Accounts in Your School: <strong>{orgPolicy.activeTenantImages ?? 0}</strong> • Status:{" "}
                  <strong>{orgPolicy.allowPersonalisedLoginBackgrounds ? "Allowed" : "Disabled by School Policy"}</strong>
                </span>
              </div>
              <button
                type="button"
                data-testid="login-bg-org-policy-toggle-btn"
                disabled={saving}
                onClick={handleToggleOrgPolicy}
                style={{
                  background: orgPolicy.allowPersonalisedLoginBackgrounds ? "#4a0404" : "#64748b",
                  color: "#ffffff",
                  border: "1.5px solid #d4af37",
                  borderRadius: "8px",
                  padding: "8px 14px",
                  fontWeight: 800,
                  fontSize: "0.8rem",
                  cursor: "pointer"
                }}
              >
                {orgPolicy.allowPersonalisedLoginBackgrounds ? "Disable for School" : "Enable for School"}
              </button>
            </div>
          )}

          {/* Platform Developer Telemetry & Global Control Panel */}
          {isDeveloper && devHealth && (
            <div
              data-testid="login-bg-dev-health-panel"
              style={{
                padding: "14px 16px",
                borderRadius: "12px",
                background: "#0f172a",
                border: "1.5px solid #38bdf8",
                color: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                gap: "10px"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div>
                  <strong style={{ color: "#38bdf8", fontSize: "0.94rem" }}>
                    🛡️ GBS Platform Login Background Engine Telemetry
                  </strong>
                  <div style={{ fontSize: "0.78rem", color: "#cbd5e1", marginTop: "2px" }}>
                    Service: <strong style={{ color: "#34d399" }}>{devHealth.serviceStatus}</strong> • Active HD Images:{" "}
                    <strong>{devHealth.activeProfileImages}</strong> • Avg Resolve:{" "}
                    <strong>{devHealth.avgResolutionLatencyMs} ms</strong> • Security Blocks:{" "}
                    <strong>{devHealth.securityBlocks}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="login-bg-dev-global-toggle-btn"
                  disabled={saving}
                  onClick={handleToggleGlobalSetting}
                  style={{
                    background: devHealth.globalEnabled ? "#059669" : "#b91c1c",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "8px",
                    padding: "7px 14px",
                    fontWeight: 800,
                    fontSize: "0.8rem",
                    cursor: "pointer"
                  }}
                >
                  {devHealth.globalEnabled ? "Global Engine: ON" : "Global Engine: OFF"}
                </button>
              </div>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {(devHealth.supportedProducts || []).map((p) => (
                  <span
                    key={p.id}
                    style={{
                      background: "rgba(56, 189, 248, 0.14)",
                      border: "1px solid rgba(56, 189, 248, 0.45)",
                      color: "#bae6fd",
                      padding: "3px 9px",
                      borderRadius: "999px",
                      fontSize: "0.72rem",
                      fontWeight: 700
                    }}
                  >
                    {p.id}: {devHealth.imagesByProduct?.[p.id] ?? 0}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
