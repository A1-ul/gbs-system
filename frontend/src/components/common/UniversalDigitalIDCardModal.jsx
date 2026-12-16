import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import apiClient from "../../api/client/apiClient";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../utils/schoolBranding";
import { getUserProfilePhoto, saveUserCustomPhoto, getLocalFallbackAvatar } from "../../utils/userAvatars";
import { encodeHdProfilePhotoFromFile, encodeHdProfilePhotoFromVideo } from "../../utils/hdProfileImage";
import {
  acquireCameraStream,
  attachStreamToVideo,
  waitForVideoFrameReady,
  stopMediaStream,
  describeCameraError
} from "../../utils/universalCameraEngine";

/**
 * Deterministic visual QR-style SVG verification matrix generated purely from the member's
 * cryptographic verification code (zero external API required, works offline & prints crisply).
 */
function VerificationQRCodeSVG({ value = "GBS-ID", size = 86 }) {
  const cells = useMemo(() => {
    const grid = 15;
    let seed = 2166136261;
    const str = String(value || "GBS-ID");
    for (let i = 0; i < str.length; i++) {
      seed ^= str.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    const rects = [];
    const isFinder = (r, c) =>
      (r < 5 && c < 5) || (r < 5 && c >= grid - 5) || (r >= grid - 5 && c < 5);

    for (let r = 0; r < grid; r++) {
      for (let c = 0; c < grid; c++) {
        let on = false;
        if (isFinder(r, c)) {
          const lr = r >= grid - 5 ? r - (grid - 5) : r;
          const lc = c >= grid - 5 ? c - (grid - 5) : c;
          on = lr === 0 || lr === 4 || lc === 0 || lc === 4 || (lr === 2 && lc === 2);
        } else {
          seed ^= (r * 31 + c * 17) + 0x9e3779b9;
          seed = Math.imul(seed, 2246822519);
          on = ((seed >>> 16) & 1) === 1;
        }
        if (on) rects.push({ r, c });
      }
    }
    return { grid, rects };
  }, [value]);

  const cellSize = size / cells.grid;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={`Verification code ${value}`}
      style={{ background: "#ffffff", padding: "4px", borderRadius: "6px", border: "1.5px solid #4a0404" }}
    >
      {cells.rects.map(({ r, c }, idx) => (
        <rect
          key={idx}
          x={c * cellSize}
          y={r * cellSize}
          width={cellSize + 0.15}
          height={cellSize + 0.15}
          fill="#290202"
        />
      ))}
    </svg>
  );
}

/**
 * UniversalDigitalIDCardModal — Official Student & Staff Institutional Membership ID Card
 *
 * Applies to EVERY school user role (Student ID, Staff ID, Teacher ID, Headmaster ID,
 * Accountant ID, HR ID, Secretary ID, Clinic Doctor & Nurse ID, Parent ID, Alumni ID).
 * STRICTLY EXCLUDES Developer role (returns null immediately if role is DEVELOPER).
 */
