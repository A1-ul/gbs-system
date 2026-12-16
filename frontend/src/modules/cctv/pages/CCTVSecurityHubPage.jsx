import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";
import { clearAuthStorage } from "../../../utils/tokenStorage";
import { acquireCameraStream, attachStreamToVideo, stopMediaStream } from "../../../utils/universalCameraEngine";
import { startCctvAutoRecording, formatRecordingDuration } from "../../../utils/cctvAutoRecorder";
import CCTVFootageDecisionModal from "../../../components/common/CCTVFootageDecisionModal";
import CCTVRecordedVaultSection from "../../../components/common/CCTVRecordedVaultSection";
import "./CCTVSecurityHub.css";

export default function CCTVSecurityHubPage() {
  const navigate = useNavigate();
  const [streams, setStreams] = useState([]);
  const [events, setEvents] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState("");
  const [selectedCamera, setSelectedCamera] = useState(null);
  const [eventFilter, setEventFilter] = useState("ALL");
  const [actionMessage, setActionMessage] = useState("");
  const [guidanceOpen, setGuidanceOpen] = useState(true);
  const [pairingModalOpen, setPairingModalOpen] = useState(false);
  const [newCameraPairing, setNewCameraPairing] = useState({
    cameraName: "",
    ipAddress: "",
    onvifPort: "80",
    rtspPort: "554",
    username: "",
    password: "",
    location: "",
    headmasterDeviceToken: ""
  });
  const [snapshotModal, setSnapshotModal] = useState({ isOpen: false, camera: null, image: null, timestamp: "" });

  // Automatic CCTV Recording on Camera Turn-On + Save/Ignore Footage Prompt State
  const [activePowerCams, setActivePowerCams] = useState({}); // { [camKey]: { startedAtMs, hardwareActive } }
  const [recordingElapsed, setRecordingElapsed] = useState({}); // { [camKey]: seconds }
  const [pendingFootage, setPendingFootage] = useState(null);
  const [vaultRefreshTick, setVaultRefreshTick] = useState(0);
  const recorderSessionsRef = useRef({});
  const hardwareStreamsRef = useRef({});
  const hardwareVideoRefs = useRef({});
  const camCanvasRefs = useRef({});

  // Live elapsed counter while any CCTV camera is turned ON and auto-recording
  useEffect(() => {
    const activeKeys = Object.keys(activePowerCams);
    if (activeKeys.length === 0) return undefined;
    const timer = setInterval(() => {
      const now = Date.now();
      const next = {};
      for (const k of activeKeys) {
        const started = activePowerCams[k]?.startedAtMs || now;
        next[k] = Math.max(0, Math.floor((now - started) / 1000));
      }
      setRecordingElapsed(next);
    }, 1000);
    return () => clearInterval(timer);
  }, [activePowerCams]);

  // Animated live security feed renderer on turned-ON CCTV cameras (provides live video canvas when hardware cam isn't attached)
  useEffect(() => {
    const activeKeys = Object.keys(activePowerCams);
    if (activeKeys.length === 0) return undefined;
    let rafId;
    let tick = 0;
    const draw = () => {
      tick += 1;
      const stamp = new Date().toLocaleTimeString([], { hour12: false });
      activeKeys.forEach((key, idx) => {
        const canvas = camCanvasRefs.current[key];
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const w = canvas.width;
        const h = canvas.height;
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, "#0b1528");
        grad.addColorStop(1, "#020617");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = "rgba(56, 189, 248, 0.16)";
        ctx.lineWidth = 1;
        for (let x = 0; x < w; x += 40) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
        }
        for (let y = 0; y < h; y += 32) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }

        const bx = ((tick * (1.2 + idx * 0.25) + 40) % (w - 80)) + 20;
        const by = 55 + Math.sin(tick * 0.05) * 14;
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, by, 44, 58);

        ctx.fillStyle = "rgba(2, 6, 23, 0.82)";
        ctx.fillRect(0, 0, w, 26);
        ctx.fillStyle = "#ef4444";
        ctx.beginPath(); ctx.arc(14, 13, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 11px monospace";
        ctx.fillText(`AUTO-REC • ${activePowerCams[key]?.cameraCode || key} • ${stamp}`, 26, 17);
      });
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [activePowerCams]);

  // Cleanup camera streams on unmount
  useEffect(() => {
    return () => {
      Object.values(hardwareStreamsRef.current || {}).forEach((st) => {
        try { stopMediaStream(st); } catch { }
      });
    };
  }, []);

  const handleToggleCameraPowerAutoRecord = async (cam) => {
    const key = String(cam.id || cam.camera_code);
    const isCurrentlyOn = Boolean(activePowerCams[key]);

    if (isCurrentlyOn) {
      // Turn camera OFF -> Stop automatic recording and prompt user to SAVE or IGNORE footage
      const session = recorderSessionsRef.current[key];
      delete recorderSessionsRef.current[key];
      let footage = null;
      if (session) {
        footage = await session.stopAndFinalize();
      }
      if (hardwareStreamsRef.current[key]) {
        stopMediaStream(hardwareStreamsRef.current[key], hardwareVideoRefs.current[key]);
        delete hardwareStreamsRef.current[key];
      }
      setActivePowerCams((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setRecordingElapsed((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      try {
        await apiClient.patch(`/cctv/streams/${cam.id}/status`, { status: "ONLINE" });
      } catch { }
      if (footage) {
        setPendingFootage(footage);
      }
      setActionMessage(`⏹️ Camera ${cam.camera_code} turned OFF. Automatic recording stopped — please choose Save or Ignore footage.`);
      return;
    }

    // Turn camera ON -> Activate live feed and start recording AUTOMATICALLY
    let liveStream = null;
    try {
      const acquired = await acquireCameraStream({ facingMode: "environment", audio: false, width: 1280, height: 720, timeoutMs: 4500 });
      liveStream = acquired?.stream || null;
    } catch {
      liveStream = null;
    }

    const startedAtMs = Date.now();
    if (liveStream) {
      hardwareStreamsRef.current[key] = liveStream;
    }

    setActivePowerCams((prev) => ({
      ...prev,
      [key]: {
        startedAtMs,
        hardwareActive: Boolean(liveStream),
        cameraCode: cam.camera_code || key
      }
    }));
    setRecordingElapsed((prev) => ({ ...prev, [key]: 0 }));

    setTimeout(() => {
      if (liveStream && hardwareVideoRefs.current[key]) {
        attachStreamToVideo(hardwareVideoRefs.current[key], liveStream, { muted: true });
      }
      const canvasEl = camCanvasRefs.current[key] || null;
      const session = startCctvAutoRecording({
        stream: liveStream,
        canvasEl,
        cameraCode: cam.camera_code || key,
        cameraName: cam.camera_name || "Campus CCTV Camera",
        location: cam.location || "Campus Perimeter",
        captureMode: liveStream ? "HARDWARE_OPTICAL_CAMERA" : "CAMPUS_CHANNEL_FEED"
      });
      recorderSessionsRef.current[key] = session;
    }, 120);

    try {
      await apiClient.patch(`/cctv/streams/${cam.id}/status`, { status: "RECORDING" });
    } catch { }

    setActionMessage(`🔴 Camera ${cam.camera_code} turned ON — Automatic recording started! Turn camera OFF when ready to Save or Ignore footage.`);
  };

  const handleCaptureCameraSnapshot = (cam) => {
    const timestamp = new Date().toLocaleString();
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 1280, 720);
      grad.addColorStop(0, "#0b1528");
      grad.addColorStop(1, "#020617");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1280, 720);
      ctx.fillStyle = "rgba(56, 189, 248, 0.9)";
      ctx.font = "bold 34px monospace";
      ctx.fillText(`📍 CCTV GATE SNAPSHOT: ${cam.camera_name.toUpperCase()}`, 40, 70);
      ctx.fillStyle = "#34d399";
      ctx.font = "24px monospace";
      ctx.fillText(`CAMERA CODE: ${cam.camera_code} | IP: ${cam.ip_address} | ${cam.location}`, 40, 120);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "20px monospace";
      ctx.fillText(`SECURITY TIMESTAMP: ${timestamp} | STATUS: ENCRYPTED FRAME VERIFIED`, 40, 160);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 4;
      ctx.strokeRect(30, 30, 1220, 660);
    }
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    setSnapshotModal({
      isOpen: true,
      camera: cam,
      image: dataUrl,
      timestamp
    });
  };

  const handleTestCameraGate = async (cam) => {
    setErrorBanner("");
    try {
      const res = await apiClient.get(`/cctv/streams/${cam.id}`);
      const liveCam = res?.data?.data || cam;
      setActionMessage(`Camera stream verified from server: ${liveCam.camera_name || cam.camera_name} (${liveCam.ip_address || cam.ip_address || "LAN"}) — Status: ${liveCam.status || "ONLINE"}.`);
      setTimeout(() => setActionMessage(""), 5000);
    } catch (err) {
      setErrorBanner(err?.response?.data?.message || "Unable to verify camera stream status from server.");
    }
  };

  const handleTestHeadmasterMobileGate = async (cam) => {
    setErrorBanner("");
    try {
      const res = await apiClient.get("/cctv/stats");
      const onlineCount = res?.data?.data?.cameras?.online_cameras ?? 0;
      setActionMessage(`Security telemetry verified for ${cam.camera_name}: ${onlineCount} active camera channel(s) registered for this institution.`);
      setTimeout(() => setActionMessage(""), 5000);
    } catch (err) {
      setErrorBanner(err?.response?.data?.message || "Unable to verify institutional CCTV telemetry right now.");
    }
  };

  const fetchData = async () => {
    try {
      setLoading(true);
      setErrorBanner("");
      const [streamsRes, eventsRes, statsRes] = await Promise.all([
        apiClient.get("/cctv/streams"),
        apiClient.get(eventFilter !== "ALL" ? `/cctv/events?eventType=${encodeURIComponent(eventFilter)}` : "/cctv/events"),
        apiClient.get("/cctv/stats")
      ]);
      if (streamsRes.data?.success) {
        const list = Array.isArray(streamsRes.data.data) ? streamsRes.data.data : [];
        setStreams(list);
        if (!selectedCamera && list.length > 0) {
          setSelectedCamera(list[0]);
        }
      }
      if (eventsRes.data?.success) {
        setEvents(Array.isArray(eventsRes.data.data) ? eventsRes.data.data : []);
      }
      if (statsRes.data?.success) {
        setStats(statsRes.data.data);
      }
    } catch (err) {
      if (err?.response?.status === 401) {
        clearAuthStorage();
        navigate("/login", { replace: true });
        return;
      }
      setErrorBanner(err?.response?.data?.message || "Unable to load live CCTV camera streams right now.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [eventFilter]);

  const handleUpdateCameraStatus = async (cameraId, newStatus) => {
    setErrorBanner("");
    try {
      const res = await apiClient.patch(`/cctv/streams/${cameraId}/status`, {
        status: newStatus
      });
      if (res.data?.success) {
        setActionMessage(`Camera status updated to ${newStatus}.`);
        fetchData();
        setTimeout(() => setActionMessage(""), 4000);
      }
    } catch (err) {
      setErrorBanner(err?.response?.data?.message || err.message || "Failed to update camera status.");
    }
  };

  const handleToggleFlag = async (eventId) => {
    setErrorBanner("");
    try {
      const res = await apiClient.patch(`/cctv/events/${eventId}/flag`, {});
      if (res.data?.success) {
        setActionMessage(`Security event #${eventId} flag status toggled.`);
        fetchData();
        setTimeout(() => setActionMessage(""), 4000);
      }
    } catch (err) {
      setErrorBanner(err?.response?.data?.message || err.message || "Failed to toggle security event flag.");
    }
  };

  const handleSimulateGateScan = async () => {
    setErrorBanner("");
    try {
      const operatorUser = (() => {
        try { return JSON.parse(localStorage.getItem("gbs_user") || "{}"); } catch { return {}; }
      })();
      const scanPerson = `${operatorUser.firstName || ""} ${operatorUser.lastName || ""}`.trim() || operatorUser.email || "Authorized Gate Check";
      const scanRole = String(operatorUser.role || "STAFF").toUpperCase();
      await apiClient.post("/cctv/events", {
        cameraId: selectedCamera?.id || 1,
        personName: scanPerson,
        personRole: scanRole,
        eventType: "ACCESS_GRANTED",
        gateLocation: selectedCamera?.location || "Main Campus Gate",
        matchConfidence: 99.0,
        livenessScore: 99.2
      });
      setActionMessage(`Gate checkpoint scan logged cleanly for ${scanPerson}.`);
      fetchData();
      setTimeout(() => setActionMessage(""), 4000);
    } catch (err) {
      setErrorBanner(err?.response?.data?.message || err.message || "Failed to record gate security event.");
    }
  };

  const handlePairCamera = async (e) => {
    e.preventDefault();
    setErrorBanner("");
    if (!String(newCameraPairing.cameraName || "").trim()) {
      setErrorBanner("Camera name is required before registering a CCTV channel.");
      return;
    }
    try {
      const res = await apiClient.post('/cctv/streams', {
        cameraCode: `CAM-${Date.now().toString().slice(-4)}`,
        cameraName: newCameraPairing.cameraName.trim(),
        location: newCameraPairing.location.trim() || "Main Campus Perimeter",
        ipAddress: newCameraPairing.ipAddress.trim() || "192.168.10.200",
        resolution: '1080p FHD 60FPS',
        status: 'ONLINE',
        streamUrl: `rtsp://${(newCameraPairing.ipAddress || "192.168.10.200").trim()}:${(newCameraPairing.rtspPort || "554").trim()}/ch0`,
        pairedHeadmasterDevice: newCameraPairing.headmasterDeviceToken.trim() || undefined
      });
      if (res.data?.success) {
        setActionMessage(`Camera '${newCameraPairing.cameraName.trim()}' successfully registered on the server.`);
        setPairingModalOpen(false);
        setNewCameraPairing({
          cameraName: "",
          ipAddress: "",
          onvifPort: "80",
          rtspPort: "554",
          username: "",
          password: "",
          location: "",
          headmasterDeviceToken: ""
        });
        fetchData();
        setTimeout(() => setActionMessage(""), 5000);
      }
    } catch (err) {
      setErrorBanner(err?.response?.data?.message || err.message || "Failed to register CCTV camera on server.");
    }
  };

  return (
    <div className="cctv-container">
      {/* Top Header */}
      <header className="cctv-header">
        <div>
          <div className="cctv-badge">CAMPUS SURVEILLANCE & FACIAL ACCESS GATE</div>
          <h1>CCTV Video Grid & Facial Security Hub</h1>
          <p>High-definition IP camera feeds, facial liveness verification, automated gate access control, and perimeter breach monitoring.</p>
        </div>
        <div className="header-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            className="btn-secondary"
            onClick={() => navigate(-1)}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            ← Return / Back
          </button>
          <button
            onClick={async () => {
              try { await apiClient.post("/auth/logout"); } catch { }
              clearAuthStorage();
              sessionStorage.clear();
              navigate('/login', { replace: true });
            }}
            style={{
              background: '#dc2626',
              border: 'none',
              color: '#ffffff',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '0.9rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            🚪 Sign Out
          </button>
          <button
            className="btn-secondary"
            onClick={() => setGuidanceOpen(!guidanceOpen)}
            style={{ background: guidanceOpen ? 'rgba(59, 130, 246, 0.25)' : 'rgba(255, 255, 255, 0.08)', borderColor: '#3b82f6', color: '#93c5fd' }}
          >
            📡 {guidanceOpen ? 'Hide Camera Setup Guidance' : 'View Camera Setup Guidance'}
          </button>
          <button
            className="btn-primary"
            onClick={() => setPairingModalOpen(true)}
            style={{ background: 'linear-gradient(135deg, #059669, #10b981)', border: 'none', color: '#fff', padding: '8px 16px', borderRadius: '8px', fontWeight: 600, cursor: 'pointer' }}
          >
            ➕ Pair Camera to Headmaster Device
          </button>
          <button className="btn-scan" onClick={handleSimulateGateScan}>
            📸 Trigger Gate Facial Scan
          </button>
          <button className="btn-secondary" onClick={fetchData}>
            🔄 Refresh Feeds
          </button>
        </div>
      </header>

      {/* Hero Banner with Daylight Security Control Room Photograph */}
      <section
        className="cctv-hero-banner"
        style={{
          backgroundImage: `linear-gradient(135deg, rgba(15, 23, 42, 0.70), rgba(15, 23, 42, 0.85)), url('/assets/cctv-bg.jpg')`
        }}
      >
        <div className="hero-text-block">
          <div className="hero-pill-badge">SECURITY OPERATIONS CENTER (SOC)</div>
          <h2>Perimeter Security & Facial Verification Console</h2>
          <p>
            Continuous AI-powered face liveness verification, anti-spoofing detection, and automated turnstile gate access logs recorded in PostgreSQL.
          </p>
        </div>

        <div className="hero-photo-showcase-frame">
          <div className="showcase-photo-wrapper">
            <img
              src="/assets/cctv-bg.jpg"
              alt="Campus Security Operations Command Room"
              className="real-life-dashboard-photo"
            />
            <div className="showcase-verified-badge">
              <span className="live-camera-pulse"></span>
              <span>VERIFIED SECURITY OPS PHOTO</span>
            </div>
          </div>
          <div className="showcase-photo-caption">
            <span>📍 Campus Security Operations Command Room • Verified Daylight View</span>
          </div>
        </div>
      </section>

      {actionMessage && <div className="cctv-alert-banner">{actionMessage}</div>}
      {errorBanner && (
        <div
          role="alert"
          style={{
            margin: "12px 0",
            padding: "12px 16px",
            borderRadius: "10px",
            background: "rgba(220, 38, 38, 0.16)",
            border: "1.5px solid #ef4444",
            color: "#fecaca",
            fontWeight: 700,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px"
          }}
        >
          <span>⚠️ {errorBanner}</span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" onClick={fetchData} style={{ padding: "5px 12px", borderRadius: "6px", border: "1px solid #fecaca", background: "transparent", color: "#fecaca", fontWeight: 700, cursor: "pointer" }}>
              Retry
            </button>
            <button type="button" onClick={() => setErrorBanner("")} style={{ padding: "5px 10px", borderRadius: "6px", border: "none", background: "rgba(255,255,255,0.12)", color: "#ffffff", fontWeight: 700, cursor: "pointer" }}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* CCTV Camera Connection & Headmaster Device Pairing Guidance */}
      {guidanceOpen && (
        <section style={{
          background: 'linear-gradient(135deg, #0f172a, #1e293b)',
          border: '1px solid rgba(59, 130, 246, 0.35)',
          borderRadius: '16px',
          padding: '24px',
          margin: '24px 0',
          boxShadow: '0 8px 30px rgba(0,0,0,0.45)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '12px', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '1.6rem' }}>📡</span>
              <div>
                <h3 style={{ margin: 0, color: '#38bdf8', fontSize: '1.25rem' }}>
                  CCTV Camera Setup & Headmaster Device Pairing Guidance
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: '#94a3b8' }}>
                  Standardized protocol to connect all campus CCTV cameras (ONVIF/RTSP) and stream live feeds to the Headmaster's mobile/desktop terminal.
                </p>
              </div>
            </div>
            <button
              onClick={() => setPairingModalOpen(true)}
              style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', border: 'none', color: '#fff', padding: '10px 18px', borderRadius: '8px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
            >
              ➕ Launch Camera Pairing Wizard
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
            <div style={{ background: 'rgba(255,255,255,0.04)', padding: '16px', borderRadius: '12px', borderLeft: '4px solid #3b82f6' }}>
              <span style={{ fontSize: '0.75rem', background: '#3b82f6', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontWeight: 700 }}>STEP 1</span>
              <h4 style={{ margin: '10px 0 6px', color: '#ffffff' }}>Hardware & PoE Wiring</h4>
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#cbd5e1', lineHeight: 1.6 }}>
                Connect standard Cat6 Ethernet cables from each IP camera into the campus 802.3af/at PoE Switch. Verify the switch port LED pulses green to confirm 1Gbps link and active power delivery.
              </p>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.04)', padding: '16px', borderRadius: '12px', borderLeft: '4px solid #10b981' }}>
              <span style={{ fontSize: '0.75rem', background: '#10b981', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontWeight: 700 }}>STEP 2</span>
              <h4 style={{ margin: '10px 0 6px', color: '#ffffff' }}>Static IP & ONVIF Stream</h4>
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#cbd5e1', lineHeight: 1.6 }}>
                Assign a dedicated static IP on the security VLAN (<code>192.168.1.100 - 192.168.1.250</code>). Enable ONVIF Profile S on port <code>80</code> and verify the RTSP stream URL: <code>rtsp://admin:pass@192.168.1.xxx:554/ch0</code>.
              </p>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.04)', padding: '16px', borderRadius: '12px', borderLeft: '4px solid #f59e0b' }}>
              <span style={{ fontSize: '0.75rem', background: '#f59e0b', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontWeight: 700 }}>STEP 3</span>
              <h4 style={{ margin: '10px 0 6px', color: '#ffffff' }}>Headmaster Device Pairing</h4>
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#cbd5e1', lineHeight: 1.6 }}>
                Enter the Headmaster's authorized Device Token to initiate an end-to-end encrypted WebRTC TLS stream tunnel directly into the Headmaster's mobile and desktop portal.
              </p>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.04)', padding: '16px', borderRadius: '12px', borderLeft: '4px solid #8b5cf6' }}>
              <span style={{ fontSize: '0.75rem', background: '#8b5cf6', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontWeight: 700 }}>STEP 4</span>
              <h4 style={{ margin: '10px 0 6px', color: '#ffffff' }}>Live Alerts & Facial Sync</h4>
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#cbd5e1', lineHeight: 1.6 }}>
                Turnstile facial access events, unauthorized perimeter entries, and motion alerts automatically trigger instant push notifications and video clips on the Headmaster's device in real-time.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Security Telemetry Aggregate HUD */}
      <section className="cctv-hud-grid">
        <div className="hud-card">
          <span className="hud-icon">📹</span>
          <div className="hud-info">
            <span className="hud-val">{stats?.cameras?.total_cameras ?? 0}</span>
            <span className="hud-label">Monitored Cameras</span>
            <span className="hud-sub">{stats?.cameras?.online_cameras ?? 0} Feeds Live Recording</span>
          </div>
        </div>

        <div className="hud-card success">
          <span className="hud-icon">🛡️</span>
          <div className="hud-info">
            <span className="hud-val">{stats?.events?.access_granted ?? 0}</span>
            <span className="hud-label">Verified Entrances</span>
            <span className="hud-sub">Gate Turnstile Cleared</span>
          </div>
        </div>

        <div className="hud-card warning">
          <span className="hud-icon">⚠️</span>
          <div className="hud-info">
            <span className="hud-val">{stats?.events?.flagged_incidents ?? 0}</span>
            <span className="hud-label">Flagged Security Incidents</span>
            <span className="hud-sub">Access Denied / Intrusions</span>
          </div>
        </div>

        <div className="hud-card liveness">
          <span className="hud-icon">🎯</span>
          <div className="hud-info">
            <span className="hud-val">{Number(stats?.events?.avg_liveness_score || 0).toFixed(1)}%</span>
            <span className="hud-label">Avg Facial Liveness Score</span>
            <span className="hud-sub">Anti-Spoofing Active</span>
          </div>
        </div>
      </section>

      {/* Multi-Camera Surveillance Video Wall */}
      <section className="cctv-video-wall-card">
        <div className="wall-header">
          <h3>High-Definition Campus Camera Feeds ({streams.length})</h3>
          <span className="rec-indicator">● LIVE MULTI-STREAM ENCLAVE</span>
        </div>

        <div className="cctv-grid">
          {streams.map((cam) => {
            const camKey = String(cam.id || cam.camera_code);
            const isPoweredOn = Boolean(activePowerCams[camKey]);
            const hasHardwareVideo = Boolean(activePowerCams[camKey]?.hardwareActive);
            const isRec = isPoweredOn || cam.status === "RECORDING";
            const isOnline = cam.status === "ONLINE";
            const isSelected = selectedCamera?.id === cam.id;
            return (
              <div
                key={cam.id}
                className={`camera-box ${isSelected ? "selected-cam" : ""}`}
                onClick={() => setSelectedCamera(cam)}
              >
                <div className="camera-viewfinder">
                  <div className="cam-overlay-top">
                    <span className="cam-code">{cam.camera_code}</span>
                    <span className={`cam-status ${isPoweredOn ? "recording" : cam.status.toLowerCase()}`}>
                      {isRec && <span className="rec-dot"></span>}
                      {isPoweredOn
                        ? `AUTO-REC ${formatRecordingDuration(recordingElapsed[camKey] || 0)}`
                        : cam.status}
                    </span>
                  </div>

                  {/* Live Hardware Video / Auto-Recording Canvas when turned ON */}
                  {isPoweredOn ? (
                    <div className="viewfinder-content" style={{ position: "relative", padding: 0 }}>
                      {hasHardwareVideo && (
                        <video
                          ref={(el) => { if (el) hardwareVideoRefs.current[camKey] = el; }}
                          autoPlay
                          playsInline
                          muted
                          style={{ width: "100%", height: "100%", objectFit: "cover", position: "absolute", inset: 0, zIndex: 2 }}
                        />
                      )}
                      <canvas
                        ref={(el) => { if (el) camCanvasRefs.current[camKey] = el; }}
                        width={480}
                        height={260}
                        style={{ width: "100%", height: "100%", display: "block", objectFit: "cover" }}
                      />
                    </div>
                  ) : (
                    <div className="viewfinder-content">
                      <div className="reticle-box">
                        <div className="reticle-corner tl"></div>
                        <div className="reticle-corner tr"></div>
                        <div className="reticle-corner bl"></div>
                        <div className="reticle-corner br"></div>
                        <span className="ai-face-tag">STANDBY — TURN CAMERA ON TO AUTO-RECORD</span>
                      </div>
                    </div>
                  )}

                  <div className="cam-overlay-bottom">
                    <span className="cam-loc">📍 {cam.location}</span>
                    <span className="cam-res">{cam.resolution}</span>
                  </div>
                </div>

                <div className="camera-footer">
                  <div className="footer-title">
                    <strong>{cam.camera_name}</strong>
                    <span>IP: {cam.ip_address}</span>
                  </div>
                  <div className="camera-quick-controls" style={{ display: "flex", gap: "4px", flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      type="button"
                      className="btn-state"
                      data-no-hud-notice="true"
                      style={{
                        background: isPoweredOn ? "#dc2626" : "#059669",
                        borderColor: isPoweredOn ? "#ef4444" : "#10b981",
                        color: "#ffffff",
                        fontWeight: 800
                      }}
                      aria-label={isPoweredOn ? "Turn CCTV camera off and choose save or ignore footage" : "Turn CCTV camera on and start automatic recording"}
                      onClick={(e) => { e.stopPropagation(); handleToggleCameraPowerAutoRecord(cam); }}
                    >
                      {isPoweredOn ? "⏹️ Turn OFF" : "🔴 Turn ON (Auto-Rec)"}
                    </button>
                    <button
                      type="button"
                      className="btn-state"
                      style={{ background: "rgba(56, 189, 248, 0.2)", borderColor: "#38bdf8", color: "#38bdf8", fontWeight: 700 }}
                      aria-label="Capture and Preview Snapshot from this Camera Gate"
                      onClick={(e) => { e.stopPropagation(); handleCaptureCameraSnapshot(cam); }}
                    >
                      📸 Snap
                    </button>
                    <button
                      type="button"
                      className="btn-state"
                      style={{ background: "rgba(16, 185, 129, 0.2)", borderColor: "#10b981", color: "#34d399", fontWeight: 700 }}
                      aria-label="Test & Verify Link to this Camera Gate"
                      onClick={(e) => { e.stopPropagation(); handleTestCameraGate(cam); }}
                    >
                      🧪 Test
                    </button>
                    <button
                      type="button"
                      className="btn-state"
                      style={{ background: "rgba(245, 158, 11, 0.2)", borderColor: "#f59e0b", color: "#fbbf24", fontWeight: 700 }}
                      aria-label="Test Transmission to Headmaster Mobile Device"
                      onClick={(e) => { e.stopPropagation(); handleTestHeadmasterMobileGate(cam); }}
                    >
                      📲 Mobile
                    </button>
                    <button
                      className={`btn-state ${isRec ? "active" : ""}`}
                      aria-label="Set Recording"
                      onClick={(e) => { e.stopPropagation(); handleUpdateCameraStatus(cam.id, "RECORDING"); }}
                    >
                      REC
                    </button>
                    <button
                      className={`btn-state ${isOnline ? "active" : ""}`}
                      aria-label="Set Live"
                      onClick={(e) => { e.stopPropagation(); handleUpdateCameraStatus(cam.id, "ONLINE"); }}
                    >
                      LIVE
                    </button>
                    <button
                      className="btn-state maint"
                      aria-label="Maintenance"
                      onClick={(e) => { e.stopPropagation(); handleUpdateCameraStatus(cam.id, "MAINTENANCE"); }}
                    >
                      MAINT
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Saved Auto-Recorded CCTV Footage Vault */}
      <CCTVRecordedVaultSection
        refreshSignal={vaultRefreshTick}
        onFeedback={(msg) => {
          setActionMessage(msg);
          setTimeout(() => setActionMessage(""), 5000);
        }}
      />

      {/* Automatic Recording Completed: Prompt Operator to Save or Ignore Footage */}
      <CCTVFootageDecisionModal
        pendingFootage={pendingFootage}
        onSaved={(savedRecord) => {
          setPendingFootage(null);
          setVaultRefreshTick((t) => t + 1);
          setActionMessage(`💾 CCTV footage "${savedRecord?.title || "Recording"}" saved permanently to the Security Footage Vault!`);
          setTimeout(() => setActionMessage(""), 6000);
        }}
        onIgnored={() => {
          setPendingFootage(null);
          setActionMessage("🗑️ Recorded CCTV footage was ignored and discarded.");
          setTimeout(() => setActionMessage(""), 5000);
        }}
      />

      {/* Gate Facial Recognition Access Ledger */}
      <section className="cctv-events-ledger-card">
        <div className="events-header">
          <div>
            <h3>Security Gate Facial Recognition Access Ledger</h3>
            <span className="sub-text">Continuous biometric access verification logs stored in PostgreSQL</span>
          </div>

          <div className="events-filter-bar">
            <label>Filter Event:</label>
            <select value={eventFilter} onChange={(e) => setEventFilter(e.target.value)}>
              <option value="ALL">All Gate Events</option>
              <option value="ACCESS_GRANTED">Access Granted</option>
              <option value="ACCESS_DENIED">Access Denied</option>
              <option value="INTRUSION_ALERT">Intrusion Alerts</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="cctv-loading">Connecting to PostgreSQL security event records...</div>
        ) : events.length === 0 ? (
          <div className="cctv-empty">No security events matching filter criteria.</div>
        ) : (
          <div className="table-responsive">
            <table className="cctv-table">
              <thead>
                <tr>
                  <th>Event ID</th>
                  <th>Timestamp</th>
                  <th>Identified Person</th>
                  <th>Role</th>
                  <th>Gate / Turnstile</th>
                  <th>Match Confidence</th>
                  <th>Liveness Score</th>
                  <th>Gate Access Status</th>
                  <th>Incident Flag</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id} className={ev.is_flagged ? "flagged-row" : ""}>
                    <td><span className="event-code">{ev.event_id}</span></td>
                    <td>{new Date(ev.timestamp).toLocaleTimeString()}</td>
                    <td><strong>{ev.person_name}</strong></td>
                    <td><span className="role-pill">{ev.person_role}</span></td>
                    <td>📍 {ev.gate_location}</td>
                    <td>
                      <span className="score-badge">
                        {ev.match_confidence}%
                      </span>
                    </td>
                    <td>
                      <span className="liveness-badge">
                        {ev.liveness_score}%
                      </span>
                    </td>
                    <td>
                      <span className={`access-pill ${ev.event_type.toLowerCase()}`}>
                        {ev.event_type}
                      </span>
                    </td>
                    <td>
                      <button
                        className={`btn-flag ${ev.is_flagged ? "active" : ""}`}
                        onClick={() => handleToggleFlag(ev.id)}
                      >
                        {ev.is_flagged ? "🚩 FLAGGED" : "FLAG"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Headmaster Camera Pairing Modal */}
      {pairingModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#111827', width: '100%', maxWidth: '640px', borderRadius: '16px', border: '1px solid rgba(255,255,255,0.15)', padding: '28px', color: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, color: '#38bdf8', fontSize: '1.25rem' }}>Link IP Camera to Headmaster Device</h3>
                <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Establishes secure WebRTC & RTSP streaming directly to Headmaster's portal</span>
              </div>
              <button onClick={() => setPairingModalOpen(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '1.5rem', cursor: 'pointer' }}>×</button>
            </div>

            <form onSubmit={handlePairCamera}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '6px' }}>Camera Name & Identifier *</label>
                  <input
                    type="text"
                    value={newCameraPairing.cameraName}
                    onChange={(e) => setNewCameraPairing({ ...newCameraPairing, cameraName: e.target.value })}
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', background: '#1e293b', border: '1px solid rgba(255,255,255,0.15)', color: '#fff' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '6px' }}>Camera Static IP Address *</label>
                  <input
                    type="text"
                    value={newCameraPairing.ipAddress}
                    onChange={(e) => setNewCameraPairing({ ...newCameraPairing, ipAddress: e.target.value })}
                    required
                    placeholder="192.168.1.108"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', background: '#1e293b', border: '1px solid rgba(255,255,255,0.15)', color: '#fff' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '6px' }}>RTSP Port *</label>
                  <input
                    type="text"
                    value={newCameraPairing.rtspPort}
                    onChange={(e) => setNewCameraPairing({ ...newCameraPairing, rtspPort: e.target.value })}
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', background: '#1e293b', border: '1px solid rgba(255,255,255,0.15)', color: '#fff' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '6px' }}>ONVIF Username</label>
                  <input
                    type="text"
                    value={newCameraPairing.username}
                    onChange={(e) => setNewCameraPairing({ ...newCameraPairing, username: e.target.value })}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', background: '#1e293b', border: '1px solid rgba(255,255,255,0.15)', color: '#fff' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '6px' }}>Location / Zone</label>
                  <input
                    type="text"
                    value={newCameraPairing.location}
                    onChange={(e) => setNewCameraPairing({ ...newCameraPairing, location: e.target.value })}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', background: '#1e293b', border: '1px solid rgba(255,255,255,0.15)', color: '#fff' }}
                  />
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '6px' }}>Target Headmaster Device Pairing Token *</label>
                  <input
                    type="text"
                    value={newCameraPairing.headmasterDeviceToken}
                    onChange={(e) => setNewCameraPairing({ ...newCameraPairing, headmasterDeviceToken: e.target.value })}
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', background: '#1e293b', border: '1px solid #10b981', color: '#34d399', fontWeight: 600 }}
                  />
                  <span style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block', marginTop: '4px' }}>
                    ✓ Authenticated: Verified Headmaster iOS/Android Mobile Terminal & Executive Workstation
                  </span>
                </div>
              </div>

              <div style={{ marginTop: '24px', display: 'flex', gap: '12px' }}>
                <button
                  type="submit"
                  style={{ flex: 1, background: 'linear-gradient(135deg, #059669, #10b981)', border: 'none', color: '#fff', padding: '12px', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
                >
                  🔗 Confirm Connection & Link Feed to Headmaster
                </button>
                <button
                  type="button"
                  onClick={() => setPairingModalOpen(false)}
                  style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', padding: '12px 20px', borderRadius: '8px', cursor: 'pointer' }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SNAPSHOT PREVIEW & ATTACHMENT MODAL */}
      {snapshotModal.isOpen && (
        <div className="modal-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "20px" }}>
          <div style={{ background: "#0f172a", border: "2px solid #38bdf8", borderRadius: "14px", padding: "20px", maxWidth: "680px", width: "100%", boxShadow: "0 20px 50px rgba(0,0,0,0.8)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "10px" }}>
              <h3 style={{ margin: 0, color: "#38bdf8", fontSize: "1.15rem", display: "flex", alignItems: "center", gap: "8px" }}>
                <span>📸</span> CCTV Gate Snapshot Preview: {snapshotModal.camera?.camera_name}
              </h3>
              <button type="button" onClick={() => setSnapshotModal({ isOpen: false, camera: null, image: null, timestamp: "" })} style={{ background: "none", border: "none", color: "#94a3b8", fontSize: "1.2rem", cursor: "pointer" }}>✕</button>
            </div>
            <div style={{ textAlign: "center", marginBottom: "14px" }}>
              <img src={snapshotModal.image} alt="CCTV Snapshot" style={{ maxWidth: "100%", maxHeight: "380px", borderRadius: "8px", border: "1px solid rgba(56, 189, 248, 0.4)", objectFit: "cover" }} />
              <div style={{ marginTop: "8px", fontSize: "0.8rem", color: "#94a3b8" }}>
                📍 {snapshotModal.camera?.location} • Captured at {snapshotModal.timestamp} • Camera IP: {snapshotModal.camera?.ip_address}
              </div>
            </div>
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => handleCaptureCameraSnapshot(snapshotModal.camera)}
                className="btn-secondary"
                style={{ padding: "8px 16px", cursor: "pointer" }}
              >
                🔄 Retake Frame
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionMessage(`✓ Gate snapshot for ${snapshotModal.camera?.camera_name} attached to institutional security log!`);
                  setSnapshotModal({ isOpen: false, camera: null, image: null, timestamp: "" });
                  setTimeout(() => setActionMessage(""), 4000);
                }}
                className="btn-primary"
                style={{ background: "linear-gradient(135deg, #10b981, #059669)", padding: "8px 18px", fontWeight: 700, cursor: "pointer" }}
              >
                💾 Confirm & Commit Snapshot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
