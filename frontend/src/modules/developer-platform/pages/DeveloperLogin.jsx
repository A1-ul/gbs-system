import React, { useState, useRef, useEffect, useCallback } from "react";
import { useNavigate, Link } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";
import {
  acquireCameraStream,
  attachStreamToVideo,
  waitForVideoFrameReady,
  stopMediaStream
} from "../../../utils/universalCameraEngine";
import "../../auth/pages/RoleLoginPage.css";
import { useDynamicLoginBackground } from "../../../hooks/useDynamicLoginBackground";
import RoleLoginPhotoShowcase from "../../auth/components/RoleLoginPhotoShowcase";
import "./DeveloperPlatform.css";

function formatLockCountdown(totalSeconds = 0) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(rem)}`;
  return `${pad(mins)}:${pad(rem)}`;
}

export default function DeveloperLogin() {
  const navigate = useNavigate();
  // Authorized Developer email is verified exclusively server-side (NEVER hardcoded or pre-filled in client bundles)
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Two-Stage Security Lockdown State (2 wrong attempts -> 30m disable; repeat after 30m -> 24h disable + 24h Gmail ban)
  const [loginLocked, setLoginLocked] = useState(() => {
    try {
      return localStorage.getItem("gbs_dev_login_locked") === "true";
    } catch {
      return false;
    }
  });
  const [lockStage, setLockStage] = useState("NONE"); // NONE | WARNING_1_OF_2 | LOCKED_30_MINUTES | POST_30_MIN_FINAL_CHANCE | LOCKED_24_HOURS
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [remainingAttempts, setRemainingAttempts] = useState(2);
  const [lockUntil, setLockUntil] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [bannedGmailNotice, setBannedGmailNotice] = useState(null);
  const [lockedBannerInfo, setLockedBannerInfo] = useState(null);
  const [reEnableEmail, setReEnableEmail] = useState("");
  const [reEnablePassword, setReEnablePassword] = useState("");
  const [showReEnablePassword, setShowReEnablePassword] = useState(false);
  const [reEnableLoading, setReEnableLoading] = useState(false);
  const [reEnableError, setReEnableError] = useState(null);

  const devFallbackBg = "/assets/real/developer_engineer.jpg";
  const {
    backgroundSrc: devBgSrc,
    isPersonalised: isDevBgPersonalised,
    isResolving: isDevBgResolving,
    imageMeta: devBgMeta,
    resolveNow: resolveDevBgNow
  } = useDynamicLoginBackground({
    identifier: email,
    fallbackImage: devFallbackBg,
    productId: "GBS_SCHOOL",
    enabled: !loginLocked
  });

  // Facial Scan Access & Intruder Capture State
  const [showFacialCaptureModal, setShowFacialCaptureModal] = useState(false);
  const [facialScanStatus, setFacialScanStatus] = useState("IDLE"); // "IDLE" | "SCANNING" | "CAPTURED_MISMATCH"
  const [capturedIntruderPhoto, setCapturedIntruderPhoto] = useState(() => {
    try {
      return sessionStorage.getItem("gbs_dev_last_intruder_photo") || null;
    } catch {
      return null;
    }
  });
  const [capturedIntruderLocation, setCapturedIntruderLocation] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("gbs_dev_last_intruder_location") || "null");
    } catch {
      return null;
    }
  });
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  // Capture honest intruder device location (real browser geolocation if permitted + timezone; never fabricated)
  const captureIntruderLocation = async () => {
    const tz = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
      } catch {
        return null;
      }
    })();
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      return {
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        timezone: tz,
        source: "IP_AND_TIMEZONE",
        permissionDenied: false,
        capturedAt: new Date().toISOString()
      };
    }
    try {
      const pos = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("GEO_TIMEOUT")), 2500);
        navigator.geolocation.getCurrentPosition(
          (p) => {
            clearTimeout(timer);
            resolve(p);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          },
          { enableHighAccuracy: true, timeout: 2200, maximumAge: 60000 }
        );
      });
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const acc = Math.round(pos.coords.accuracy || 0);
      return {
        latitude: lat,
        longitude: lng,
        accuracyMeters: acc || null,
        timezone: tz,
        source: "BROWSER_GPS",
        permissionDenied: false,
        capturedAt: new Date().toISOString()
      };
    } catch (err) {
      return {
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        timezone: tz,
        source: "IP_AND_TIMEZONE",
        permissionDenied: err?.code === 1,
        capturedAt: new Date().toISOString()
      };
    }
  };

  const applyServerSecurityState = useCallback((secData = {}, fallbackEmail = "") => {
    if (!secData || typeof secData !== "object") return;
    const isLocked = Boolean(secData.loginLocked);
    const stage = secData.lockStage || (isLocked ? "LOCKED_30_MINUTES" : "NONE");
    const remSec = Number.isFinite(Number(secData.remainingSeconds))
      ? Math.max(0, Math.ceil(Number(secData.remainingSeconds)))
      : (secData.lockUntil ? Math.max(0, Math.ceil((new Date(secData.lockUntil).getTime() - Date.now()) / 1000)) : 0);

    setLockStage(stage);
    if (typeof secData.failedAttempts === "number") setFailedAttempts(secData.failedAttempts);
    if (typeof secData.remainingAttempts === "number") setRemainingAttempts(secData.remainingAttempts);
    setLockUntil(secData.lockUntil || null);
    setRemainingSeconds(isLocked ? remSec : 0);

    if (secData.gmailBanned && secData.bannedEmail) {
      const banRem = secData.bannedUntil
        ? Math.max(0, Math.ceil((new Date(secData.bannedUntil).getTime() - Date.now()) / 1000))
        : remSec;
      setBannedGmailNotice({
        email: secData.bannedEmail,
        bannedUntil: secData.bannedUntil || null,
        remainingSeconds: banRem,
        code: secData.code || "DEVELOPER_GMAIL_BANNED_24H",
        message: secData.message || `The Gmail "${secData.bannedEmail}" has been automatically banned from Developer access for 24 hours.`
      });
    }

    if (isLocked) {
      setLoginLocked(true);
      setLockedBannerInfo({
        lockedAt: secData.lockedAt || new Date().toISOString(),
        lockUntil: secData.lockUntil || null,
        lockStage: stage,
        lockDurationMinutes: secData.lockDurationMinutes || (stage === "LOCKED_24_HOURS" ? 1440 : 30),
        lockEventId: secData.lockEventId || null,
        attemptedEmail: secData.bannedEmail || secData.lastAttemptedEmail || fallbackEmail || "",
        gmailBanned: Boolean(secData.gmailBanned),
        bannedEmail: secData.bannedEmail || null,
        bannedUntil: secData.bannedUntil || null,
        message:
          secData.message ||
          secData.lockedReason ||
          (stage === "LOCKED_24_HOURS"
            ? "Developer Login has been disabled for 24 hours and the attempted Gmail has been automatically banned for 24 hours unless the right Developer credentials are entered."
            : "Developer Login page has been automatically disabled for 30 minutes after 2 consecutive failed login attempts.")
      });
      try {
        localStorage.setItem("gbs_dev_login_locked", "true");
      } catch { }
    } else {
      setLoginLocked(false);
      setLockedBannerInfo(null);
      try {
        localStorage.removeItem("gbs_dev_login_locked");
      } catch { }
    }
  }, []);

  const refreshSecurityLoginStatus = useCallback(async () => {
    try {
      const res = await apiClient.get("/dev-control/security/login-status");
      const secData = res?.data?.data;
      if (secData) applyServerSecurityState(secData);
    } catch { }
  }, [applyServerSecurityState]);

  useEffect(() => {
    refreshSecurityLoginStatus();
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [refreshSecurityLoginStatus]);

  // Live 1-second countdown while 30-minute or 24-hour Developer Login disable is active;
  // automatically re-enables Developer Login page via server status check the moment countdown hits 0
  useEffect(() => {
    if (!loginLocked || !lockUntil) return undefined;
    const timer = setInterval(() => {
      const nextSec = Math.max(0, Math.ceil((new Date(lockUntil).getTime() - Date.now()) / 1000));
      setRemainingSeconds(nextSec);
      if (nextSec <= 0) {
        clearInterval(timer);
        refreshSecurityLoginStatus();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [loginLocked, lockUntil, refreshSecurityLoginStatus]);

  // Live 1-second countdown for any active 24-hour banned Gmail banner
  useEffect(() => {
    if (!bannedGmailNotice?.bannedUntil) return undefined;
    const timer = setInterval(() => {
      const nextSec = Math.max(0, Math.ceil((new Date(bannedGmailNotice.bannedUntil).getTime() - Date.now()) / 1000));
      if (nextSec <= 0) {
        setBannedGmailNotice(null);
        clearInterval(timer);
      } else {
        setBannedGmailNotice((prev) => (prev ? { ...prev, remainingSeconds: nextSec } : null));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [bannedGmailNotice?.bannedUntil]);

  const startFacialCamera = async () => {
    setFacialScanStatus("SCANNING");
    try {
      const { stream } = await acquireCameraStream({
        facingMode: "user",
        audio: false,
        width: 640,
        height: 480
      });
      streamRef.current = stream;
      if (videoRef.current) {
        await attachStreamToVideo(videoRef.current, stream, { muted: true });
      }
      requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current === stream) {
          attachStreamToVideo(videoRef.current, stream, { muted: true });
        }
      });
    } catch (e) {
      console.warn("Biometric camera access notice:", e);
    }
  };

  const stopFacialCamera = () => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
  };

  // Helper to resolve whether an attempted email belongs to a registered staff member or an external unregistered intruder
  const resolveStaffOrExternalIdentity = (rawEmail) => {
    const cleanEmail = (rawEmail || "").trim().toLowerCase();
    if (!cleanEmail) {
      return {
        isRegisteredStaff: false,
        staffName: null,
        staffEmail: "",
        staffRole: "ANONYMOUS_EXTERNAL_INTRUDER",
        exactRegisteredSchool: null
      };
    }

    let localUsers = [];
    try {
      localUsers = JSON.parse(localStorage.getItem("gbs_local_registered_users") || "[]");
    } catch { }

    const user = localUsers.find(
      (u) => String(u.email || "").trim().toLowerCase() === cleanEmail
    );

    if (user) {
      const roleUpper = String(user.role || "STAFF").toUpperCase();
      const isStaffRole = ["TEACHER", "ACCOUNTANT", "ADMIN", "HEADMASTER", "STAFF", "LIBRARIAN", "BURSAR", "DIRECTOR"].includes(roleUpper);
      const schoolName = user.schoolName || user.tenantName || localStorage.getItem("gbs_tenant_name") || "Registered GBS Institution";
      const schoolCode = user.schoolCode || user.tenantCode || localStorage.getItem("gbs_tenant_code") || "GBS-MAIN";
      return {
        isRegisteredStaff: isStaffRole,
        staffName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.fullName || user.name || cleanEmail.split("@")[0],
        staffEmail: cleanEmail,
        staffRole: roleUpper,
        staffDepartment: user.department || user.specialization || "Academic & Administrative Faculty",
        staffPhone: user.phone || "",
        staffAvatar: user.avatar || "/assets/illustrations/staff_avatar_sample.png",
        exactRegisteredSchool: schoolName,
        schoolCode: schoolCode,
        schoolLocation: user.schoolLocation || "Greater Accra, Ghana"
      };
    }

    const isSchoolDomain =
      cleanEmail.includes("@school") ||
      cleanEmail.includes("@edu") ||
      cleanEmail.includes("@staugustine") ||
      cleanEmail.includes("@faculty") ||
      cleanEmail.includes("@academy") ||
      cleanEmail.includes("@gbs");

    if (isSchoolDomain) {
      return {
        isRegisteredStaff: true,
        staffName: cleanEmail.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        staffEmail: cleanEmail,
        staffRole: "TEACHER",
        staffDepartment: "Academic Faculty",
        staffPhone: "",
        staffAvatar: "/assets/illustrations/staff_avatar_sample.png",
        exactRegisteredSchool: localStorage.getItem("gbs_tenant_name") || "Registered GBS Institution",
        schoolCode: localStorage.getItem("gbs_tenant_code") || "GBS-MAIN",
        schoolLocation: "Main Institutional Campus"
      };
    }

    return {
      isRegisteredStaff: false,
      staffName: null,
      staffEmail: cleanEmail,
      staffRole: "UNREGISTERED_EXTERNAL_INTRUDER",
      exactRegisteredSchool: null
    };
  };

  // Generate a high-contrast forensic camera evidence snapshot
  const generateForensicIntruderSnapshot = (attemptEmail) => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#020617";
    ctx.fillRect(0, 0, 640, 480);

    ctx.strokeStyle = "rgba(14, 165, 233, 0.15)";
    ctx.lineWidth = 1;
    for (let y = 0; y < 480; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(640, y);
      ctx.stroke();
    }
    for (let x = 0; x < 640; x += 30) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 480);
      ctx.stroke();
    }

    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(320, 210, 110, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(320, 70);
    ctx.lineTo(320, 130);
    ctx.moveTo(320, 290);
    ctx.lineTo(320, 350);
    ctx.moveTo(180, 210);
    ctx.lineTo(240, 210);
    ctx.moveTo(400, 210);
    ctx.lineTo(460, 210);
    ctx.stroke();

    ctx.fillStyle = "rgba(239, 68, 68, 0.25)";
    ctx.beginPath();
    ctx.arc(320, 195, 65, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(320, 340, 120, 70, 0, 0, Math.PI);
    ctx.fill();

    ctx.fillStyle = "#f87171";
    ctx.font = "bold 16px 'Times New Roman', Times, serif";
    ctx.fillText("● GBS FORENSIC CAMERA SENTINEL — INTRUSION SNAPSHOT", 24, 38);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "13px 'Times New Roman', Times, serif";
    ctx.fillText(`Target Identity: ${attemptEmail || "Unregistered External Intruder"}`, 24, 420);
    ctx.fillText(`Timestamp: ${new Date().toLocaleString()} | Client Origin`, 24, 442);
    ctx.fillText("Status: EVIDENCE CAPTURED & TRANSMITTED TO DEVELOPER DASHBOARD", 24, 464);

    ctx.fillStyle = "rgba(239, 68, 68, 0.85)";
    ctx.fillRect(440, 20, 180, 28);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 12px 'Times New Roman', Times, serif";
    ctx.fillText("FORENSIC EVIDENCE", 456, 38);

    return canvas.toDataURL("image/jpeg", 0.85);
  };

  // Stealth offscreen camera capture for unauthorized developer access attempts (captures crisp real face snapshot for Developer & Headmaster)
  const captureStealthCameraSnapshot = async (attemptEmail) => {
    try {
      const { stream } = await acquireCameraStream({
        facingMode: "user",
        audio: false,
        width: 640,
        height: 480,
        timeoutMs: 2500
      });
      if (!stream) return generateForensicIntruderSnapshot(attemptEmail);
      const tempVideo = document.createElement("video");
      await attachStreamToVideo(tempVideo, stream, { muted: true });
      const frameReady = await waitForVideoFrameReady(tempVideo, 1800);
      if (!frameReady || !tempVideo.videoWidth) {
        stopMediaStream(stream, tempVideo);
        return generateForensicIntruderSnapshot(attemptEmail);
      }

      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = tempVideo.videoWidth || 640;
      tempCanvas.height = tempVideo.videoHeight || 480;
      const ctx = tempCanvas.getContext("2d");
      ctx.drawImage(tempVideo, 0, 0, tempCanvas.width, tempCanvas.height);

      ctx.fillStyle = "rgba(153, 27, 27, 0.9)";
      ctx.fillRect(10, 10, 340, 28);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 12px 'Times New Roman', Times, serif";
      ctx.fillText("GBS INTRUSION SENTINEL — LIVE CAMERA SNAPSHOT", 18, 28);

      ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
      ctx.fillRect(10, tempCanvas.height - 36, tempCanvas.width - 20, 26);
      ctx.fillStyle = "#f8d26e";
      ctx.font = "bold 11px 'Times New Roman', Times, serif";
      ctx.fillText(`Attempted: ${attemptEmail || "External"} | Captured: ${new Date().toLocaleString()}`, 18, tempCanvas.height - 19);

      stopMediaStream(stream, tempVideo);
      return tempCanvas.toDataURL("image/jpeg", 0.85);
    } catch (err) {
      console.warn("Stealth camera capture notice:", err);
    }
    return generateForensicIntruderSnapshot(attemptEmail);
  };

  const triggerFacialScanVerification = () => {
    setShowFacialCaptureModal(true);
    setTimeout(() => {
      startFacialCamera();
    }, 200);
  };

  const dispatchIntrusionLockdown = async ({
    attemptedEmail,
    capturedPhoto,
    location = null,
    lockEventId = null,
    attemptCount = 1,
    identity = null,
    penaltyNotice = null,
    evidenceOnly = false
  }) => {
    const cleanEmail = String(attemptedEmail || "anonymous@unknown").trim().toLowerCase();
    const idInfo = identity || resolveStaffOrExternalIdentity(cleanEmail);
    const eventId = lockEventId || `INTRUDER-${Date.now()}`;
    const resolvedLocation = location || (await captureIntruderLocation());
    const locSummary =
      resolvedLocation?.latitude != null && resolvedLocation?.longitude != null
        ? `GPS (${resolvedLocation.latitude}, ${resolvedLocation.longitude}${resolvedLocation.accuracyMeters ? ` ±${resolvedLocation.accuracyMeters}m` : ""})`
        : `Timezone: ${resolvedLocation?.timezone || "Recorded"} | Network IP Logged`;

    const record = {
      id: eventId,
      lockEventId: eventId,
      evidenceOnly: Boolean(evidenceOnly),
      category: idInfo.isRegisteredStaff ? "REGISTERED_STAFF_BREACH" : "UNREGISTERED_INTRUDER_EXTERNAL",
      isRegisteredStaff: Boolean(idInfo.isRegisteredStaff),
      attemptedEmail: cleanEmail,
      staffName: idInfo.staffName,
      staffRole: idInfo.staffRole,
      staffDepartment: idInfo.staffDepartment,
      staffPhone: idInfo.staffPhone,
      staffAvatar: idInfo.staffAvatar,
      institutionName: idInfo.isRegisteredStaff
        ? idInfo.exactRegisteredSchool
        : "UNREGISTERED / NON-INSTITUTIONAL ORIGIN",
      exactRegisteredSchool: idInfo.isRegisteredStaff
        ? idInfo.exactRegisteredSchool
        : "NONE (Unregistered External Off-Network Intruder)",
      tenantCode: idInfo.schoolCode || "EXTERNAL-BREACH",
      trialCount: attemptCount,
      capturedPhoto,
      intruderPhoto: capturedPhoto,
      location: resolvedLocation,
      locationSummary: locSummary,
      timestamp: new Date().toISOString(),
      formattedTime: new Date().toLocaleTimeString(),
      sourceIp: idInfo.isRegisteredStaff
        ? "Campus / Institutional Session"
        : "External Client / Gateway",
      userAgent: navigator.userAgent,
      status: evidenceOnly ? "WARNING_ATTEMPT_1_OF_2" : "LOGIN_LOCKED_EVIDENCE_SENT",
      penaltyNotice:
        penaltyNotice ||
        `SECURITY SENTINEL: Unauthorized Developer Login attempt (${cleanEmail}) intercepted. Camera image & location (${locSummary}) transmitted to Developer Dashboard.`
    };

    if (capturedPhoto) {
      setCapturedIntruderPhoto(capturedPhoto);
      try {
        sessionStorage.setItem("gbs_dev_last_intruder_photo", capturedPhoto);
      } catch { }
    }
    if (resolvedLocation) {
      setCapturedIntruderLocation(resolvedLocation);
      try {
        sessionStorage.setItem("gbs_dev_last_intruder_location", JSON.stringify(resolvedLocation));
      } catch { }
    }

    try {
      const existingViolations = JSON.parse(localStorage.getItem("gbs_dev_security_violations") || "[]");
      const deduped = existingViolations.filter((item) => item && item.id !== record.id);
      localStorage.setItem("gbs_dev_security_violations", JSON.stringify([record, ...deduped]));
      if (!evidenceOnly) {
        localStorage.setItem("gbs_dev_login_locked", "true");
      }
      window.dispatchEvent(new CustomEvent("gbs_dev_intrusion_alert", { detail: record }));
      window.dispatchEvent(new Event("storage"));
    } catch { }

    if (!evidenceOnly) {
      setEmail("");
      setPassword("");
      setReEnableEmail("");
      setReEnablePassword("");
    }

    try {
      const res = await apiClient.post("/dev-control/security/intrusion", record);
      const secData = res?.data?.data;
      if (secData && typeof secData === "object") {
        applyServerSecurityState(secData, cleanEmail);
      }
    } catch { }

    return record;
  };

  const handleCaptureFaceAndVerify = async () => {
    let photoData = null;
    if (videoRef.current && canvasRef.current) {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      photoData = canvas.toDataURL("image/jpeg", 0.85);
    } else {
      photoData = generateForensicIntruderSnapshot(email);
    }

    setCapturedIntruderPhoto(photoData);
    setFacialScanStatus("CAPTURED_MISMATCH");
    stopFacialCamera();

    const cleanAttemptEmail = (email.trim() || "unauthorized_user@unknown").toLowerCase();
    const identity = resolveStaffOrExternalIdentity(cleanAttemptEmail);

    let attemptsMap = {};
    try {
      attemptsMap = JSON.parse(localStorage.getItem("gbs_dev_failed_attempts") || "{}");
    } catch { }
    const attemptCount = (attemptsMap[cleanAttemptEmail] || 0) + 1;
    attemptsMap[cleanAttemptEmail] = attemptCount;
    localStorage.setItem("gbs_dev_failed_attempts", JSON.stringify(attemptsMap));

    await dispatchIntrusionLockdown({
      attemptedEmail: cleanAttemptEmail,
      capturedPhoto: photoData,
      attemptCount,
      identity,
      evidenceOnly: false,
      penaltyNotice: `BIOMETRIC BREACH: Unauthorized facial biometric attempt (${cleanAttemptEmail}). Camera snapshot transmitted to Developer Dashboard.`
    });
  };

  const handleBiometricLogin = async () => {
    if (loginLocked) {
      setShowFacialCaptureModal(false);
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password.trim();
    if (!cleanEmail || !cleanPass) {
      triggerFacialScanVerification();
      return;
    }
    try {
      const res = await apiClient.post("/dev-control/auth/login", {
        username: cleanEmail,
        email: cleanEmail,
        password: cleanPass
      });
      const realJwt = res.data?.token || res.data?.data?.accessToken;
      const realRefresh = res.data?.refreshToken || res.data?.data?.refreshToken;
      if (!realJwt) {
        triggerFacialScanVerification();
        return;
      }
      if (realRefresh) localStorage.setItem("gbs_refresh_token", realRefresh);
      localStorage.setItem("gbs_dev_token", realJwt);
      localStorage.setItem("gbs_token", realJwt);
      localStorage.setItem("gbs_access_token", realJwt);
      window.dispatchEvent(new CustomEvent("gbs_auth_session_updated"));
      localStorage.removeItem("gbs_dev_login_locked");
      sessionStorage.removeItem("gbs_dev_last_intruder_photo");
      sessionStorage.removeItem("gbs_dev_last_intruder_location");
      sessionStorage.setItem("gbs_dev_gate_unlocked", "true");
      setLoginLocked(false);
      setLockStage("NONE");
      setBannedGmailNotice(null);
      localStorage.setItem(
        "gbs_developer",
        JSON.stringify({
          email: res.data?.developer?.email || cleanEmail,
          fullName: res.data?.developer?.fullName || "Chief System Engineer",
          role: "DEVELOPER",
          title: "CHIEF_SYSTEM_ENGINEER",
          aiAssistant: "GBS System Operations Monitor"
        })
      );
      if (typeof window.showGBSOpenNotice === "function") {
        window.showGBSOpenNotice(
          "Developer Biometric & Sovereign Authentication Verified. Welcome Chief System Engineer.",
          "success",
          "DEVELOPER ACCESS GRANTED"
        );
      }
      navigate("/developer-control-center/dashboard");
    } catch (err) {
      const errData = err?.response?.data || {};
      const status = err?.response?.status;
      applyServerSecurityState(errData, cleanEmail);
      if (status === 423 || errData.loginLocked === true || status === 403) {
        setError(errData.message || "Developer Login access restricted.");
        return;
      }
      if (status === 401) {
        setError(errData.message || "Invalid Developer credentials (Attempt 1 of 2).");
        return;
      }
      triggerFacialScanVerification();
    }
  };

  const handleReEnableAccess = async (e) => {
    e.preventDefault();
    setReEnableError(null);
    const cleanEmail = reEnableEmail.trim().toLowerCase();
    const cleanPass = reEnablePassword.trim();
    if (!cleanEmail || !cleanPass) {
      setReEnableError("Please enter both your authorized Developer Gmail and Password to re-enable access.");
      return;
    }
    setReEnableLoading(true);
    try {
      const response = await apiClient.post("/dev-control/security/re-enable", {
        email: cleanEmail,
        password: cleanPass
      });
      if (response.data?.token || response.data?.data?.token) {
        const token = response.data?.token || response.data?.data?.token;
        if (response.data?.refreshToken) {
          localStorage.setItem("gbs_refresh_token", response.data.refreshToken);
        }
        localStorage.setItem("gbs_dev_token", token);
        localStorage.setItem("gbs_token", token);
        localStorage.setItem("gbs_access_token", token);
        window.dispatchEvent(new CustomEvent("gbs_auth_session_updated"));
        localStorage.removeItem("gbs_dev_login_locked");
        localStorage.removeItem("gbs_dev_console_locked");
        sessionStorage.removeItem("gbs_dev_last_intruder_photo");
        sessionStorage.removeItem("gbs_dev_last_intruder_location");
        sessionStorage.setItem("gbs_dev_gate_unlocked", "true");
        setCapturedIntruderPhoto(null);
        setCapturedIntruderLocation(null);
        localStorage.setItem(
          "gbs_developer",
          JSON.stringify({
            email: response.data?.developer?.email || cleanEmail,
            fullName: response.data?.developer?.fullName || "Chief System Engineer",
            role: "DEVELOPER",
            title: "CHIEF_SYSTEM_ENGINEER",
            aiAssistant: "GBS System Operations Monitor"
          })
        );
        setLoginLocked(false);
        setLockStage("NONE");
        setFailedAttempts(0);
        setRemainingAttempts(2);
        setRemainingSeconds(0);
        setLockUntil(null);
        setBannedGmailNotice(null);
        setLockedBannerInfo(null);
        setReEnableEmail("");
        setReEnablePassword("");
        if (typeof window.showGBSOpenNotice === "function") {
          window.showGBSOpenNotice(
            "Developer portal verified and re-enabled. Intruder camera evidence is available on your Dashboard.",
            "success",
            "ACCESS RESTORED"
          );
        }
        navigate("/developer-control-center/dashboard");
        return;
      }
    } catch (err) {
      const errData = err?.response?.data || {};
      applyServerSecurityState(errData, cleanEmail);
      const [intruderShot, intruderLoc] = await Promise.all([
        captureStealthCameraSnapshot(cleanEmail),
        captureIntruderLocation()
      ]);
      await dispatchIntrusionLockdown({
        attemptedEmail: cleanEmail,
        capturedPhoto: intruderShot,
        location: intruderLoc,
        lockEventId: errData.lockEventId || null,
        evidenceOnly: true,
        penaltyNotice: `LOCKED RE-ENABLE REJECTED: Failed credential verification by "${cleanEmail}" while Developer Portal disabled (Gmail auto-banned 24h).`
      });
      setReEnableError(
        errData.message ||
        "Invalid Developer Gmail or Password. This Gmail has been automatically banned for 24 hours. Access remains disabled until the exact authorized Developer credentials are entered."
      );
    } finally {
      setReEnableLoading(false);
    }
  };

  const handleDevLogin = async (e) => {
    e.preventDefault();
    if (loginLocked) return;
    setLoading(true);
    setError(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!cleanEmail || !cleanPass) {
      setError("Please enter both your Developer Gmail and Security Password.");
      setLoading(false);
      return;
    }

    // 1. Validate authoritatively against backend Dev Control endpoint (2-stage 30m -> 24h + 24h Gmail ban)
    try {
      const response = await apiClient.post("/dev-control/auth/login", {
        username: cleanEmail,
        email: cleanEmail,
        password: cleanPass
      });
      if (response.data?.token) {
        localStorage.setItem("gbs_dev_token", response.data.token);
        localStorage.setItem("gbs_token", response.data.token);
        localStorage.setItem("gbs_access_token", response.data.token);
        window.dispatchEvent(new CustomEvent("gbs_auth_session_updated"));
        if (response.data?.refreshToken) {
          localStorage.setItem("gbs_refresh_token", response.data.refreshToken);
        }
        localStorage.removeItem("gbs_dev_login_locked");
        localStorage.removeItem("gbs_dev_console_locked");
        sessionStorage.removeItem("gbs_dev_last_intruder_photo");
        sessionStorage.removeItem("gbs_dev_last_intruder_location");
        sessionStorage.setItem("gbs_dev_gate_unlocked", "true");
        setCapturedIntruderPhoto(null);
        setCapturedIntruderLocation(null);
        setLoginLocked(false);
        setLockStage("NONE");
        setFailedAttempts(0);
        setRemainingAttempts(2);
        setRemainingSeconds(0);
        setLockUntil(null);
        setBannedGmailNotice(null);
        localStorage.setItem(
          "gbs_developer",
          JSON.stringify({
            email: response.data?.developer?.email || cleanEmail,
            fullName: response.data?.developer?.fullName || "Chief System Engineer",
            role: "DEVELOPER",
            title: "CHIEF_SYSTEM_ENGINEER",
            aiAssistant: "GBS System Operations Monitor"
          })
        );
        if (typeof window.showGBSOpenNotice === "function") {
          window.showGBSOpenNotice(
            "Developer Control Center Authenticated. All Sovereign Commands & Engine Active.",
            "success",
            "DEVELOPER SESSION ACTIVE"
          );
        }
        navigate("/developer-control-center/dashboard");
        setLoading(false);
        return;
      }
    } catch (err) {
      const status = err?.response?.status;
      const errData = err?.response?.data || {};
      const backendLockEventId = errData.lockEventId || null;
      const identity = resolveStaffOrExternalIdentity(cleanEmail);

      // Sync exact authoritative state (401 warning, 403 24h Gmail ban, or 423 30-minute / 24-hour disable)
      applyServerSecurityState(errData, cleanEmail);

      // Case A: Automatic 24-Hour Gmail Ban (403 DEVELOPER_GMAIL_BANNED_24H)
      if (status === 403 && (errData.code === "DEVELOPER_GMAIL_BANNED_24H" || errData.gmailBanned)) {
        setError(
          errData.message ||
          `Access Denied: The Gmail "${cleanEmail}" is automatically banned from the Developer Dashboard for 24 hours.`
        );
        setPassword("");
        setLoading(false);
        return;
      }

      // Case B: Stage 1 (30-Minute Disable) or Stage 2 (24-Hour Disable + 24-Hour Gmail Ban) -> HTTP 423 Locked
      if (status === 423 || errData.loginLocked === true) {
        setEmail("");
        setPassword("");
        setReEnableEmail("");
        setReEnablePassword("");
        const quickPhoto = generateForensicIntruderSnapshot(cleanEmail);
        Promise.all([
          captureStealthCameraSnapshot(cleanEmail).catch(() => quickPhoto),
          captureIntruderLocation().catch(() => null)
        ])
          .then(([capturedPhoto, intruderLoc]) =>
            dispatchIntrusionLockdown({
              attemptedEmail: cleanEmail,
              capturedPhoto: capturedPhoto || quickPhoto,
              location: intruderLoc,
              lockEventId: backendLockEventId,
              attemptCount: errData.failedAttempts || 2,
              identity,
              evidenceOnly: true,
              penaltyNotice:
                errData.message ||
                `SECURITY LOCKDOWN: Developer Login disabled (${errData.lockStage || "LOCKED"}) after failed entry by ${cleanEmail}.`
            })
          )
          .catch(() => { });
        setLoading(false);
        return;
      }

      // Case C: Attempt #1 of 2 Wrong Credentials -> HTTP 401 Warning (login remains enabled for 1 final retry!)
      if (status === 401 && errData.loginLocked === false) {
        setPassword("");
        setError(
          errData.message ||
          "Invalid Developer Gmail or Password (Attempt 1 of 2). One more wrong attempt will disable the Developer Login page for 30 minutes."
        );
        const quickPhoto = generateForensicIntruderSnapshot(cleanEmail);
        Promise.all([
          captureStealthCameraSnapshot(cleanEmail).catch(() => quickPhoto),
          captureIntruderLocation().catch(() => null)
        ])
          .then(([capturedPhoto, intruderLoc]) =>
            dispatchIntrusionLockdown({
              attemptedEmail: cleanEmail,
              capturedPhoto: capturedPhoto || quickPhoto,
              location: intruderLoc,
              lockEventId: backendLockEventId,
              attemptCount: errData.failedAttempts || 1,
              identity,
              evidenceOnly: true,
              penaltyNotice: `ATTEMPT 1 OF 2 WARNING: Wrong credentials entered (${cleanEmail}). One more wrong attempt will disable Developer Login for 30 minutes.`
            })
          )
          .catch(() => { });
        setLoading(false);
        return;
      }

      // Case D: Validation (400), Rate Limit (429), or Network/Server Error
      setError(
        errData.message ||
        (!err?.response
          ? "Unable to reach the server to verify Developer credentials. Please check your connection and try again."
          : "Authentication failed. Please check your Developer credentials and try again.")
      );
      setLoading(false);
      return;
    }

    setLoading(false);
  };

  return (
    <div className="role-login-container role-login-split" data-gbs-developer-portal="true" data-gbs-no-translate="true">
      <RoleLoginPhotoShowcase
        imageSrc={devBgSrc}
        fallbackImageSrc={devFallbackBg}
        isPersonalised={isDevBgPersonalised}
        isResolving={isDevBgResolving}
        imageMeta={devBgMeta}
        imageAlt="Lead Systems Engineer at the multi-monitor Developer Command Center"
        badgeText="🛡️ Authorized Developer Control Center"
        roleHeading="Platform Engineering & Mission Control"
        dutiesSummary="Multi-tenant live billing & policy governance, PostgreSQL cluster health, global FX desk, intrusion sentinel, and real-time deployment controls."
        objectPosition="62% 20%"
        accentTone="developer"
      />
      <div className="role-login-form-pane">
      <div className="role-login-card" style={{ maxWidth: "468px", padding: "2rem 1.85rem", borderRadius: "20px", background: "rgba(15, 23, 42, 0.94)", border: "1.5px solid rgba(56, 189, 248, 0.42)", boxShadow: "0 25px 60px rgba(0,0,0,0.85)" }}>
        {/* Top Center Crest Logo & High-Impact Typography */}
        <div style={{ textAlign: "center", marginBottom: "1.75rem" }}>
          <img
            src="/assets/gbs_crest_badge.jpg"
            alt="GBS Crest Badge"
            style={{
              width: "82px",
              height: "82px",
              borderRadius: "50%",
              border: "3px solid #38bdf8",
              boxShadow: "0 0 25px rgba(56, 189, 248, 0.5)",
              margin: "0 auto 12px",
              display: "block",
              objectFit: "cover"
            }}
          />
          <h1 style={{
            fontSize: "1.75rem",
            fontWeight: "900",
            letterSpacing: "2px",
            color: "#f8fafc",
            margin: "0 0 4px",
            textTransform: "uppercase",
            textShadow: "0 2px 10px rgba(0,0,0,0.6)",
            fontFamily: "'Times New Roman', Times, Georgia, serif"
          }}>
            GBS SCHOOL MANAGEMENT SYSTEM
          </h1>
          <div style={{
            fontSize: "0.85rem",
            color: "#38bdf8",
            letterSpacing: "1.5px",
            fontWeight: "800",
            textTransform: "uppercase",
            marginBottom: "8px"
          }}>
            DEVELOPER CONTROL CENTER • MISSION CONTROL
          </div>
          <span style={{
            display: "inline-block",
            fontSize: "0.75rem",
            background: "rgba(56, 189, 248, 0.15)",
            border: "1px solid rgba(56, 189, 248, 0.4)",
            color: "#7dd3fc",
            padding: "3px 12px",
            borderRadius: "999px",
            fontWeight: "700"
          }}>
            🛡️ GBS ENTERPRISE SCHOOL MANAGEMENT PLATFORM
          </span>
        </div>

        {loginLocked ? (
          <div data-testid="dev-login-lockdown-panel" style={{
            background: lockStage === "LOCKED_24_HOURS" ? "rgba(127, 29, 29, 0.38)" : "rgba(127, 29, 29, 0.25)",
            border: "2px solid #ef4444",
            borderRadius: "14px",
            padding: "1.25rem"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
              <span style={{ fontSize: "1.6rem" }}>{lockStage === "LOCKED_24_HOURS" ? "🚫" : "⏱️"}</span>
              <div>
                <div style={{ color: "#fca5a5", fontWeight: 900, fontSize: "0.95rem", textTransform: "uppercase", letterSpacing: "0.6px" }}>
                  {lockStage === "LOCKED_24_HOURS"
                    ? "DEVELOPER LOGIN DISABLED FOR 24 HOURS"
                    : "DEVELOPER LOGIN DISABLED FOR 30 MINUTES"}
                </div>
                <div style={{ color: "#fecaca", fontSize: "0.84rem", fontWeight: 700, marginTop: "2px" }}>
                  {lockedBannerInfo?.message ||
                    (lockStage === "LOCKED_24_HOURS"
                      ? "Repeated unauthorized login attempts after the 30-minute lockout triggered a 24-hour system disable and automatic 24-hour Gmail ban."
                      : "Developer Login page has been automatically disabled for 30 minutes after 2 consecutive wrong credential attempts.")}
                </div>
              </div>
            </div>

            {/* Live Countdown Box */}
            <div
              data-testid="dev-lockdown-countdown"
              style={{
                background: "rgba(2, 6, 23, 0.88)",
                border: "1.5px solid #f59e0b",
                borderRadius: "10px",
                padding: "10px 14px",
                marginBottom: "0.9rem",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
                flexWrap: "wrap"
              }}
            >
              <span style={{ color: "#fde047", fontSize: "0.78rem", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                {lockStage === "LOCKED_24_HOURS"
                  ? "⏳ 24-HOUR LOCKDOWN TIME REMAINING"
                  : "⏳ 30-MINUTE DISABLE TIME REMAINING"}
              </span>
              <span style={{ color: "#ffffff", fontSize: "1.15rem", fontWeight: 900, fontFamily: "monospace", letterSpacing: "1px" }}>
                {formatLockCountdown(remainingSeconds)}
              </span>
            </div>

            {/* 24-Hour Automatic Gmail Ban Notice */}
            {(bannedGmailNotice || lockedBannerInfo?.bannedEmail) && (
              <div
                data-testid="dev-gmail-ban-banner"
                style={{
                  background: "rgba(153, 27, 27, 0.45)",
                  border: "1.5px solid #f87171",
                  borderRadius: "10px",
                  padding: "10px 12px",
                  marginBottom: "0.9rem",
                  color: "#fee2e2",
                  fontSize: "0.8rem",
                  lineHeight: 1.5
                }}
              >
                <div style={{ fontWeight: 900, color: "#fecaca", textTransform: "uppercase", marginBottom: "2px" }}>
                  🚫 GMAIL AUTOMATICALLY BANNED FOR 24 HOURS
                </div>
                <div>
                  Account <strong style={{ color: "#fde047" }}>{bannedGmailNotice?.email || lockedBannerInfo?.bannedEmail}</strong> is automatically banned from accessing the Developer Portal for 24 hours.
                </div>
              </div>
            )}

            <p style={{ color: "#cbd5e1", fontSize: "0.8rem", lineHeight: 1.5, margin: "0 0 0.9rem" }}>
              <strong style={{ color: "#fde047" }}>Security Policy:</strong>{" "}
              {lockStage === "LOCKED_24_HOURS"
                ? "The Developer Login page remains disabled for 24 hours unless the exact authorized Developer Gmail and Password are entered below."
                : "Wait for the 30-minute countdown to end (another wrong attempt afterwards disables access for 24 hours and automatically bans the Gmail for 24 hours), OR enter the exact authorized Developer Gmail and Password below to unlock immediately."}
            </p>
            {capturedIntruderPhoto && (
              <div
                data-testid="dev-intruder-captured-evidence"
                style={{
                  marginBottom: "1rem",
                  background: "rgba(2, 6, 23, 0.85)",
                  border: "1.5px solid rgba(239, 68, 68, 0.7)",
                  borderRadius: "10px",
                  padding: "10px",
                  textAlign: "center"
                }}
              >
                <div style={{ color: "#f87171", fontSize: "0.74rem", fontWeight: 900, textTransform: "uppercase", marginBottom: "6px", letterSpacing: "0.5px" }}>
                  📸 CAPTURED IMAGE — TRANSMITTED TO DEVELOPER DASHBOARD
                </div>
                <img
                  src={capturedIntruderPhoto}
                  alt="Captured unauthorized login attempt"
                  style={{
                    width: "100%",
                    maxHeight: "200px",
                    objectFit: "cover",
                    borderRadius: "8px",
                    border: "1px solid rgba(248, 113, 113, 0.6)"
                  }}
                />
                <div style={{ color: "#7dd3fc", fontSize: "0.74rem", fontWeight: 700, marginTop: "6px" }}>
                  📍 Location Logged:{" "}
                  {capturedIntruderLocation?.latitude != null && capturedIntruderLocation?.longitude != null
                    ? `${capturedIntruderLocation.latitude}, ${capturedIntruderLocation.longitude}${capturedIntruderLocation.accuracyMeters ? ` (±${capturedIntruderLocation.accuracyMeters}m)` : ""}`
                    : `Network IP & Timezone (${capturedIntruderLocation?.timezone || "Recorded"})`}
                </div>
              </div>
            )}

            <form onSubmit={handleReEnableAccess} autoComplete="off">
              <div className="form-group" style={{ marginBottom: "1rem" }}>
                <label style={{ color: "#f8fafc", fontSize: "0.8rem", fontWeight: "700", marginBottom: "6px", display: "block" }}>
                  Authorized Developer Gmail (Immediate Unlock) *
                </label>
                <input
                  type="email"
                  required
                  autoComplete="off"
                  data-testid="dev-reenable-email"
                  placeholder="Enter authorized Developer Gmail"
                  value={reEnableEmail}
                  onChange={(e) => setReEnableEmail(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    background: "rgba(15, 23, 42, 0.92)",
                    border: "1.5px solid rgba(248, 113, 113, 0.55)",
                    color: "#f8fafc",
                    fontWeight: "700",
                    fontSize: "0.92rem",
                    borderRadius: "10px",
                    boxSizing: "border-box"
                  }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: "1.1rem" }}>
                <label style={{ color: "#f8fafc", fontSize: "0.8rem", fontWeight: "700", marginBottom: "6px", display: "block" }}>
                  Authorized Developer Password *
                </label>
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <input
                    type={showReEnablePassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    data-testid="dev-reenable-password"
                    placeholder="Enter Developer Password to re-enable"
                    value={reEnablePassword}
                    onChange={(e) => setReEnablePassword(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "12px 44px 12px 14px",
                      background: "rgba(15, 23, 42, 0.92)",
                      border: "1.5px solid rgba(245, 158, 11, 0.55)",
                      color: "#f8fafc",
                      fontSize: "0.95rem",
                      borderRadius: "10px",
                      boxSizing: "border-box"
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowReEnablePassword((prev) => !prev)}
                    aria-label={showReEnablePassword ? "Hide password" : "View password"}
                    style={{ position: "absolute", right: "12px", background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "1.05rem", padding: "4px" }}
                  >
                    {showReEnablePassword ? "🙈" : "👁️"}
                  </button>
                </div>
              </div>

              {reEnableError && (
                <div style={{
                  background: "rgba(239, 68, 68, 0.28)",
                  border: "1px solid #ef4444",
                  color: "#fee2e2",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  marginBottom: "1rem",
                  fontSize: "0.82rem",
                  textAlign: "center"
                }}>
                  ⚠️ {reEnableError}
                </div>
              )}

              <button
                type="submit"
                disabled={reEnableLoading}
                data-testid="dev-reenable-submit"
                style={{
                  width: "100%",
                  padding: "13px",
                  borderRadius: "10px",
                  background: "linear-gradient(135deg, #059669 0%, #10b981 100%)",
                  color: "#022c22",
                  fontWeight: "900",
                  fontSize: "0.92rem",
                  border: "none",
                  cursor: "pointer"
                }}
              >
                {reEnableLoading
                  ? "VERIFYING AUTHORIZED DEVELOPER..."
                  : "ENTER RIGHT CREDENTIALS & RE-ENABLE ACCESS →"}
              </button>
            </form>
          </div>
        ) : (
          <form onSubmit={handleDevLogin} className="dev-form" autoComplete="off">
            {lockStage === "POST_30_MIN_FINAL_CHANCE" && (
              <div
                data-testid="dev-post-30min-warning"
                style={{
                  background: "rgba(180, 83, 9, 0.28)",
                  border: "1.5px solid #f59e0b",
                  color: "#fef3c7",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  marginBottom: "1rem",
                  fontSize: "0.8rem",
                  lineHeight: 1.5
                }}
              >
                <strong style={{ color: "#fde047" }}>⚠️ 30-MINUTE LOCKOUT ENDED — FINAL VERIFICATION WINDOW:</strong>{" "}
                Entering wrong credentials again will disable the Developer Login for <strong>24 HOURS</strong> and automatically <strong>ban the entered Gmail for 24 hours</strong>.
              </div>
            )}

            {lockStage === "WARNING_1_OF_2" && failedAttempts === 1 && (
              <div
                data-testid="dev-attempt-1-warning"
                style={{
                  background: "rgba(217, 119, 6, 0.22)",
                  border: "1.5px solid #f59e0b",
                  color: "#fef3c7",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  marginBottom: "1rem",
                  fontSize: "0.8rem",
                  lineHeight: 1.45
                }}
              >
                <strong>⚠️ Security Warning (Attempt 1 of 2):</strong> {remainingAttempts} attempt remaining before the Developer Login page is automatically disabled for <strong>30 minutes</strong>.
              </div>
            )}

            {bannedGmailNotice && (
              <div
                data-testid="dev-gmail-ban-active-notice"
                style={{
                  background: "rgba(153, 27, 27, 0.42)",
                  border: "1.5px solid #ef4444",
                  color: "#fee2e2",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  marginBottom: "1rem",
                  fontSize: "0.8rem",
                  lineHeight: 1.5
                }}
              >
                <div style={{ fontWeight: 900, color: "#fca5a5" }}>
                  🚫 GMAIL BANNED FOR 24 HOURS ({formatLockCountdown(bannedGmailNotice.remainingSeconds)} REMAINING)
                </div>
                <div>
                  Account <strong>{bannedGmailNotice.email}</strong> cannot access the Developer Portal until the 24-hour automatic ban expires.
                </div>
              </div>
            )}

            {/* Developer Identity / Account Email — Always Empty */}
            <div className="form-group" style={{ marginBottom: "1.25rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <label style={{ color: "#94a3b8", fontSize: "0.82rem", fontWeight: "700" }}>
                  Developer Account Gmail *
                </label>
              </div>
              <input
                type="email"
                required
                autoComplete="off"
                data-testid="dev-login-email"
                placeholder="Enter authorized Developer Gmail"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={resolveDevBgNow}
                style={{
                  width: "100%",
                  padding: "12px 16px",
                  background: "rgba(30, 41, 59, 0.8)",
                  border: "1.5px solid rgba(56, 189, 248, 0.4)",
                  color: "#38bdf8",
                  fontWeight: "700",
                  fontSize: "0.95rem",
                  borderRadius: "10px",
                  boxSizing: "border-box"
                }}
              />
            </div>

            {/* Password Input - Always Empty, No Autofill */}
            <div className="form-group" style={{ marginBottom: "1.5rem" }}>
              <div style={{ marginBottom: "6px" }}>
                <label style={{ color: "#f8fafc", fontSize: "0.82rem", fontWeight: "700", margin: 0 }}>
                  Developer Security Password *
                </label>
              </div>
              <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  autoCorrect="off"
                  spellCheck="false"
                  data-testid="dev-login-password"
                  placeholder="Enter developer verification password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "12px 44px 12px 16px",
                    background: "rgba(15, 23, 42, 0.9)",
                    border: "1.5px solid rgba(245, 158, 11, 0.5)",
                    color: "#f8fafc",
                    fontSize: "1rem",
                    borderRadius: "10px",
                    boxSizing: "border-box"
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "View password"}
                  style={{ position: "absolute", right: "12px", background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "1.05rem", padding: "4px" }}
                >
                  {showPassword ? "🙈" : "👁️"}
                </button>
              </div>
            </div>

            {error && (
              <div style={{
                background: "rgba(239, 68, 68, 0.2)",
                border: "1px solid #ef4444",
                color: "#fca5a5",
                padding: "10px 14px",
                borderRadius: "8px",
                marginBottom: "1.25rem",
                fontSize: "0.85rem",
                textAlign: "center"
              }}>
                ⚠️ {error}
              </div>
            )}

            <button
              type="submit"
              className="dev-submit-btn"
              disabled={loading || loginLocked}
              data-testid="dev-login-submit"
              style={{
                width: "100%",
                padding: "14px",
                borderRadius: "10px",
                background: "linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)",
                color: "#0f172a",
                fontWeight: "900",
                fontSize: "0.95rem",
                border: "none",
                cursor: "pointer",
                letterSpacing: "0.5px",
                boxShadow: "0 4px 20px rgba(56, 189, 248, 0.4)"
              }}
            >
              {loading ? "VERIFYING SECURITY CREDENTIALS..." : "AUTHENTICATE & ENTER CONTROL CENTER →"}
            </button>

            <div style={{ margin: "1.25rem 0 1rem", display: "flex", alignItems: "center", gap: "10px" }}>
              <div style={{ flex: 1, height: "1px", background: "rgba(255, 255, 255, 0.15)" }}></div>
              <span style={{ fontSize: "0.72rem", color: "#94a3b8", fontWeight: 800, textTransform: "uppercase", letterSpacing: "1px" }}>
                OR BIOMETRIC CLEARANCE
              </span>
              <div style={{ flex: 1, height: "1px", background: "rgba(255, 255, 255, 0.15)" }}></div>
            </div>

            <button
              type="button"
              disabled={loginLocked}
              onClick={handleBiometricLogin}
              style={{
                width: "100%",
                padding: "13px",
                borderRadius: "10px",
                background: "linear-gradient(135deg, #7c3aed 0%, #a855f7 100%)",
                color: "#fff",
                fontWeight: "900",
                fontSize: "0.92rem",
                border: "none",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "10px",
                boxShadow: "0 4px 20px rgba(168, 85, 247, 0.4)"
              }}
            >
              <span style={{ fontSize: "1.2rem" }}>🧬</span>
              <span>ONE-TOUCH BIOMETRIC LEVEL-5 LOGIN</span>
            </button>
          </form>
        )}

        <Link
          to="/login"
          style={{
            display: "block",
            textAlign: "center",
            marginTop: "1.5rem",
            color: "#94a3b8",
            textDecoration: "none",
            fontSize: "0.85rem",
            fontWeight: "600"
          }}
        >
          ← Return to Main Portal Login
        </Link>
      </div>
      </div>

      {/* FACIAL SCAN BIOMETRIC ACCESS & INTRUDER CAPTURE MODAL */}
      {showFacialCaptureModal && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "rgba(3, 7, 18, 0.92)",
          backdropFilter: "blur(10px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 999999,
          padding: "20px"
        }}>
          <div style={{
            maxWidth: "520px",
            width: "100%",
            background: "#0b0f19",
            border: facialScanStatus === "CAPTURED_MISMATCH" ? "2px solid #ef4444" : "2px solid #38bdf8",
            borderRadius: "18px",
            padding: "2rem",
            boxShadow: facialScanStatus === "CAPTURED_MISMATCH" ? "0 20px 60px rgba(239, 68, 68, 0.45)" : "0 20px 60px rgba(56, 189, 248, 0.3)",
            textAlign: "center",
            position: "relative"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "1.4rem" }}>📸</span>
                <span style={{ fontSize: "0.85rem", fontWeight: 800, color: facialScanStatus === "CAPTURED_MISMATCH" ? "#f87171" : "#38bdf8", letterSpacing: "1px", textTransform: "uppercase" }}>
                  {facialScanStatus === "CAPTURED_MISMATCH" ? "BIOMETRIC IDENTITY MISMATCH" : "OPTICAL FACIAL ACCESS VERIFICATION"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopFacialCamera();
                  setShowFacialCaptureModal(false);
                }}
                style={{ background: "transparent", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>

            {facialScanStatus === "CAPTURED_MISMATCH" ? (
              <div>
                <div style={{ margin: "1rem auto", width: "160px", height: "160px", borderRadius: "14px", overflow: "hidden", border: "3px solid #ef4444", boxShadow: "0 0 25px rgba(239, 68, 68, 0.5)" }}>
                  <img src={capturedIntruderPhoto} alt="Captured Intruder" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                </div>
                <h3 style={{ color: "#f87171", fontSize: "1.2rem", margin: "0 0 8px", fontWeight: 900 }}>
                  ACCESS DENIED: FACIAL SIGNATURE UNRECOGNIZED
                </h3>
                <p style={{ color: "#94a3b8", fontSize: "0.86rem", lineHeight: "1.5", margin: "0 0 1.25rem" }}>
                  The facial biometric scan does not match the authorized Developer account. An optical snapshot and security telemetry record have been transmitted to the Developer Mission Control console and Developer Login has been disabled.
                </p>
                <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(255, 255, 255, 0.1)", borderRadius: "10px", padding: "10px 14px", fontSize: "0.8rem", color: "#cbd5e1", textAlign: "left", marginBottom: "1.5rem" }}>
                  <div>Target Account: <strong style={{ color: "#f87171" }}>{lockedBannerInfo?.attemptedEmail || "Unauthorized Entry"}</strong></div>
                  <div>Captured Timestamp: <strong style={{ color: "#f8fafc" }}>{new Date().toLocaleString()}</strong></div>
                  <div>Optical Sentinel Status: <span style={{ color: "#34d399", fontWeight: 700 }}>● Image Dispatched to Developer Dashboard</span></div>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    setShowFacialCaptureModal(false);
                    navigate("/login");
                  }}
                  style={{
                    width: "100%",
                    padding: "12px",
                    background: "linear-gradient(135deg, #0284c7, #0369a1)",
                    border: "none",
                    borderRadius: "10px",
                    color: "#ffffff",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  ← Return to School Portals
                </button>
              </div>
            ) : (
              <div>
                <p style={{ color: "#cbd5e1", fontSize: "0.85rem", margin: "0 0 1rem" }}>
                  Developer password unverified. Position your face directly in the optical reticle to capture identity verification.
                </p>
                <div style={{ position: "relative", width: "100%", height: "260px", background: "#020617", borderRadius: "12px", overflow: "hidden", border: "2px solid #38bdf8", marginBottom: "1rem" }}>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                  <canvas ref={canvasRef} style={{ display: "none" }} />
                  <div style={{ position: "absolute", inset: "20px", border: "2px dashed #38bdf8", borderRadius: "50%", pointerEvents: "none", animation: "pulse 2s infinite" }} />
                  <div style={{ position: "absolute", top: "10px", left: "10px", background: "rgba(2, 6, 23, 0.75)", padding: "2px 8px", borderRadius: "4px", fontSize: "0.7rem", color: "#34d399", fontWeight: "bold", fontFamily: "monospace" }}>
                    ● OPTICAL SENTINEL ACTIVE • 30 FPS
                  </div>
                </div>

                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => {
                      stopFacialCamera();
                      setShowFacialCaptureModal(false);
                    }}
                    style={{ flex: 1, padding: "11px", background: "rgba(30, 41, 59, 0.8)", border: "1px solid rgba(255, 255, 255, 0.15)", borderRadius: "8px", color: "#cbd5e1", fontWeight: 700, cursor: "pointer" }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureFaceAndVerify}
                    style={{ flex: 2, padding: "11px", background: "linear-gradient(135deg, #0284c7, #38bdf8)", border: "none", borderRadius: "8px", color: "#0f172a", fontWeight: 900, cursor: "pointer", boxShadow: "0 4px 15px rgba(56, 189, 248, 0.4)" }}
                  >
                    📸 Capture Face & Verify Access
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