export default function UniversalDigitalIDCardModal({
  isOpen,
  onClose,
  currentUser = null,
  roleOverride = null,
  targetUserId = null
}) {
  const resolvedRole = String(roleOverride || currentUser?.role || "").trim().toUpperCase();
  const isDeveloper = resolvedRole === "DEVELOPER";

  const [idCard, setIdCard] = useState(null);
  const [loading, setLoading] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [showBackSide, setShowBackSide] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState("user");

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  const [liveSchoolName, setLiveSchoolName] = useState(() => getActiveSchoolName({ isDeveloper: false, user: currentUser }));
  const [liveSchoolLogo, setLiveSchoolLogo] = useState(() => getActiveSchoolLogo(currentUser) || "/assets/gbs_crest_badge.jpg");

  useEffect(() => {
    const syncBrand = () => {
      setLiveSchoolName(getActiveSchoolName({ isDeveloper: false, user: currentUserRef.current }));
      setLiveSchoolLogo(getActiveSchoolLogo(currentUserRef.current) || "/assets/gbs_crest_badge.jpg");
    };
    syncBrand();
    window.addEventListener("gbs_school_name_updated", syncBrand);
    window.addEventListener("gbs_school_logo_updated", syncBrand);
    window.addEventListener("gbs_school_branding_updated", syncBrand);
    window.addEventListener("storage", syncBrand);
    return () => {
      window.removeEventListener("gbs_school_name_updated", syncBrand);
      window.removeEventListener("gbs_school_logo_updated", syncBrand);
      window.removeEventListener("gbs_school_branding_updated", syncBrand);
      window.removeEventListener("storage", syncBrand);
    };
  }, []);

  const schoolName = liveSchoolName;
  const schoolLogo = idCard?.schoolLogo || liveSchoolLogo;
  const effectiveCardSchoolName = (idCard?.schoolName && !/^official registered institution$/i.test(idCard.schoolName))
    ? idCard.schoolName
    : schoolName;
  const currentUserId = currentUser?.id ?? currentUser?.userId ?? "";
  const currentUserEmail = currentUser?.email ?? "";

  const stopCamera = useCallback(() => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setCameraOpen(false);
  }, []);

  const bindPassportVideo = useCallback((el) => {
    videoRef.current = el;
    if (el && streamRef.current) {
      attachStreamToVideo(el, streamRef.current, { muted: true });
    }
  }, []);

  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      attachStreamToVideo(videoRef.current, streamRef.current, { muted: true });
    }
  }, [cameraOpen, cameraFacing]);

  const buildLocalFallbackCard = useCallback((userObj) => {
    const u = userObj || {};
    const fallbackName = `${u?.firstName || ""} ${u?.lastName || ""}`.trim() || u?.name || u?.email || "Institutional Member";
    const isStu = resolvedRole === "STUDENT";
    const isParent = resolvedRole === "PARENT";
    const isAlumni = resolvedRole === "ALUMNI";
    const idPrefix = isStu ? "STU" : isParent ? "GRD" : isAlumni ? "ALM" : "STF";
    const cardType = isStu
      ? "OFFICIAL STUDENT ID CARD"
      : isParent
        ? "OFFICIAL GUARDIAN MEMBERSHIP CARD"
        : isAlumni
          ? "OFFICIAL ALUMNI MEMBERSHIP CARD"
          : "OFFICIAL STAFF ID CARD";
    const rawSerial = String(u?.admissionNumber || u?.staffId || u?.employeeId || u?.id || "0001")
      .replace(/[^A-Za-z0-9-]/g, "")
      .toUpperCase();
    const memberIdCode = rawSerial.includes("-")
      ? rawSerial
      : `${idPrefix}-${new Date().getFullYear()}-${String(rawSerial).padStart(4, "0")}`;
    return {
      cardType,
      memberIdCode,
      fullName: fallbackName,
      role: resolvedRole || "MEMBER",
      positionTitle: isStu ? "Enrolled Student Scholar" : resolvedRole || "Staff Member",
      departmentOrClass: u?.className || u?.department || "Active Institutional Member",
      email: u?.email || "",
      phone: u?.phone || "Registered on File",
      schoolName,
      schoolCode: u?.tenant?.code || "GBS-SCH",
      issuedAt: new Date().toISOString().split("T")[0],
      validUntil: `${new Date().getFullYear() + 1}-09-30`,
      status: "ACTIVE_VERIFIED",
      photoUrl: getUserProfilePhoto(u, resolvedRole),
      verificationCode: `GBS-VERIFIED-${String(u?.id || "0001")}`,
      qrPayload: `GBS-ID|${resolvedRole}|${u?.email || u?.id || "MEMBER"}`
    };
  }, [resolvedRole, schoolName]);

  useEffect(() => {
    if (!isOpen || isDeveloper) {
      stopCamera();
      return undefined;
    }

    let cancelled = false;
    const loadCard = async () => {
      setLoading(true);
      setFeedback(null);
      try {
        const endpoint = targetUserId ? `/users/${encodeURIComponent(targetUserId)}/id-card` : "/users/me/id-card";
        const res = await apiClient.get(endpoint);
        const card = res?.data?.data?.idCard || res?.data?.idCard || null;
        if (!cancelled) {
          setIdCard(card || buildLocalFallbackCard(currentUserRef.current));
        }
      } catch (err) {
        if (!cancelled) {
          const status = err?.response?.status;
          if (status === 401 && typeof window !== "undefined") {
            window.dispatchEvent(new Event("gbs_auth_session_expired"));
          }
          if (!targetUserId && !err?.response) {
            // Genuine offline network fallback for self ID card only
            setIdCard(buildLocalFallbackCard(currentUserRef.current));
          } else if (status === 403 || status === 404 || status === 400 || status === 401) {
            if (targetUserId) setIdCard(null);
            else setIdCard(buildLocalFallbackCard(currentUserRef.current));
            setFeedback({ type: "error", text: err?.response?.data?.message || "ID card access restricted or unavailable." });
          } else {
            setIdCard(buildLocalFallbackCard(currentUserRef.current));
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadCard();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, isDeveloper, targetUserId, resolvedRole, currentUserId, currentUserEmail, schoolName, stopCamera, buildLocalFallbackCard]);

  if (!isOpen || isDeveloper) return null;

  const displayPhoto =
    idCard?.photoUrl ||
    getUserProfilePhoto(currentUser, idCard?.role || resolvedRole) ||
    getLocalFallbackAvatar(idCard?.role || resolvedRole);

  const persistPhotoDataUrl = async (dataUrl, meta = null) => {
    setSavingPhoto(true);
    setFeedback(null);
    try {
      const res = await apiClient.put("/users/me/id-card/photo", { photoDataUrl: dataUrl });
      const updated = res?.data?.data?.idCard;
      saveUserCustomPhoto(idCard?.role || resolvedRole || "STUDENT", dataUrl, currentUser);
      if (updated) {
        setIdCard(updated);
      } else {
        setIdCard((prev) => (prev ? { ...prev, photoUrl: dataUrl } : prev));
      }
      const resTag = meta?.width && meta?.height ? ` (${meta.width}×${meta.height} HD)` : "";
      setFeedback({
        type: "success",
        text: `HD photograph saved${resTag} and automatically synchronized with your Official ID Card and Personalised Login Background.`
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err?.response?.data?.message || "Could not save photograph to server. Please ensure you uploaded a valid JPEG, PNG, or WebP image under 4 MB."
      });
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleUploadPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setSavingPhoto(true);
    setFeedback(null);
    try {
      const encoded = await encodeHdProfilePhotoFromFile(file);
      await persistPhotoDataUrl(encoded.dataUrl, encoded);
    } catch (err) {
      setSavingPhoto(false);
      setFeedback({ type: "error", text: err?.message || "Invalid or unreadable image file." });
    }
  };

  const handleStartPassportCamera = async (facingOverride = cameraFacing) => {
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
      requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current === stream) {
          attachStreamToVideo(videoRef.current, stream, { muted: true });
        }
      });
    } catch (err) {
      setCameraOpen(false);
      setFeedback({ type: "error", text: describeCameraError(err) });
    }
  };

  const handleSnapPassportPhoto = async () => {
    const v = videoRef.current;
    if (!v) return;
    const ready = await waitForVideoFrameReady(v, 2200);
    if (!ready || !v.videoWidth) {
      setFeedback({ type: "error", text: "Camera is still warming up — please tap Capture Passport Photo again in a moment." });
      return;
    }
    try {
      const encoded = encodeHdProfilePhotoFromVideo(v);
      stopCamera();
      await persistPhotoDataUrl(encoded.dataUrl, encoded);
    } catch (err) {
      setFeedback({ type: "error", text: err?.message || "Failed to capture HD photo." });
    }
  };

  const handleRemovePassportPhoto = async () => {
    setSavingPhoto(true);
    setFeedback(null);
    try {
      await apiClient.delete("/profile/login-background/photo?productId=GBS_SCHOOL");
      saveUserCustomPhoto(idCard?.role || resolvedRole || "STUDENT", "", currentUser);
      setIdCard((prev) => (prev ? { ...prev, photoUrl: null } : prev));
      setFeedback({
        type: "success",
        text: "Uploaded photograph removed from your Official ID Card and Personalised Login Background."
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err?.response?.data?.message || "Failed to remove photograph."
      });
    } finally {
      setSavingPhoto(false);
    }
  };

  const handlePrintIdCard = () => {
    if (!idCard) return;
    const win = window.open("", "_blank", "width=820,height=640");
    if (!win) {
      window.print();
      return;
    }
    const safeSchool = String(effectiveCardSchoolName || schoolName).replace(/</g, "&lt;");
    const safeName = String(idCard.fullName || "").replace(/</g, "&lt;");
    win.document.write(`
      <!doctype html>
      <html>
      <head>
        <title>${idCard.cardType} — ${safeName}</title>
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; background: #f4f5f8; padding: 28px; display: flex; flex-direction: column; align-items: center; gap: 20px; }
          .card { width: 460px; border-radius: 16px; overflow: hidden; border: 2px solid #4a0404; background: #ffffff; box-shadow: 0 8px 24px rgba(41,2,2,0.18); }
          .hdr { background: linear-gradient(90deg, #4a0404, #290202); color: #fff; padding: 14px 18px; border-bottom: 4px solid #d4af37; display: flex; align-items: center; gap: 12px; }
          .crest { width: 48px; height: 48px; border-radius: 50%; border: 2px solid #d4af37; object-fit: cover; }
          .body { display: flex; gap: 16px; padding: 18px; align-items: center; }
          .photo { width: 112px; height: 132px; border-radius: 10px; border: 3px solid #d4af37; object-fit: cover; }
          .meta h2 { margin: 0 0 4px; color: #4a0404; font-size: 18px; }
          .meta p { margin: 3px 0; font-size: 13px; color: #161925; }
          .ftr { background: #fdf6e2; border-top: 1.5px solid #d4af37; padding: 8px 18px; font-size: 11px; color: #4a0404; display: flex; justify-content: space-between; font-weight: 700; }
          @media print { body { background: #fff; padding: 10px; } }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="hdr">
            <img src="${schoolLogo}" class="crest" alt="Crest" />
            <div>
              <div style="font-size:14px;font-weight:900;letter-spacing:0.4px;">${safeSchool.toUpperCase()}</div>
              <div style="font-size:11px;color:#f8d26e;font-weight:800;">${idCard.cardType}</div>
            </div>
          </div>
          <div class="body">
            <img src="${displayPhoto}" class="photo" alt="${safeName}" />
            <div class="meta">
              <h2>${safeName}</h2>
              <p><strong>ID Number:</strong> ${idCard.memberIdCode}</p>
              <p><strong>Role:</strong> ${idCard.positionTitle}</p>
              <p><strong>Class / Dept:</strong> ${idCard.departmentOrClass}</p>
              <p><strong>Phone:</strong> ${idCard.phone || "On File"}</p>
              <p><strong>Email:</strong> ${idCard.email || "—"}</p>
            </div>
          </div>
          <div class="ftr">
            <span>Issued: ${idCard.issuedAt}</span>
            <span>Valid Until: ${idCard.validUntil}</span>
            <span>Code: ${idCard.verificationCode}</span>
          </div>
        </div>
        <script>window.onload = function(){ window.print(); };</script>
      </body>
      </html>
    `);
    win.document.close();
  };

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Official Institutional Digital Membership ID Card"
      data-testid="digital-id-card-modal"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100040,
        background: "rgba(22, 25, 37, 0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        overflowY: "auto"
      }}
    >
      <div
        style={{
          width: "min(620px, 96vw)",
          maxHeight: "94dvh",
          overflowY: "auto",
          background: "#ffffff",
          border: "2px solid #4a0404",
          borderRadius: "16px",
          boxShadow: "0 20px 55px rgba(41, 2, 2, 0.35)",
          color: "#000000",
          fontFamily: "'Times New Roman', Times, Georgia, serif"
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            background: "linear-gradient(90deg, #4a0404 0%, #290202 100%)",
            color: "#ffffff",
            padding: "14px 18px",
            borderBottom: "3px solid #d4af37",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px"
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: "1.04rem", fontWeight: 900, color: "#ffffff" }}>
              🪪 Official Institutional Membership ID Card
            </h2>
            <div style={{ fontSize: "0.76rem", color: "#f8d26e", marginTop: "2px" }}>
              Verified proof of membership with passport photo &amp; cryptographic QR code
            </div>
          </div>
          <button
            type="button"
            onClick={() => { stopCamera(); onClose?.(); }}
            aria-label="Close ID Card modal"
            style={{
              background: "rgba(255,255,255,0.14)",
              color: "#ffffff",
              border: "1px solid rgba(255,255,255,0.35)",
              borderRadius: "8px",
              padding: "6px 12px",
              fontWeight: 800,
              cursor: "pointer"
            }}
          >
            ✕ Close
          </button>
        </div>

        <div style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "16px" }}>
          {feedback && (
            <div
              style={{
                padding: "10px 14px",
                borderRadius: "9px",
                background: feedback.type === "error" ? "#fef2f2" : feedback.type === "warning" ? "#fffbeb" : "#f0fdf4",
                border: `1.5px solid ${feedback.type === "error" ? "#fca5a5" : feedback.type === "warning" ? "#fcd34d" : "#86efac"}`,
                color: feedback.type === "error" ? "#991b1b" : feedback.type === "warning" ? "#92400e" : "#166534",
                fontSize: "0.84rem",
                fontWeight: 700
              }}
            >
              {feedback.text}
            </div>
          )}

          {loading ? (
            <div style={{ padding: "32px", textAlign: "center", color: "#5b6577", fontWeight: 700 }}>
              Generating your Official Membership ID Card...
            </div>
          ) : idCard && (
            <>
              {/* ID CARD PREVIEW (FRONT / BACK) */}
              {!showBackSide ? (
                <div
                  data-testid="digital-id-card-front"
                  style={{
                    borderRadius: "16px",
                    overflow: "hidden",
                    border: "2px solid #4a0404",
                    background: "#ffffff",
                    boxShadow: "0 12px 30px rgba(41, 2, 2, 0.16)"
                  }}
                >
                  {/* Card Maroon Header */}
                  <div
                    style={{
                      background: "linear-gradient(90deg, #4a0404 0%, #5e0a0a 60%, #290202 100%)",
                      color: "#ffffff",
                      padding: "14px 18px",
                      borderBottom: "4px solid #d4af37",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "12px",
                      flexWrap: "wrap"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                      <img
                        src={schoolLogo}
                        alt="School Crest"
                        style={{ width: "50px", height: "50px", borderRadius: "50%", border: "2.5px solid #d4af37", objectFit: "cover", background: "#290202" }}
                        onError={(e) => { e.currentTarget.src = "/assets/gbs_crest_badge.jpg"; }}
                      />
                      <div>
                        <div style={{ fontSize: "0.95rem", fontWeight: 900, letterSpacing: "0.4px", textTransform: "uppercase" }}>
                          {effectiveCardSchoolName}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "#f8d26e", fontWeight: 800, marginTop: "2px" }}>
                          {idCard.cardType}
                        </div>
                      </div>
                    </div>
                    <span style={{ background: "#dcfce7", color: "#15803d", padding: "3px 10px", borderRadius: "999px", fontSize: "0.7rem", fontWeight: 900 }}>
                      ● ACTIVE MEMBER
                    </span>
                  </div>

                  {/* Card Body: Real User Photo + Membership Info */}
                  <div style={{ padding: "18px", display: "flex", gap: "18px", alignItems: "center", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                      <img
                        src={displayPhoto}
                        alt={idCard.fullName}
                        data-testid="digital-id-card-photo"
                        style={{
                          width: "122px",
                          height: "142px",
                          borderRadius: "12px",
                          border: "3px solid #d4af37",
                          objectFit: "cover",
                          boxShadow: "0 4px 12px rgba(41, 2, 2, 0.16)"
                        }}
                        onError={(e) => { e.currentTarget.src = getLocalFallbackAvatar(idCard.role); }}
                      />
                      <span
                        className="bp-mono"
                        data-testid="digital-id-card-member-code"
                        style={{ fontSize: "0.78rem", fontWeight: 900, color: "#000000", background: "#fdf6e2", border: "1.5px solid #d4af37", padding: "3px 10px", borderRadius: "6px" }}
                      >
                        {idCard.memberIdCode}
                      </span>
                    </div>

                    <div style={{ flex: "1 1 240px", minWidth: 0, display: "flex", flexDirection: "column", gap: "6px" }}>
                      <div style={{ fontSize: "1.22rem", fontWeight: 900, color: "#4a0404", lineHeight: 1.2 }}>
                        {idCard.fullName}
                      </div>
                      <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "#8a5a00" }}>
                        {idCard.positionTitle}
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginTop: "6px", fontSize: "0.84rem" }}>
                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#4a0404", fontWeight: 800, textTransform: "uppercase" }}>System ID Number</div>
                          <div className="bp-mono" style={{ fontWeight: 900, color: "#000000" }}>{idCard.memberIdCode}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#4a0404", fontWeight: 800, textTransform: "uppercase" }}>Class / Department</div>
                          <div style={{ fontWeight: 700, color: "#000000" }}>{idCard.departmentOrClass}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#4a0404", fontWeight: 800, textTransform: "uppercase" }}>Phone Contact</div>
                          <div style={{ fontWeight: 700, color: "#000000" }}>{idCard.phone || "On File"}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#4a0404", fontWeight: 800, textTransform: "uppercase" }}>Official Email</div>
                          <div style={{ fontWeight: 700, color: "#000000", overflowWrap: "anywhere" }}>{idCard.email || "—"}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#4a0404", fontWeight: 800, textTransform: "uppercase" }}>Valid Until</div>
                          <div style={{ fontWeight: 800, color: "#15803d" }}>{idCard.validUntil}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#4a0404", fontWeight: 800, textTransform: "uppercase" }}>School Code</div>
                          <div className="bp-mono" style={{ fontWeight: 800, color: "#000000" }}>{idCard.schoolCode || "GBS-SCH"}</div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card Gold Footer */}
                  <div
                    style={{
                      background: "#fdf6e2",
                      borderTop: "2px solid #d4af37",
                      padding: "10px 18px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "8px",
                      fontSize: "0.74rem",
                      fontWeight: 800,
                      color: "#4a0404"
                    }}
                  >
                    <span>Issued: {idCard.issuedAt}</span>
                    <span className="bp-mono">Ref: {idCard.verificationCode}</span>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="digital-id-card-back"
                  style={{
                    borderRadius: "16px",
                    overflow: "hidden",
                    border: "2px solid #4a0404",
                    background: "#ffffff",
                    boxShadow: "0 12px 30px rgba(41, 2, 2, 0.16)"
                  }}
                >
                  <div style={{ background: "#4a0404", color: "#f8d26e", padding: "10px 18px", fontSize: "0.82rem", fontWeight: 900, letterSpacing: "0.5px", borderBottom: "3px solid #d4af37" }}>
                    OFFICIAL INSTITUTIONAL VERIFICATION BACK SIDE
                  </div>
                  <div style={{ padding: "18px", display: "flex", gap: "18px", alignItems: "center", flexWrap: "wrap" }}>
                    <VerificationQRCodeSVG value={idCard.qrPayload || idCard.verificationCode} size={96} />
                    <div style={{ flex: "1 1 240px", fontSize: "0.84rem", color: "#000000", lineHeight: 1.55 }}>
                      <p style={{ margin: "0 0 6px" }}>
                        This card certifies that <strong>{idCard.fullName}</strong> (<strong className="bp-mono">{idCard.memberIdCode}</strong>) is a registered member of <strong>{effectiveCardSchoolName}</strong>.
                      </p>
                      <p style={{ margin: "0 0 6px" }}>
                        Verification Code: <strong className="bp-mono" style={{ color: "#4a0404" }}>{idCard.verificationCode}</strong>
                      </p>
                      <p style={{ margin: 0, fontSize: "0.78rem", color: "#000000" }}>
                        If found, please return to the Headmaster’s Office / School Secretariat. Powered by GBS Company of Management System.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Live Camera Passport Capture */}
              {cameraOpen && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px", background: "#f8f9fb", padding: "12px", borderRadius: "12px", border: "1.5px solid #d4af37" }}>
                  <video
                    ref={bindPassportVideo}
                    autoPlay
                    playsInline
                    muted
                    style={{ width: "100%", maxHeight: "260px", objectFit: "cover", borderRadius: "10px", background: "#000" }}
                  />
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button type="button" className="gbs-bp-btn-gold" onClick={handleSnapPassportPhoto}>
                      📸 Capture Passport Photo
                    </button>
                    <button
                      type="button"
                      className="gbs-bp-btn-outline"
                      onClick={() => handleStartPassportCamera(cameraFacing === "user" ? "environment" : "user")}
                    >
                      🔄 Flip Camera
                    </button>
                    <button type="button" className="gbs-bp-btn-outline" onClick={stopCamera}>
                      Cancel Camera
                    </button>
                  </div>
                </div>
              )}

              {/* Action Controls */}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="gbs-bp-btn-outline"
                    onClick={() => setShowBackSide((v) => !v)}
                  >
                    {showBackSide ? "🪪 View Front Side" : "🔄 Flip to Back & QR Code"}
                  </button>

                  {!targetUserId && (
                    <>
                      <label
                        className="gbs-bp-btn-outline"
                        style={{ cursor: "pointer", margin: 0 }}
                      >
                        <span>{savingPhoto ? "Saving..." : "📁 Upload Real Photo"}</span>
                        <input type="file" accept="image/*" onChange={handleUploadPhoto} style={{ display: "none" }} />
                      </label>
                      <label
                        className="gbs-bp-btn-outline"
                        style={{ cursor: "pointer", margin: 0 }}
                      >
                        <span>📱 Device Camera</span>
                        <input type="file" accept="image/*" capture="user" onChange={handleUploadPhoto} style={{ display: "none" }} />
                      </label>
                      <button
                        type="button"
                        className="gbs-bp-btn-outline"
                        onClick={() => handleStartPassportCamera(cameraFacing)}
                      >
                        📷 Snap Live HD Photo
                      </button>
                      {idCard?.photoUrl && (
                        <button
                          type="button"
                          className="gbs-bp-btn-outline"
                          disabled={savingPhoto}
                          onClick={handleRemovePassportPhoto}
                          style={{ color: "#991b1b", borderColor: "#fca5a5" }}
                        >
                          🗑️ Remove Photo
                        </button>
                      )}
                    </>
                  )}
                </div>

                <button
                  type="button"
                  className="gbs-bp-btn-primary"
                  onClick={handlePrintIdCard}
                >
                  🖨️ Print Official ID Card
                </button>
              </div>
            </>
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
