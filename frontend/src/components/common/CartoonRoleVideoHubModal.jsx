import React, { useState, useRef, useEffect } from "react";
import WindowControlsBar from "./WindowControlsBar";
import {
  buildDynamicRoleVideos,
  SYSTEM_GUIDE_VERSION,
  SYSTEM_GUIDE_LAST_UPDATED
} from "../../utils/systemGuideRegistry";
import {
  getActiveLocaleConfig,
  getVoiceLanguageConfig,
  selectBestSpeechSynthesisVoice
} from "../../utils/i18nCountryEngine";

/**
 * GBS COMPLETE ALL-ROLES AUTO-UPDATING VIDEO PRESENTATION & INTERACTIVE CINEMA HUB
 * Dynamically generated from `systemGuideRegistry.js` so Presentation Videos ALWAYS
 * reflect the latest dashboard tabs, features, and release updates automatically.
 */
export const REAL_ACTION_ROLE_VIDEOS = buildDynamicRoleVideos();

export default function CartoonRoleVideoHubModal({ isOpen, onClose, initialRole = "MASTER", initialVideoId = null }) {
  const [roleVideos, setRoleVideos] = useState(() => buildDynamicRoleVideos());
  const effectiveInitialRole = initialVideoId || initialRole || "MASTER";

  useEffect(() => {
    const syncVideos = () => setRoleVideos(buildDynamicRoleVideos());
    window.addEventListener("gbs_system_guide_updated", syncVideos);
    return () => window.removeEventListener("gbs_system_guide_updated", syncVideos);
  }, []);

  const resolveInitialId = (roleInput) => {
    const clean = String(roleInput || "MASTER").toUpperCase().trim();
    if (roleVideos.some((v) => v.id === clean)) return clean;
    if (clean.includes("HEADMASTER") || clean.includes("PRINCIPAL") || clean.includes("ADMIN")) return "ADMIN";
    if (clean.includes("CLINIC") || clean.includes("DOCTOR") || clean.includes("NURSE")) return "CLINIC";
    if (clean.includes("SECRETARY")) return "SECRETARY";
    if (clean.includes("TEACH") || clean.includes("FACULTY") || clean.includes("LECTUR")) return "TEACHER";
    if (clean.includes("STUD") || clean.includes("PUPIL")) return "STUDENT";
    if (clean.includes("PAREN") || clean.includes("GUARD")) return "PARENT";
    if (clean.includes("ACCOUNT") || clean.includes("BURSAR") || clean.includes("FINANC")) return "ACCOUNTANT";
    if (clean.includes("HR") || clean.includes("HUMAN")) return "HR";
    if (clean.includes("ALUMN") || clean.includes("GRAD")) return "ALUMNI";
    if (clean.includes("INVENT") || clean.includes("STORE") || clean.includes("PROCURE")) return "INVENTORY";
    if (clean.includes("DEV") || clean.includes("FOUNDER") || clean.includes("ENGINEER")) return "DEVELOPER";
    if (clean.includes("STAFF") || clean.includes("SECURITY") || clean.includes("OPERAT")) return "STAFF";
    return "MASTER";
  };

  const [selectedId, setSelectedId] = useState(() => resolveInitialId(effectiveInitialRole));
  const [activeSceneIdx, setActiveSceneIdx] = useState(0);
  const [isPlayingCinema, setIsPlayingCinema] = useState(true);
  const [cinemaProgress, setCinemaProgress] = useState(0);
  const [playerViewMode, setPlayerViewMode] = useState("DUAL"); // "DUAL" | "CINEMA" | "MP4"
  const [mp4Muted, setMp4Muted] = useState(true);
  const [isNarrating, setIsNarrating] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const loadedImagesRef = useRef({});

  useEffect(() => {
    if (effectiveInitialRole) {
      setSelectedId(resolveInitialId(effectiveInitialRole));
      setActiveSceneIdx(0);
      setCinemaProgress(0);
    }
  }, [effectiveInitialRole]);

  const activeVideo = roleVideos.find((v) => v.id === selectedId) || roleVideos[0];
  const scenes = activeVideo.scenes || [];
  const currentScene = scenes[activeSceneIdx] || scenes[0];

  // Preload scene images for the 60FPS HTML5 Live Action Walkthrough Canvas
  useEffect(() => {
    roleVideos.forEach((v) => {
      (v.scenes || []).forEach((sc) => {
        if (sc.image && !loadedImagesRef.current[sc.image]) {
          const img = new Image();
          img.src = sc.image;
          loadedImagesRef.current[sc.image] = img;
        }
      });
    });
  }, [roleVideos]);

  // Auto-advance scenes in Live Action Cinema
  useEffect(() => {
    if (!isOpen || !isPlayingCinema) return undefined;
    const interval = setInterval(() => {
      setCinemaProgress((prev) => {
        if (prev >= 100) {
          setActiveSceneIdx((sIdx) => (sIdx + 1) % Math.max(1, scenes.length));
          return 0;
        }
        return prev + 1.25;
      });
    }, 100);
    return () => clearInterval(interval);
  }, [isOpen, isPlayingCinema, scenes.length, selectedId]);

  // Render 60FPS HTML5 Live Role-Action Walkthrough Cinema Canvas
  useEffect(() => {
    if (!isOpen) return undefined;
    let animId;
    let tick = 0;

    const renderCanvas = () => {
      tick += 1;
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        const W = canvas.width;
        const H = canvas.height;

        // Background gradient
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, "#020617");
        grad.addColorStop(0.5, "#0f172a");
        grad.addColorStop(1, "#1e1b4b");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        // Draw subtle Ken-Burns zoomed real campus scene image if loaded
        const imgObj = currentScene?.image ? loadedImagesRef.current[currentScene.image] : null;
        if (imgObj && imgObj.complete && imgObj.naturalWidth > 0) {
          ctx.save();
          const zoom = 1.03 + Math.sin(tick * 0.015) * 0.025;
          const drawW = W * zoom;
          const drawH = H * zoom;
          const offsetX = (W - drawW) / 2;
          const offsetY = (H - drawH) / 2;
          ctx.globalAlpha = 0.42;
          ctx.drawImage(imgObj, offsetX, offsetY, drawW, drawH);
          ctx.restore();
        }

        // Dark cinema vignette overlay for high-contrast text legibility
        const overlay = ctx.createLinearGradient(0, 0, 0, H);
        overlay.addColorStop(0, "rgba(2, 6, 23, 0.86)");
        overlay.addColorStop(0.45, "rgba(2, 6, 23, 0.68)");
        overlay.addColorStop(1, "rgba(2, 6, 23, 0.95)");
        ctx.fillStyle = overlay;
        ctx.fillRect(0, 0, W, H);

        // Top Role Badge Banner
        ctx.fillStyle = activeVideo.accent || "#f59e0b";
        ctx.fillRect(24, 20, 10, 44);

        ctx.font = "900 13px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#fde68a";
        ctx.fillText(`${activeVideo.badge} • LIVE ROLE ACTION WALKTHROUGH`, 44, 36);

        ctx.font = "800 19px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(activeVideo.title.slice(0, 68), 44, 58);

        // Scene Step Pill
        ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
        ctx.strokeStyle = activeVideo.accent || "#38bdf8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(24, 78, W - 48, 92, 12);
        ctx.fill();
        ctx.stroke();

        ctx.font = "800 13px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#38bdf8";
        ctx.fillText(currentScene?.step || "STEP 1", 40, 102);

        ctx.font = "800 15px monospace";
        ctx.fillStyle = "#34d399";
        const cmdText = `⚡ COMMAND: ${currentScene?.command || ""}`;
        ctx.fillText(cmdText.slice(0, 82), 40, 126);
        if (cmdText.length > 82) {
          ctx.fillText(cmdText.slice(82, 164), 40, 146);
        }

        // Action description box
        ctx.fillStyle = "rgba(2, 6, 23, 0.85)";
        ctx.strokeStyle = "rgba(251, 191, 36, 0.45)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(24, 182, W - 48, 128, 12);
        ctx.fill();
        ctx.stroke();

        ctx.font = "700 14px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#f8fafc";
        const words = String(currentScene?.action || "").split(" ");
        let line = "";
        let yPos = 208;
        for (let i = 0; i < words.length; i += 1) {
          const testLine = `${line}${words[i]} `;
          if (ctx.measureText(testLine).width > W - 84 && line !== "") {
            ctx.fillText(line, 40, yPos);
            line = `${words[i]} `;
            yPos += 22;
          } else {
            line = testLine;
          }
        }
        if (line) ctx.fillText(line, 40, yPos);

        // Live Exact Commands Checklist Strip
        const cmds = activeVideo.exactCommands || [];
        const visibleCmd = cmds[activeSceneIdx % Math.max(1, cmds.length)] || cmds[0] || "";
        ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(24, 322, W - 48, 42, 8);
        ctx.fill();
        ctx.stroke();

        ctx.font = "800 13px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#a7f3d0";
        ctx.fillText(`✓ ACTIVE DASHBOARD FUNCTION: ${visibleCmd.slice(0, 86)}`, 38, 348);

        // Animated Live Pointer Cursor simulating user action
        const cursorX = 120 + ((tick * 3) % Math.max(120, W - 260));
        const cursorY = 120 + Math.sin(tick * 0.06) * 28;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cursorX, cursorY, 12 + Math.sin(tick * 0.15) * 3, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(251, 191, 36, 0.28)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cursorX, cursorY, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#fbbf24";
        ctx.fill();
        ctx.restore();

        // Bottom Progress Bar
        ctx.fillStyle = "rgba(51, 65, 85, 0.7)";
        ctx.fillRect(24, H - 18, W - 48, 6);
        ctx.fillStyle = activeVideo.accent || "#f59e0b";
        ctx.fillRect(24, H - 18, ((W - 48) * cinemaProgress) / 100, 6);
      }
      animId = requestAnimationFrame(renderCanvas);
    };

    animId = requestAnimationFrame(renderCanvas);
    return () => cancelAnimationFrame(animId);
  }, [isOpen, activeVideo, currentScene, activeSceneIdx, cinemaProgress]);

  // Reload HTML5 MP4 video cleanly whenever role changes
  useEffect(() => {
    if (videoRef.current && isOpen) {
      try {
        videoRef.current.load();
        const playPromise = videoRef.current.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {});
        }
      } catch { }
    }
  }, [selectedId, isOpen]);

  const handleNarrateActiveRole = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (isNarrating) {
      window.speechSynthesis.cancel();
      setIsNarrating(false);
      return;
    }
    window.speechSynthesis.cancel();
    const activeLang = activeVideo.id === "DEVELOPER" ? "en" : (getActiveLocaleConfig()?.language || "en");
    const voiceCfg = getVoiceLanguageConfig(activeLang);
    const scriptText = `${activeVideo.title}. ${(activeVideo.scenes || []).map((s) => `${s.step}. ${s.command}. ${s.action}`).join(" ")}`;
    const utter = new SpeechSynthesisUtterance(scriptText);
    utter.lang = voiceCfg.speechLocale || "en-US";
    utter.rate = 0.98;
    const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    const picked = selectBestSpeechSynthesisVoice(voices, activeLang);
    if (picked) utter.voice = picked;
    utter.onend = () => setIsNarrating(false);
    utter.onerror = () => setIsNarrating(false);
    setIsNarrating(true);
    try { window.speechSynthesis.resume(); } catch { }
    window.speechSynthesis.speak(utter);
  };

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 999999,
        background: "rgba(2, 6, 23, 0.92)",
        backdropFilter: "blur(14px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        overflowY: "auto"
      }}
      onClick={onClose}
    >
      <div
        id="gbs-cartoon-video-hub-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: "1280px",
          maxHeight: "94vh",
          overflowY: "auto",
          background: "linear-gradient(145deg, #2D0303 0%, #4A0404 52%, #1C0505 100%)",
          border: "2px solid #D4AF37",
          borderRadius: "20px",
          boxShadow: "0 25px 80px rgba(0, 0, 0, 0.85)",
          color: "#f8fafc",
          padding: "20px"
        }}
      >
        {/* Universal Navigation, Scroll & Expand Controls */}
        <WindowControlsBar
          isModal={true}
          modalTargetId="gbs-cartoon-video-hub-modal"
          onBack={onClose}
          customBackLabel="← Close Video Theatre"
          title="Complete 10-Role Video Presentation & Action Guide"
        />

        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "14px",
            flexWrap: "wrap",
            borderBottom: "1px solid rgba(148, 163, 184, 0.22)",
            paddingBottom: "14px",
            marginBottom: "16px"
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span
                style={{
                  background: "linear-gradient(90deg, #f59e0b, #d97706)",
                  color: "#020617",
                  fontWeight: 900,
                  fontSize: "0.72rem",
                  padding: "4px 10px",
                  borderRadius: "999px",
                  letterSpacing: "0.06em"
                }}
              >
                🎥 OFFICIAL ALL-ROLES PRESENTATION THEATRE • AUTO-SYNCED v{SYSTEM_GUIDE_VERSION}
              </span>
              <span style={{ color: "#FEF3C7", fontSize: "0.76rem", fontWeight: 800 }}>
                ● Auto-Updated {SYSTEM_GUIDE_LAST_UPDATED} • All 12 Portals &amp; Live Dashboard Tabs
              </span>
            </div>
            <h2 style={{ margin: "6px 0 3px", fontSize: "1.35rem", fontWeight: 900, color: "#ffffff" }}>
              🏛️ GBS SYSTEM — COMPLETE ROLE VIDEO PRESENTATION THEATRE
            </h2>
            <p style={{ margin: 0, fontSize: "0.82rem", color: "#cbd5e1" }}>
              Select any user role on the left to watch its live step-by-step commands, dashboard tabs, buttons, and real-time workflows.
            </p>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={handleNarrateActiveRole}
              style={{
                background: isNarrating ? "linear-gradient(135deg, #ef4444, #b91c1c)" : "linear-gradient(135deg, #059669, #047857)",
                border: "1.5px solid #34d399",
                color: "#ffffff",
                borderRadius: "10px",
                padding: "8px 14px",
                fontWeight: 800,
                fontSize: "0.78rem",
                cursor: "pointer"
              }}
            >
              {isNarrating ? "⏹ Stop Voice Narration" : "🔊 Narrate Role Commands Aloud"}
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: "rgba(239, 68, 68, 0.2)",
                border: "1.5px solid #ef4444",
                color: "#fca5a5",
                borderRadius: "10px",
                padding: "8px 14px",
                fontWeight: 800,
                fontSize: "0.8rem",
                cursor: "pointer"
              }}
            >
              ✕ Close Theatre
            </button>
          </div>
        </div>

        {/* Main Layout: Left 10-Role Playlist + Right Video & Exact Commands Stage */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))",
            gap: "18px",
            alignItems: "start"
          }}
        >
          {/* Left Column: All 10 Roles + Master Film Selector */}
          <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "74vh", overflowY: "auto", paddingRight: "4px" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 900, color: "#fde68a", textTransform: "uppercase", letterSpacing: "0.06em" }}>
              📋 Select Role Presentation (All {roleVideos.length - 1} Portals + Master Film):
            </div>
            {roleVideos.map((item) => {
              const isSelected = item.id === selectedId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setActiveSceneIdx(0);
                    setCinemaProgress(0);
                  }}
                  style={{
                    textAlign: "left",
                    background: isSelected
                      ? "linear-gradient(135deg, rgba(30, 41, 59, 0.98), rgba(15, 23, 42, 0.98))"
                      : "rgba(15, 23, 42, 0.7)",
                    border: isSelected ? `2px solid ${item.accent}` : "1px solid rgba(148, 163, 184, 0.22)",
                    borderRadius: "12px",
                    padding: "10px 12px",
                    cursor: "pointer",
                    color: "#f8fafc",
                    display: "flex",
                    gap: "10px",
                    alignItems: "center",
                    boxShadow: isSelected ? `0 6px 20px ${item.accent}33` : "none"
                  }}
                >
                  <img
                    src={item.poster}
                    alt={item.title}
                    style={{
                      width: "64px",
                      height: "46px",
                      objectFit: "cover",
                      borderRadius: "8px",
                      border: `1.5px solid ${item.accent}`,
                      flexShrink: 0
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: "0.67rem", fontWeight: 900, color: item.accent, letterSpacing: "0.04em" }}>
                      {item.badge}
                    </div>
                    <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "#ffffff", margin: "2px 0", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {item.title}
                    </div>
                    <div style={{ fontSize: "0.7rem", color: "#94a3b8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      Route: {item.route}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Column: Live Role Action Cinema + MP4 Stream + Exact Commands Checklist */}
          <div style={{ gridColumn: "span 2", display: "flex", flexDirection: "column", gap: "12px" }}>
            {/* Mode Switcher Bar */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", background: "rgba(2, 6, 23, 0.8)", padding: "8px 12px", borderRadius: "10px", border: "1px solid rgba(148, 163, 184, 0.25)" }}>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setPlayerViewMode("DUAL")}
                  style={{
                    background: playerViewMode === "DUAL" ? "linear-gradient(135deg, #0284c7, #0369a1)" : "#1e293b",
                    color: "#ffffff",
                    border: playerViewMode === "DUAL" ? "1.5px solid #fbbf24" : "1px solid #475569",
                    padding: "5px 11px",
                    borderRadius: "6px",
                    fontSize: "0.74rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  🎬 Dual View (Live Action Walkthrough + MP4 Video)
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerViewMode("CINEMA")}
                  style={{
                    background: playerViewMode === "CINEMA" ? "linear-gradient(135deg, #059669, #047857)" : "#1e293b",
                    color: "#ffffff",
                    border: playerViewMode === "CINEMA" ? "1.5px solid #fbbf24" : "1px solid #475569",
                    padding: "5px 11px",
                    borderRadius: "6px",
                    fontSize: "0.74rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  ⚡ Interactive Command Cinema
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerViewMode("MP4")}
                  style={{
                    background: playerViewMode === "MP4" ? "linear-gradient(135deg, #7c3aed, #6d28d9)" : "#1e293b",
                    color: "#ffffff",
                    border: playerViewMode === "MP4" ? "1.5px solid #fbbf24" : "1px solid #475569",
                    padding: "5px 11px",
                    borderRadius: "6px",
                    fontSize: "0.74rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  📹 Full MP4 Video Player
                </button>
              </div>

              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <button
                  type="button"
                  onClick={() => setIsPlayingCinema((p) => !p)}
                  style={{
                    background: isPlayingCinema ? "rgba(245, 158, 11, 0.22)" : "rgba(16, 185, 129, 0.22)",
                    border: `1px solid ${isPlayingCinema ? "#f59e0b" : "#10b981"}`,
                    color: "#ffffff",
                    padding: "5px 10px",
                    borderRadius: "6px",
                    fontSize: "0.73rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  {isPlayingCinema ? "⏸ Pause Scene Auto-Advance" : "▶ Play Scene Auto-Advance"}
                </button>
              </div>
            </div>

            {/* LIVE INTERACTIVE ROLE-ACTION CINEMA CANVAS (Always renders immediately in 0ms) */}
            {(playerViewMode === "DUAL" || playerViewMode === "CINEMA") && (
              <div
                style={{
                  background: "#020617",
                  borderRadius: "14px",
                  overflow: "hidden",
                  border: `2px solid ${activeVideo.accent}`,
                  boxShadow: "0 12px 32px rgba(0, 0, 0, 0.65)"
                }}
              >
                <canvas
                  ref={canvasRef}
                  width={820}
                  height={385}
                  style={{ width: "100%", height: "auto", display: "block" }}
                />
                {/* Interactive Scene Step Selector Bar */}
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", padding: "10px 12px", background: "rgba(15, 23, 42, 0.95)", borderTop: "1px solid rgba(148, 163, 184, 0.2)" }}>
                  {scenes.map((sc, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setActiveSceneIdx(idx);
                        setCinemaProgress(0);
                      }}
                      style={{
                        flex: 1,
                        minWidth: "160px",
                        textAlign: "left",
                        background: idx === activeSceneIdx ? "rgba(56, 189, 248, 0.22)" : "rgba(2, 6, 23, 0.7)",
                        border: idx === activeSceneIdx ? `1.5px solid ${activeVideo.accent}` : "1px solid rgba(148, 163, 184, 0.25)",
                        color: "#ffffff",
                        padding: "6px 10px",
                        borderRadius: "8px",
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        cursor: "pointer"
                      }}
                    >
                      <div style={{ color: activeVideo.accent, fontSize: "0.68rem" }}>{sc.step}</div>
                      <div style={{ color: "#e2e8f0", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sc.command}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* HTML5 MP4 VIDEO PLAYER (With Muted Autoplay + 1-Click Unmute so Browser Never Blocks Playback) */}
            {(playerViewMode === "DUAL" || playerViewMode === "MP4") && (
              <div
                style={{
                  background: "#000000",
                  borderRadius: "14px",
                  overflow: "hidden",
                  border: `2px solid ${activeVideo.accent}`,
                  position: "relative"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: "rgba(15, 23, 42, 0.95)", borderBottom: "1px solid rgba(148, 163, 184, 0.2)" }}>
                  <span style={{ fontSize: "0.76rem", fontWeight: 800, color: "#fde68a" }}>
                    📹 MP4 Video Stream: {activeVideo.title}
                  </span>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <button
                      type="button"
                      onClick={() => {
                        const nextMute = !mp4Muted;
                        setMp4Muted(nextMute);
                        if (videoRef.current) {
                          videoRef.current.muted = nextMute;
                          videoRef.current.play().catch(() => {});
                        }
                      }}
                      style={{
                        background: mp4Muted ? "linear-gradient(135deg, #f59e0b, #d97706)" : "linear-gradient(135deg, #059669, #047857)",
                        color: "#ffffff",
                        border: "1px solid #fde68a",
                        padding: "4px 10px",
                        borderRadius: "6px",
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        cursor: "pointer"
                      }}
                    >
                      {mp4Muted ? "🔊 Click to Unmute MP4 Audio" : "🔈 Audio Unmuted"}
                    </button>
                    <a
                      href={activeVideo.videoSrc}
                      download
                      style={{
                        background: "rgba(56, 189, 248, 0.2)",
                        border: "1px solid #38bdf8",
                        color: "#7dd3fc",
                        padding: "4px 10px",
                        borderRadius: "6px",
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        textDecoration: "none"
                      }}
                    >
                      ⬇ Download MP4
                    </a>
                  </div>
                </div>
                <video
                  ref={videoRef}
                  key={activeVideo.videoSrc}
                  src={activeVideo.videoSrc}
                  poster={activeVideo.poster}
                  controls
                  autoPlay
                  muted={mp4Muted}
                  playsInline
                  preload="auto"
                  style={{
                    width: "100%",
                    maxHeight: playerViewMode === "MP4" ? "460px" : "260px",
                    display: "block",
                    background: "#000000"
                  }}
                >
                  Your browser does not support HTML5 MP4 video playback.
                </video>
              </div>
            )}

            {/* Exact Role Commands, Buttons, Tabs & Activities Reference Card */}
            <div
              style={{
                background: "rgba(15, 23, 42, 0.85)",
                border: "1px solid rgba(148, 163, 184, 0.28)",
                borderRadius: "14px",
                padding: "14px 16px"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                <div>
                  <span style={{ fontSize: "0.72rem", fontWeight: 900, color: activeVideo.accent }}>
                    {activeVideo.badge} • EXACT ROLE COMMANDS &amp; ACTIVITIES
                  </span>
                  <h3 style={{ margin: "2px 0 0", fontSize: "1.02rem", color: "#ffffff" }}>
                    {activeVideo.title}
                  </h3>
                </div>
                <span style={{ fontSize: "0.74rem", color: "#34d399", fontWeight: 800, background: "rgba(16, 185, 129, 0.14)", border: "1px solid rgba(16, 185, 129, 0.4)", padding: "4px 10px", borderRadius: "6px" }}>
                  Dashboard Path: {activeVideo.route}
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "8px", marginTop: "8px" }}>
                {(activeVideo.exactCommands || []).map((cmd, idx) => (
                  <div
                    key={idx}
                    style={{
                      background: "rgba(2, 6, 23, 0.75)",
                      border: "1px solid rgba(56, 189, 248, 0.25)",
                      borderRadius: "8px",
                      padding: "8px 10px",
                      fontSize: "0.76rem",
                      color: "#e2e8f0",
                      lineHeight: 1.45
                    }}
                  >
                    {cmd}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
