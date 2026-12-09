import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import apiClient from "../../api/client/apiClient";
import {
  getPreferredLanguageCode,
  getVoiceLanguageConfig,
  selectBestSpeechSynthesisVoice,
  GLOBAL_LANGUAGES
} from "../../utils/i18nCountryEngine";
import { speakPhonicsOrLetter } from "../../utils/phonicsAndAlphabetsData";
import { isDeveloperRoute } from "../../utils/globalNavigationScrollManager";
import VoiceWaveformVisualizer from "./VoiceWaveformVisualizer";

const WAKE_WORD_REGEX = /\b(hey|hi|ok|okay)\s+(g[\s.-]?b[\s.-]?s|gbs|genius)\b/i;
const EXACT_WAKE_GREETING = "Hi, I am GBS Assistant. Where do we start our conversation?";
const PANEL_DEFAULT_W = 440;
const PANEL_DEFAULT_H = 620;
const LAUNCHER_W = 166;
const LAUNCHER_H = 48;

function clampViewportPos(x, y, width, height) {
  if (typeof window === "undefined") {
    return { x: Math.max(12, Number(x) || 24), y: Math.max(12, Number(y) || 24), v: 2 };
  }
  const maxX = Math.max(12, window.innerWidth - width - 10);
  const maxY = Math.max(12, window.innerHeight - height - 10);
  return {
    x: Math.round(Math.max(10, Math.min(maxX, Number(x) || 0))),
    y: Math.round(Math.max(10, Math.min(maxY, Number(y) || 0))),
    v: 2
  };
}

function getDefaultLauncherPos() {
  if (typeof window === "undefined") return { x: 1080, y: 660, v: 2 };
  return clampViewportPos(window.innerWidth - LAUNCHER_W - 22, window.innerHeight - LAUNCHER_H - 22, LAUNCHER_W, LAUNCHER_H);
}

function getDefaultPanelPos() {
  if (typeof window === "undefined") return { x: 800, y: 90, v: 2 };
  const w = Math.min(PANEL_DEFAULT_W, Math.max(296, window.innerWidth - 24));
  const h = Math.min(PANEL_DEFAULT_H, Math.max(360, window.innerHeight - 28));
  return clampViewportPos(window.innerWidth - w - 22, window.innerHeight - h - 18, w, h);
}

function createSessionId() {
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getAuthenticatedSessionIdentity() {
  try {
    const devToken = localStorage.getItem("gbs_dev_token");
    const stdToken = localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token");
    const rawUser = localStorage.getItem("gbs_user");
    const parsedUser = rawUser ? JSON.parse(rawUser) : null;
    if (devToken && (!parsedUser || String(parsedUser.role || "").toUpperCase() === "DEVELOPER")) {
      return {
        isAuthenticated: true,
        role: "DEVELOPER",
        displayName: parsedUser?.firstName || "Developer",
        tenantId: null,
        token: devToken
      };
    }
    if (parsedUser && stdToken) {
      return {
        isAuthenticated: true,
        role: String(parsedUser.role || localStorage.getItem("gbs_auth_role") || "USER").toUpperCase(),
        displayName: `${parsedUser.firstName || ""} ${parsedUser.lastName || ""}`.trim() || parsedUser.email || "Portal Member",
        tenantId: parsedUser.tenantId || parsedUser.tenant?.id || 1,
        token: stdToken
      };
    }
  } catch { }
  return {
    isAuthenticated: false,
    role: "VISITOR",
    displayName: "Visitor",
    tenantId: null,
    token: null
  };
}

function playSoftCueTone(mode = "wake") {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = mode === "denied" ? "triangle" : "sine";
    if (mode === "wake") {
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.14);
    } else if (mode === "denied") {
      osc.frequency.setValueAtTime(340, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.16);
    } else {
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    }
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.11, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
    setTimeout(() => {
      try { ctx.close(); } catch { }
    }, 350);
  } catch { }
}

function buildRoleQuickPrompts(role, isAuthenticated) {
  if (!isAuthenticated) {
    return [
      "Hey GBS",
      "How do I sign in to my school account?",
      "Explain Headmaster and Teacher roles",
      "What can Hey GBS do?"
    ];
  }
  if (["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"].includes(role)) {
    return [
      "Identify students with outstanding fees and notify parents",
      "What needs my attention today?",
      "Show today's student attendance summary",
      "Is the developer online?"
    ];
  }
  if (role === "ACCOUNTANT") {
    return [
      "Identify students with outstanding fees and notify parents",
      "How much fees have been collected?",
      "What needs my attention today?",
      "Generate financial summary report"
    ];
  }
  if (role === "TEACHER") {
    return [
      "Show today's student attendance summary",
      "Who is absent today?",
      "Open attendance",
      "Send notification to students about homework deadline"
    ];
  }
  if (["CLINIC_DOCTOR", "CLINIC_NURSE", "MEDICAL_DOCTOR", "NURSE", "CLINIC"].includes(role)) {
    return [
      "School clinic overview",
      "Open clinic dashboard",
      "How many students are enrolled?"
    ];
  }
  if (role === "STUDENT" || role === "PARENT" || role === "GUARDIAN") {
    return [
      "Check my fee balance",
      "Check my attendance",
      "Check my health status",
      "Open my portal"
    ];
  }
  return [
    "Show my duty clock-in status",
    "Check my health status",
    "Explain my role activities"
  ];
}

function renderDataSummaryCard(summary) {
  if (!summary || typeof summary !== "object") return null;

  if (summary.type === "FINANCE_SUMMARY") {
    const sym = summary.symbol || "GH₵";
    return (
      <div
        style={{
          marginTop: "0.6rem",
          background: "#fffbeb",
          border: "1px solid #d97706",
          borderRadius: "10px",
          padding: "0.65rem 0.8rem",
          color: "#1e293b",
          fontSize: "0.8rem"
        }}
      >
        <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "0.35rem", fontFamily: "'Times New Roman', serif" }}>
          Verified Financial Snapshot ({summary.schoolName})
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.35rem 0.7rem" }}>
          <div><strong>Collected:</strong> {sym} {Number(summary.totalCollected || 0).toLocaleString()}</div>
          <div><strong>Outstanding:</strong> {sym} {Number(summary.totalOutstanding || 0).toLocaleString()}</div>
          <div><strong>Pending Gateway:</strong> {sym} {Number(summary.pendingConfirmationAmount || 0).toLocaleString()} ({summary.pendingConfirmationCount || 0})</div>
          <div><strong>Unpaid Bills:</strong> {summary.unpaidInvoicesCount || 0} / {summary.activeInvoicesCount || 0}</div>
        </div>
      </div>
    );
  }

  if (summary.type === "STUDENT_ATTENDANCE_SUMMARY") {
    return (
      <div
        style={{
          marginTop: "0.6rem",
          background: "#ecfdf5",
          border: "1px solid #059669",
          borderRadius: "10px",
          padding: "0.65rem 0.8rem",
          color: "#064e3b",
          fontSize: "0.8rem"
        }}
      >
        <div style={{ fontWeight: 800, marginBottom: "0.3rem", fontFamily: "'Times New Roman', serif" }}>
          Attendance Register ({summary.date}) • {summary.attendanceRatePercent}% Rate
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.3rem 0.7rem" }}>
          <div><strong>Active Students:</strong> {summary.activeStudentsCount}</div>
          <div><strong>Marked Today:</strong> {summary.totalMarked}</div>
          <div><strong>Present:</strong> {summary.present}</div>
          <div><strong>Absent / Late:</strong> {summary.absent} / {summary.late}</div>
        </div>
      </div>
    );
  }

  if (summary.type === "SELF_WARD_FEES") {
    const sym = summary.symbol || "GH₵";
    return (
      <div
        style={{
          marginTop: "0.6rem",
          background: "#f0f9ff",
          border: "1px solid #0284c7",
          borderRadius: "10px",
          padding: "0.65rem 0.8rem",
          color: "#0c4a6e",
          fontSize: "0.8rem"
        }}
      >
        <div style={{ fontWeight: 800, marginBottom: "0.25rem", fontFamily: "'Times New Roman', serif" }}>
          Verified Account Balance ({summary.invoicesCount} Invoice{summary.invoicesCount === 1 ? "" : "s"})
        </div>
        <div><strong>Paid:</strong> {sym} {Number(summary.totalPaid || 0).toLocaleString()} &nbsp;|&nbsp; <strong>Balance Due:</strong> {sym} {Number(summary.totalBalanceDue || 0).toLocaleString()}</div>
      </div>
    );
  }

  if (summary.type === "SEARCH_RESULTS" && Array.isArray(summary.matches) && summary.matches.length > 0) {
    return (
      <div
        style={{
          marginTop: "0.6rem",
          background: "#f8fafc",
          border: "1px solid #cbd5e1",
          borderRadius: "10px",
          padding: "0.55rem 0.75rem",
          fontSize: "0.79rem",
          color: "#1e293b"
        }}
      >
        <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "0.25rem" }}>
          Matched Records ({summary.count})
        </div>
        {summary.matches.map((m, idx) => (
          <div key={`${m.entityType}-${m.id}-${idx}`} style={{ padding: "2px 0", borderTop: idx > 0 ? "1px solid #e2e8f0" : "none" }}>
            <strong>[{m.entityType}]</strong> {m.label} • <span style={{ color: "#475569" }}>{m.code}</span>
          </div>
        ))}
      </div>
    );
  }

  if (summary.type === "RATIONAL_GOAL_DEBTORS") {
    const sym = summary.symbol || "GH₵";
    return (
      <div
        data-testid="rational-debtors-card"
        style={{
          marginTop: "0.6rem",
          background: "#fffbeb",
          border: "1px solid #d97706",
          borderRadius: "10px",
          padding: "0.65rem 0.8rem",
          color: "#1e293b",
          fontSize: "0.79rem"
        }}
      >
        <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "0.3rem", fontFamily: "'Times New Roman', serif" }}>
          Rational Agent Analysis: Outstanding Fees ({summary.schoolName})
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.25rem 0.6rem" }}>
          <div><strong>Debtors Found:</strong> {summary.studentsWithBalanceCount}</div>
          <div><strong>Total Owed:</strong> {sym} {Number(summary.totalOutstanding || 0).toLocaleString()}</div>
          <div><strong>Parents Linked:</strong> {summary.notifiableParentsCount}</div>
          <div><strong>Unlinked Skipped:</strong> {summary.unlinkedStudentsCount}</div>
        </div>
      </div>
    );
  }

  if (summary.type === "RATIONAL_EXECUTIVE_BRIEFING" && Array.isArray(summary.items)) {
    return (
      <div
        data-testid="rational-briefing-card"
        style={{
          marginTop: "0.6rem",
          background: "#f8fafc",
          border: "1px solid #4A0404",
          borderRadius: "10px",
          padding: "0.6rem 0.75rem",
          fontSize: "0.78rem",
          color: "#1e293b"
        }}
      >
        <div style={{ fontWeight: 800, color: "#4A0404", marginBottom: "0.25rem", fontFamily: "'Times New Roman', serif" }}>
          Daily Priority Briefing ({summary.date})
        </div>
        {summary.items.map((it, idx) => (
          <div key={idx} style={{ padding: "2px 0", borderTop: idx > 0 ? "1px solid #e2e8f0" : "none" }}>
            • {it}
          </div>
        ))}
      </div>
    );
  }

  if (summary.type === "ONLINE_PRESENCE") {
    return (
      <div
        style={{
          marginTop: "0.6rem",
          background: "#ecfdf5",
          border: "1px solid #10b981",
          borderRadius: "10px",
          padding: "0.6rem 0.75rem",
          fontSize: "0.79rem",
          color: "#064e3b"
        }}
      >
        <div style={{ fontWeight: 800, marginBottom: "0.25rem", fontFamily: "'Times New Roman', serif" }}>
          Online Availability Verification
        </div>
        <div>
          <strong>System Developer Desk:</strong>{" "}
          <span style={{ color: summary.developerOnline ? "#047857" : "#475569", fontWeight: 800 }}>
            {summary.developerOnline ? "🟢 ONLINE" : "⚫ OFFLINE"}
          </span>
        </div>
        <div>
          <strong>School Members Online:</strong> {summary.schoolOnlineCount} / {summary.totalRosterCount}
        </div>
      </div>
    );
  }

  return null;
}

export default function GBSVoiceAssistant() {
  const location = useLocation();
  const navigate = useNavigate();

  const [isOpen, setIsOpen] = useState(false);
  const [voiceState, setVoiceState] = useState("IDLE");
  const [inputText, setInputText] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [messages, setMessages] = useState([]);
  const [showSettings, setShowSettings] = useState(false);
  const [responseDepth, setResponseDepth] = useState(() => localStorage.getItem("gbs_voice_depth") || "DETAILED");
  const [autoSpeak, setAutoSpeak] = useState(() => localStorage.getItem("gbs_voice_autospeak") !== "false");
  const [wakeWordEnabled, setWakeWordEnabled] = useState(() => localStorage.getItem("gbs_voice_wake_enabled") === "true");
  const [speechRate, setSpeechRate] = useState(() => Number(localStorage.getItem("gbs_voice_rate") || 0.98));
  const [speechVolume, setSpeechVolume] = useState(() => Number(localStorage.getItem("gbs_voice_volume") || 0.95));
  const [selectedVoiceURI, setSelectedVoiceURI] = useState(() => localStorage.getItem("gbs_voice_uri") || "");
  const [availableVoices, setAvailableVoices] = useState([]);
  const [langCode, setLangCode] = useState(() => getPreferredLanguageCode());
  const [systemsRegistry, setSystemsRegistry] = useState([]);
  const [activeSystem, setActiveSystem] = useState("GBS_SCHOOL");
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== "undefined" ? navigator.onLine : true));
  const [incomingCallBanner, setIncomingCallBanner] = useState(null);
  const [micStatusNote, setMicStatusNote] = useState("");
  const [confirmingToken, setConfirmingToken] = useState(null);

  // Draggable launcher & expanded panel positions (freely movable to ANY viewport coordinate)
  const [launcherPos, setLauncherPos] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_voice_launcher_pos") || "null");
      if (saved && saved.v === 2 && typeof saved.x === "number" && typeof saved.y === "number") {
        return clampViewportPos(saved.x, saved.y, LAUNCHER_W, LAUNCHER_H);
      }
    } catch { }
    return getDefaultLauncherPos();
  });
  const [panelPos, setPanelPos] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_voice_panel_pos") || "null");
      if (saved && saved.v === 2 && typeof saved.x === "number" && typeof saved.y === "number") {
        const w = typeof window !== "undefined" ? Math.min(PANEL_DEFAULT_W, Math.max(296, window.innerWidth - 24)) : PANEL_DEFAULT_W;
        const h = typeof window !== "undefined" ? Math.min(PANEL_DEFAULT_H, Math.max(360, window.innerHeight - 28)) : PANEL_DEFAULT_H;
        return clampViewportPos(saved.x, saved.y, w, h);
      }
    } catch { }
    return getDefaultPanelPos();
  });
  const dragRef = useRef({ active: false, target: "launcher", startX: 0, startY: 0, origX: 0, origY: 0, moved: false });
  const latestPosRef = useRef({ launcher: launcherPos, panel: panelPos });
  useEffect(() => {
    latestPosRef.current = { launcher: launcherPos, panel: panelPos };
  }, [launcherPos, panelPos]);

  // Keep launcher and expanded panel cleanly inside viewport on browser resize
  useEffect(() => {
    const onResize = () => {
      setLauncherPos((prev) => clampViewportPos(prev.x, prev.y, LAUNCHER_W, LAUNCHER_H));
      const w = Math.min(PANEL_DEFAULT_W, Math.max(296, window.innerWidth - 24));
      const h = Math.min(PANEL_DEFAULT_H, Math.max(360, window.innerHeight - 28));
      setPanelPos((prev) => clampViewportPos(prev.x, prev.y, w, h));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const sessionIdRef = useRef(createSessionId());
  const lastSpokenTextRef = useRef("");
  const cmdRecognitionRef = useRef(null);
  const wakeRecognitionRef = useRef(null);
  const wakeWordActiveRef = useRef(wakeWordEnabled);
  const isListeningCmdRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const messagesEndRef = useRef(null);
  const identityRef = useRef(getAuthenticatedSessionIdentity());

  const authInfo = useMemo(() => getAuthenticatedSessionIdentity(), [location.pathname, isOpen]);

  // Reset isolated session ID whenever logged-in identity/role changes
  useEffect(() => {
    const prev = identityRef.current;
    const curr = authInfo;
    if (prev.role !== curr.role || prev.tenantId !== curr.tenantId || prev.token !== curr.token) {
      sessionIdRef.current = createSessionId();
      identityRef.current = curr;
      setMessages([]);
    }
  }, [authInfo]);

  useEffect(() => {
    wakeWordActiveRef.current = wakeWordEnabled;
    try {
      localStorage.setItem("gbs_voice_wake_enabled", wakeWordEnabled ? "true" : "false");
    } catch { }
  }, [wakeWordEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem("gbs_voice_depth", responseDepth);
      localStorage.setItem("gbs_voice_autospeak", autoSpeak ? "true" : "false");
      localStorage.setItem("gbs_voice_rate", String(speechRate));
      localStorage.setItem("gbs_voice_volume", String(speechVolume));
      localStorage.setItem("gbs_voice_uri", selectedVoiceURI);
    } catch { }
  }, [responseDepth, autoSpeak, speechRate, speechVolume, selectedVoiceURI]);

  // Monitor network connectivity accurately
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setVoiceState((prev) => (prev === "NETWORK_UNAVAILABLE" ? "IDLE" : prev));
    };
    const onOffline = () => {
      setIsOnline(false);
      setVoiceState("NETWORK_UNAVAILABLE");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Load real browser TTS voices + listen for language changes
  const refreshVoices = useCallback(() => {
    try {
      if (!("speechSynthesis" in window)) return;
      const list = window.speechSynthesis.getVoices() || [];
      setAvailableVoices(list);
      setLangCode(getPreferredLanguageCode());
    } catch { }
  }, []);

  useEffect(() => {
    refreshVoices();
    if ("speechSynthesis" in window && window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
    window.addEventListener("gbs_locale_changed", refreshVoices);
    window.addEventListener("gbs_voice_language_switched", refreshVoices);
    return () => {
      window.removeEventListener("gbs_locale_changed", refreshVoices);
      window.removeEventListener("gbs_voice_language_switched", refreshVoices);
    };
  }, [refreshVoices]);

  // Load Connected Universal System Registry once
  useEffect(() => {
    let active = true;
    apiClient
      .get("/ai/systems-registry")
      .then((res) => {
        if (active && Array.isArray(res.data?.data?.systems)) {
          setSystemsRegistry(res.data.data.systems);
        }
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, []);

  // Scroll message list cleanly on update
  useEffect(() => {
    if (isOpen && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen]);

  const speechSafetyTimerRef = useRef(null);

  // Stop Speech Synthesis cleanly
  const stopAllSpeaking = useCallback(() => {
    try {
      if (speechSafetyTimerRef.current) {
        clearTimeout(speechSafetyTimerRef.current);
        speechSafetyTimerRef.current = null;
      }
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } catch { }
    isSpeakingRef.current = false;
    setVoiceState((prev) => (prev === "SPEAKING" ? "IDLE" : prev));
  }, []);

  // Unlock paused Chrome speechSynthesis directly inside user click / submit gesture
  const unlockAndPrimeSpeech = useCallback(() => {
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      }
    } catch { }
  }, []);

  // Chunked resilient Speech Synthesis (respects selected speed, volume, accent voice & language)
  const speakText = useCallback(
    (rawText, options = {}) => {
      const text = String(rawText || "").trim();
      if (!text) return;
      lastSpokenTextRef.current = text;

      if (!options.force && !autoSpeak) {
        return;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine && options.requireOnline) {
        setVoiceState("NETWORK_UNAVAILABLE");
        return;
      }

      // Single Phonics letter / sound pass-through
      if (options.isPhonics) {
        speakPhonicsOrLetter(text, options.speechLocale || getVoiceLanguageConfig().speechLocale, speechRate);
        return;
      }

      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        return;
      }

      try {
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();
      } catch { }

      try {
        const log = Array.isArray(window.__gbsVoiceSpeechLog) ? window.__gbsVoiceSpeechLog : [];
        log.push({ text, at: Date.now(), lang: langCode, rate: Number(speechRate) || 0.98 });
        window.__gbsVoiceSpeechLog = log.slice(-25);
      } catch { }

      const voiceCfg = getVoiceLanguageConfig(langCode);
      const voices = window.speechSynthesis.getVoices() || availableVoices;
      const customVoice = selectedVoiceURI
        ? voices.find((v) => v.voiceURI === selectedVoiceURI || v.name === selectedVoiceURI)
        : null;
      const chosenVoice = customVoice || selectBestSpeechSynthesisVoice(voices, langCode);

      const safeText = text
        .replace(/[`*_#]/g, "")
        .replace(/GH₵/g, "Ghana Cedis ")
        .trim();

      // Chunk long sentences (< 210 chars) so Chrome never drops speech mid-utterance
      const sentences = safeText.match(/[^.!?]+[.!?]*/g) || [safeText];
      const chunks = [];
      let buf = "";
      for (const s of sentences) {
        if ((buf + " " + s).trim().length > 205 && buf) {
          chunks.push(buf.trim());
          buf = s;
        } else {
          buf = `${buf} ${s}`.trim();
        }
      }
      if (buf.trim()) chunks.push(buf.trim());

      isSpeakingRef.current = true;
      setVoiceState(options.nextStateWhileSpeaking || "SPEAKING");

      let idx = 0;
      const finishSpeaking = () => {
        if (speechSafetyTimerRef.current) {
          clearTimeout(speechSafetyTimerRef.current);
          speechSafetyTimerRef.current = null;
        }
        isSpeakingRef.current = false;
        setVoiceState(options.stateAfterSpeak || "IDLE");
        if (typeof options.onEnd === "function") {
          options.onEnd();
        }
      };

      const speakNextChunk = () => {
        if (speechSafetyTimerRef.current) {
          clearTimeout(speechSafetyTimerRef.current);
          speechSafetyTimerRef.current = null;
        }
        if (!isSpeakingRef.current || idx >= chunks.length) {
          finishSpeaking();
          return;
        }
        const chunkText = chunks[idx];
        const utt = new SpeechSynthesisUtterance(chunkText);
        utt.lang = chosenVoice?.lang || voiceCfg.speechLocale || "en-US";
        if (chosenVoice) utt.voice = chosenVoice;
        utt.rate = Math.min(1.25, Math.max(0.8, Number(speechRate) || 0.98));
        utt.pitch = 1.03;
        utt.volume = Math.min(1, Math.max(0.1, Number(speechVolume) || 0.95));

        const estMs = Math.max(1800, Math.min(12000, chunkText.length * 75));
        let advanced = false;
        const advanceOnce = () => {
          if (advanced) return;
          advanced = true;
          idx += 1;
          speakNextChunk();
        };

        speechSafetyTimerRef.current = setTimeout(() => {
          if (isSpeakingRef.current) {
            advanceOnce();
          }
        }, estMs);

        utt.onend = advanceOnce;
        utt.onerror = () => {
          if (speechSafetyTimerRef.current) {
            clearTimeout(speechSafetyTimerRef.current);
            speechSafetyTimerRef.current = null;
          }
          isSpeakingRef.current = false;
          setVoiceState(options.stateAfterSpeak || "IDLE");
        };
        try {
          window.speechSynthesis.resume();
          window.speechSynthesis.speak(utt);
        } catch {
          finishSpeaking();
        }
      };

      speakNextChunk();
    },
    [autoSpeak, availableVoices, langCode, selectedVoiceURI, speechRate, speechVolume]
  );

  // Dispatch automatic tab switch across ALL 10 institutional portals (STRICTLY EXCLUDING Developer Portal)
  const dispatchVoiceNavigation = useCallback(
    (navAction, resultStatus = "SUCCESS", rawQuery = "") => {
      if (!navAction) return;
      const currentPath =
        (typeof window !== "undefined" ? window.location.pathname : "") || location.pathname || "";
      const currentIdentity = getAuthenticatedSessionIdentity();
      const onDevPortal =
        isDeveloperRoute(currentPath) ||
        currentIdentity.role === "DEVELOPER" ||
        Boolean(navAction.excludeAutoOperate) ||
        isDeveloperRoute(navAction.route || "");

      if (onDevPortal || resultStatus === "PERMISSION_DENIED" || navAction.autoOpenTab === false) {
        return;
      }

      const normalizedCurrent = String(currentPath || "").replace(/\/+$/, "");
      const normalizedTarget = String(navAction.route || "").replace(/\/+$/, "");
      const tabPayload = {
        tab: navAction.tab || "",
        tabKeywords: Array.isArray(navAction.tabKeywords) ? navAction.tabKeywords : [],
        queryText: navAction.queryText || rawQuery,
        label: navAction.label || "",
        createdAt: Date.now()
      };

      if (normalizedTarget && normalizedCurrent !== normalizedTarget) {
        try {
          sessionStorage.setItem("gbs_pending_voice_tab", JSON.stringify(tabPayload));
        } catch { }
        setTimeout(() => {
          try {
            navigate(navAction.route);
            window.dispatchEvent(new CustomEvent("gbs_voice_auto_open_tab", { detail: tabPayload }));
          } catch { }
        }, 280);
      } else {
        setTimeout(() => {
          try {
            window.dispatchEvent(new CustomEvent("gbs_voice_auto_open_tab", { detail: tabPayload }));
          } catch { }
        }, 160);
      }
    },
    [location.pathname, navigate]
  );

  // Send query through Option A Central Intelligence Engine
  const submitCommandQuery = useCallback(
    async (rawQuery) => {
      const q = String(rawQuery || "").trim();
      if (!q) return;

      if (!navigator.onLine) {
        setIsOnline(false);
        setVoiceState("NETWORK_UNAVAILABLE");
        const offlineMsg =
          "Network connection is currently unavailable. Please reconnect to execute live queries or system operations.";
        setMessages((prev) => [
          ...prev,
          { id: `u-${Date.now()}`, role: "user", text: q },
          { id: `a-${Date.now() + 1}`, role: "assistant", text: offlineMsg, status: "NETWORK_UNAVAILABLE" }
        ]);
        speakText(offlineMsg, { force: true, stateAfterSpeak: "NETWORK_UNAVAILABLE" });
        return;
      }

      stopAllSpeaking();
      setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: q }]);
      setVoiceState("PROCESSING");

      try {
        const res = await apiClient.post("/ai/command", {
          query: q,
          sessionId: sessionIdRef.current,
          activeSystem,
          responseDepth
        });
        const payload = res?.data?.data || {};
        const answerText = payload.spokenResponse || payload.answer || "Command processed.";
        const resultStatus = payload.status || "SUCCESS";

        if (resultStatus === "PERMISSION_DENIED") {
          playSoftCueTone("denied");
        } else if (resultStatus === "SUCCESS") {
          playSoftCueTone("success");
        }

        const assistantEntry = {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          text: answerText,
          status: resultStatus,
          intent: payload.intent,
          commandLevel: payload.commandLevel,
          dataSummary: payload.dataSummary || null,
          agentCycle: Array.isArray(payload.agentCycle) ? payload.agentCycle : null,
          pendingAction: payload.pendingAction || null,
          navigationAction: payload.navigationAction || null,
          txRef: payload.txRef || null,
          latencyMs: payload.latencyMs
        };

        setMessages((prev) => [...prev, assistantEntry]);

        const terminalState =
          resultStatus === "PERMISSION_DENIED"
            ? "PERMISSION_DENIED"
            : resultStatus === "REQUIRES_CONFIRMATION"
              ? "REQUIRES_CONFIRMATION"
              : resultStatus === "FAILED" || resultStatus === "VALIDATION_ERROR"
                ? "FAILED"
                : "SUCCESS";

        if (payload.navigationAction) {
          dispatchVoiceNavigation(payload.navigationAction, resultStatus, q);
        }

        speakText(answerText, {
          stateAfterSpeak: terminalState === "SUCCESS" ? "IDLE" : terminalState
        });
        if (!autoSpeak) {
          setVoiceState(terminalState);
        }
      } catch (err) {
        const errMsg =
          err?.response?.data?.message ||
          err?.message ||
          "Unable to reach GBS Central Intelligence Engine right now.";
        const netDown = /network|timeout|err_network/i.test(String(err?.message || "")) && !navigator.onLine;
        const failStatus = netDown ? "NETWORK_UNAVAILABLE" : "FAILED";
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now() + 2}`, role: "assistant", text: errMsg, status: failStatus }
        ]);
        setVoiceState(failStatus);
        speakText(errMsg, { stateAfterSpeak: failStatus });
      }
    },
    [activeSystem, autoSpeak, dispatchVoiceNavigation, responseDepth, speakText, stopAllSpeaking]
  );

  // Confirm or Cancel Level 2 Operational Action (with Idempotency Key + Verification)
  const handleConfirmPendingAction = useCallback(
    async (msgId, pendingAction, isCancel = false) => {
      if (!pendingAction?.confirmationToken || confirmingToken) return;
      if (!navigator.onLine) {
        setVoiceState("NETWORK_UNAVAILABLE");
        return;
      }

      setConfirmingToken(pendingAction.confirmationToken);
      setVoiceState("EXECUTING");

      try {
        const res = await apiClient.post("/ai/confirm-action", {
          confirmationToken: pendingAction.confirmationToken,
          idempotencyKey: pendingAction.idempotencyKey,
          cancelAction: isCancel
        });
        const data = res?.data?.data || {};
        const replyText = data.spokenResponse || (isCancel ? "Cancelled." : "Verified and completed.");

        setMessages((prev) => [
          ...prev.map((m) =>
            m.id === msgId ? { ...m, pendingActionResolved: isCancel ? "CANCELLED" : "CONFIRMED" } : m
          ),
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: replyText,
            status: data.status || (isCancel ? "CANCELLED" : "SUCCESS"),
            txRef: data.txRef || null,
            agentCycle: Array.isArray(data.agentCycle) ? data.agentCycle : null,
            verificationResult: data.verificationResult || null
          }
        ]);

        const nextState = isCancel ? "IDLE" : data.status === "SUCCESS" ? "SUCCESS" : "FAILED";
        playSoftCueTone(nextState === "SUCCESS" ? "success" : "denied");
        speakText(replyText, { stateAfterSpeak: "IDLE" });
        if (!autoSpeak) setVoiceState(nextState);
      } catch (err) {
        const msg = err?.response?.data?.message || err?.message || "Action verification failed.";
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: "assistant", text: msg, status: "FAILED" }
        ]);
        setVoiceState("FAILED");
        speakText(msg, { stateAfterSpeak: "FAILED" });
      } finally {
        setConfirmingToken(null);
      }
    },
    [autoSpeak, confirmingToken, speakText]
  );

  // Stop command microphone listening cleanly
  const stopCommandListening = useCallback(() => {
    isListeningCmdRef.current = false;
    setInterimTranscript("");
    try {
      if (cmdRecognitionRef.current) {
        cmdRecognitionRef.current.onend = null;
        cmdRecognitionRef.current.stop();
        cmdRecognitionRef.current = null;
      }
    } catch { }
    setVoiceState((prev) => (prev === "LISTENING" ? "IDLE" : prev));
  }, []);

  // Start push-to-talk command listening (local SpeechRecognition)
  const startCommandListening = useCallback(() => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicStatusNote("Speech recognition is unavailable in this browser. Type your command below or use Chrome/Edge.");
      setVoiceState("FAILED");
      return;
    }

    stopAllSpeaking();
    try {
      if (wakeRecognitionRef.current) {
        wakeRecognitionRef.current.onend = null;
        wakeRecognitionRef.current.stop();
        wakeRecognitionRef.current = null;
      }
    } catch { }

    setMicStatusNote("");
    const rec = new SpeechRec();
    const cfg = getVoiceLanguageConfig(langCode);
    rec.lang = cfg.speechLocale || "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let finalStr = "";
    isListeningCmdRef.current = true;
    setVoiceState("LISTENING");

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          finalStr += ` ${transcript}`;
        } else {
          interim += ` ${transcript}`;
        }
      }
      setInterimTranscript((finalStr + " " + interim).trim());
    };

    rec.onerror = (ev) => {
      isListeningCmdRef.current = false;
      setInterimTranscript("");
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
        setMicStatusNote("Microphone permission denied by browser. Enable mic access to speak commands.");
        setVoiceState("PERMISSION_DENIED");
      } else if (ev?.error !== "aborted") {
        setVoiceState("IDLE");
      }
    };

    rec.onend = () => {
      isListeningCmdRef.current = false;
      cmdRecognitionRef.current = null;
      const captured = finalStr.trim();
      setInterimTranscript("");
      if (captured) {
        submitCommandQuery(captured);
      } else {
        setVoiceState((prev) => (prev === "LISTENING" ? "IDLE" : prev));
      }
    };

    cmdRecognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      isListeningCmdRef.current = false;
      setVoiceState("IDLE");
    }
  }, [langCode, stopAllSpeaking, submitCommandQuery]);

  // Optional Hands-Free "Hey GBS" Wake-Word Detection Loop (strictly browser-tab local)
  useEffect(() => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!wakeWordEnabled || !SpeechRec) {
      try {
        if (wakeRecognitionRef.current) {
          wakeRecognitionRef.current.onend = null;
          wakeRecognitionRef.current.stop();
          wakeRecognitionRef.current = null;
        }
      } catch { }
      return;
    }

    if (isListeningCmdRef.current || isSpeakingRef.current) {
      return;
    }

    let cancelled = false;
    const startWakeListener = () => {
      if (cancelled || !wakeWordActiveRef.current || isListeningCmdRef.current || isSpeakingRef.current) return;
      try {
        const wakeRec = new SpeechRec();
        wakeRec.lang = getVoiceLanguageConfig(langCode).speechLocale || "en-US";
        wakeRec.continuous = true;
        wakeRec.interimResults = true;

        wakeRec.onresult = (event) => {
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const spoken = String(event.results[i][0]?.transcript || "").trim();
            if (WAKE_WORD_REGEX.test(spoken)) {
              const afterWake = spoken.replace(WAKE_WORD_REGEX, "").trim();
              cancelled = true;
              try {
                wakeRec.onend = null;
                wakeRec.stop();
              } catch { }
              wakeRecognitionRef.current = null;

              playSoftCueTone("wake");
              setIsOpen(true);
              setVoiceState("WAKE_DETECTED");

              if (afterWake.length > 3 && event.results[i].isFinal) {
                submitCommandQuery(afterWake);
              } else {
                const greet = EXACT_WAKE_GREETING;
                setMessages((prev) => [
                  ...prev,
                  { id: `w-${Date.now()}`, role: "assistant", text: greet, status: "SUCCESS" }
                ]);
                speakText(greet, {
                  force: true,
                  nextStateWhileSpeaking: "WAKE_DETECTED",
                  stateAfterSpeak: "IDLE",
                  onEnd: () => {
                    startCommandListening();
                  }
                });
              }
              break;
            }
          }
        };

        wakeRec.onerror = (ev) => {
          if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
            setMicStatusNote("Microphone permission denied — 'Hey GBS' wake listener disabled.");
            setWakeWordEnabled(false);
          }
        };

        wakeRec.onend = () => {
          wakeRecognitionRef.current = null;
          if (!cancelled && wakeWordActiveRef.current && !isListeningCmdRef.current && !isSpeakingRef.current) {
            setTimeout(startWakeListener, 650);
          }
        };

        wakeRecognitionRef.current = wakeRec;
        wakeRec.start();
      } catch { }
    };

    startWakeListener();

    return () => {
      cancelled = true;
      try {
        if (wakeRecognitionRef.current) {
          wakeRecognitionRef.current.onend = null;
          wakeRecognitionRef.current.stop();
          wakeRecognitionRef.current = null;
        }
      } catch { }
    };
  }, [wakeWordEnabled, langCode, speakText, startCommandListening, submitCommandQuery]);

  // Global Integration Listeners (Phonics, Incoming Calls, Role Guides)
  useEffect(() => {
    const onIncomingCallAlert = (ev) => {
      const detail = ev?.detail || {};
      if (detail.active) {
        setIncomingCallBanner(detail);
      } else {
        setIncomingCallBanner(null);
      }
    };

    const onOpenTrigger = (ev) => {
      const detail = ev?.detail || {};
      setIsOpen(true);
      if (detail.query) {
        submitCommandQuery(detail.query);
      } else if (detail.text) {
        speakText(detail.text, { force: true, isPhonics: Boolean(detail.isPhonics) });
      }
    };

    window.addEventListener("gbs_voice_ai_incoming_call", onIncomingCallAlert);
    window.addEventListener("gbs_open_voice_assistant", onOpenTrigger);

    window.gbsVoiceAssistant = {
      open: () => setIsOpen(true),
      close: () => setIsOpen(false),
      speak: (text, opts = {}) => speakText(text, { force: true, ...opts }),
      stop: stopAllSpeaking,
      listen: startCommandListening,
      ask: (query) => {
        setIsOpen(true);
        return submitCommandQuery(query);
      }
    };

    return () => {
      window.removeEventListener("gbs_voice_ai_incoming_call", onIncomingCallAlert);
      window.removeEventListener("gbs_open_voice_assistant", onOpenTrigger);
      if (window.gbsVoiceAssistant) delete window.gbsVoiceAssistant;
    };
  }, [speakText, startCommandListening, stopAllSpeaking, submitCommandQuery]);

  // Unified Mouse + Touch Drag Handlers for BOTH Floating Launcher AND Expanded Assistant Panel
  const startViewportDrag = (targetType, e) => {
    const isTouch = e.type === "touchstart";
    if (!isTouch && e.button !== 0) return;
    if (targetType === "panel" && e.target?.closest?.("button, input, select, textarea, a")) {
      return;
    }
    const point = isTouch ? e.touches?.[0] : e;
    if (!point) return;

    const currentOrigin = targetType === "panel" ? panelPos : launcherPos;
    const boxW =
      targetType === "panel"
        ? Math.min(PANEL_DEFAULT_W, Math.max(296, window.innerWidth - 24))
        : LAUNCHER_W;
    const boxH =
      targetType === "panel"
        ? Math.min(PANEL_DEFAULT_H, Math.max(360, window.innerHeight - 28))
        : LAUNCHER_H;

    dragRef.current = {
      active: true,
      target: targetType,
      startX: point.clientX,
      startY: point.clientY,
      origX: currentOrigin.x,
      origY: currentOrigin.y,
      moved: false
    };

    const getClientPoint = (mv) => (mv.touches && mv.touches[0] ? mv.touches[0] : mv);

    const onMove = (mv) => {
      if (!dragRef.current.active) return;
      const pt = getClientPoint(mv);
      if (!pt) return;
      if (mv.cancelable) mv.preventDefault();
      const dx = pt.clientX - dragRef.current.startX;
      const dy = pt.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true;
      const next = clampViewportPos(dragRef.current.origX + dx, dragRef.current.origY + dy, boxW, boxH);
      if (dragRef.current.target === "panel") {
        setPanelPos(next);
      } else {
        setLauncherPos(next);
      }
    };

    const onUp = () => {
      const wasTarget = dragRef.current.target;
      dragRef.current.active = false;
      setTimeout(() => {
        dragRef.current.moved = false;
      }, 60);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onUp);
      try {
        if (wasTarget === "panel") {
          localStorage.setItem("gbs_voice_panel_pos", JSON.stringify(latestPosRef.current.panel));
        } else {
          localStorage.setItem("gbs_voice_launcher_pos", JSON.stringify(latestPosRef.current.launcher));
        }
      } catch { }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onUp);
  };

  const resetAssistantPosition = () => {
    const defLauncher = getDefaultLauncherPos();
    const defPanel = getDefaultPanelPos();
    setLauncherPos(defLauncher);
    setPanelPos(defPanel);
    try {
      localStorage.setItem("gbs_voice_launcher_pos", JSON.stringify(defLauncher));
      localStorage.setItem("gbs_voice_panel_pos", JSON.stringify(defPanel));
    } catch { }
  };

  const quickPrompts = useMemo(
    () => buildRoleQuickPrompts(authInfo.role, authInfo.isAuthenticated),
    [authInfo.role, authInfo.isAuthenticated]
  );

  return (
    <div style={{ position: "fixed", zIndex: 10020, fontFamily: "'Palatino Linotype', Palatino, Georgia, serif" }}>
      {/* Incoming Call Live Indicator Pill */}
      {incomingCallBanner && !isOpen && (
        <div
          style={{
            position: "fixed",
            left: `${Math.max(10, Math.min(typeof window !== "undefined" ? window.innerWidth - 280 : launcherPos.x, launcherPos.x - 60))}px`,
            top: `${Math.max(10, launcherPos.y - 54)}px`,
            background: "#7f1d1d",
            color: "#fef08a",
            border: "2px solid #D4AF37",
            borderRadius: "12px",
            padding: "8px 12px",
            fontSize: "0.8rem",
            fontWeight: 800,
            boxShadow: "0 10px 28px rgba(0,0,0,0.35)"
          }}
        >
          📞 {incomingCallBanner.phrase || `Incoming ${incomingCallBanner.mediaMode || "VIDEO"} Call from ${incomingCallBanner.callerName}`}
        </div>
      )}

      {/* Minimized Floating "Hey GBS" Launcher (Freely Movable Anywhere via Mouse or Touch) */}
      {!isOpen && (
        <div
          style={{
            position: "fixed",
            left: `${launcherPos.x}px`,
            top: `${launcherPos.y}px`,
            display: "flex",
            alignItems: "center",
            gap: "6px"
          }}
        >
          {voiceState === "SPEAKING" && (
            <button
              type="button"
              onClick={stopAllSpeaking}
              aria-label="Stop Hey GBS speaking"
              style={{
                background: "#991b1b",
                color: "#ffffff",
                border: "2px solid #fca5a5",
                borderRadius: "999px",
                padding: "8px 12px",
                fontWeight: 800,
                cursor: "pointer",
                fontSize: "0.78rem",
                boxShadow: "0 6px 18px rgba(0,0,0,0.28)"
              }}
            >
              ⏹ Stop
            </button>
          )}
          <button
            id="gbs-voice-launcher-btn"
            type="button"
            aria-label="Open Hey GBS Voice Assistant (Drag to move anywhere)"
            onMouseDown={(e) => startViewportDrag("launcher", e)}
            onTouchStart={(e) => startViewportDrag("launcher", e)}
            onClick={() => {
              if (!dragRef.current.moved) {
                unlockAndPrimeSpeech();
                setIsOpen(true);
                if (messages.length === 0) {
                  const welcomeText = EXACT_WAKE_GREETING;
                  setMessages([
                    {
                      id: "welcome-init",
                      role: "assistant",
                      status: "SUCCESS",
                      text: welcomeText
                    }
                  ]);
                  speakText(welcomeText);
                }
              }
            }}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              background: "linear-gradient(135deg, #4A0404 0%, #7f1d1d 100%)",
              color: "#fef08a",
              border: "2px solid #D4AF37",
              borderRadius: "999px",
              padding: "10px 16px",
              fontWeight: 800,
              fontSize: "0.86rem",
              fontFamily: "'Times New Roman', Times, serif",
              letterSpacing: "0.3px",
              cursor: "grab",
              touchAction: "none",
              userSelect: "none",
              boxShadow: "0 10px 28px rgba(74, 4, 4, 0.42)"
            }}
          >
            <span style={{ fontSize: "1.05rem" }}>🎙️</span>
            <span>Hey GBS</span>
            {wakeWordEnabled && (
              <span
                style={{
                  width: "8px",
                  height: "8px",
                  borderRadius: "999px",
                  background: "#34d399",
                  boxShadow: "0 0 8px #34d399"
                }}
              />
            )}
          </button>
        </div>
      )}

      {/* Expanded "Hey GBS" Assistant Command Center (Freely Movable via Header Drag & Minimizable) */}
      {isOpen && (
        <section
          data-testid="gbs-voice-panel"
          aria-label="Hey GBS Voice Assistant"
          style={{
            position: "fixed",
            left: `${panelPos.x}px`,
            top: `${panelPos.y}px`,
            width: "min(440px, calc(100vw - 24px))",
            maxHeight: "min(620px, calc(100vh - 28px))",
            display: "flex",
            flexDirection: "column",
            background: "#fffcf7",
            border: "2px solid #D4AF37",
            borderRadius: "18px",
            boxShadow: "0 20px 55px rgba(34, 2, 2, 0.42)",
            overflow: "hidden"
          }}
        >
          {/* Royal Maroon Movable Header Handle */}
          <header
            data-testid="gbs-voice-drag-handle"
            onMouseDown={(e) => startViewportDrag("panel", e)}
            onTouchStart={(e) => startViewportDrag("panel", e)}
            style={{
              background: "linear-gradient(135deg, #3a0303 0%, #5e0808 100%)",
              color: "#fef3c7",
              padding: "0.8rem 0.95rem",
              borderBottom: "2px solid #D4AF37",
              cursor: "grab",
              touchAction: "none",
              userSelect: "none"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontFamily: "'Times New Roman', Times, serif",
                    fontWeight: 900,
                    fontSize: "1.05rem",
                    color: "#fef08a",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px"
                  }}
                >
                  <span aria-hidden="true" style={{ opacity: 0.78, letterSpacing: "-1px", fontSize: "0.9rem" }}>⋮⋮</span>
                  <span>🎙️ &ldquo;Hey GBS&rdquo; Assistant</span>
                  <span
                    style={{
                      fontSize: "0.66rem",
                      background: "rgba(212, 175, 55, 0.2)",
                      border: "1px solid #D4AF37",
                      color: "#fde68a",
                      borderRadius: "999px",
                      padding: "1px 7px"
                    }}
                  >
                    {authInfo.role}
                  </span>
                </div>
                <div style={{ fontSize: "0.72rem", color: "#fed7aa", marginTop: "2px" }}>
                  Central AI Agent • {activeSystem.replace("_", " ")} • {!isOnline ? "OFFLINE" : "LIVE"} • Drag header to move
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
                {voiceState === "SPEAKING" && (
                  <button
                    type="button"
                    aria-label="Stop speaking"
                    onClick={stopAllSpeaking}
                    style={{
                      background: "#b91c1c",
                      color: "#ffffff",
                      border: "1px solid #fecaca",
                      borderRadius: "7px",
                      padding: "4px 8px",
                      fontSize: "0.72rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    ⏹ Stop
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Repeat last response"
                  onClick={() => {
                    if (lastSpokenTextRef.current) speakText(lastSpokenTextRef.current, { force: true });
                  }}
                  style={{
                    background: "rgba(255,255,255,0.12)",
                    color: "#fef3c7",
                    border: "1px solid rgba(212,175,55,0.5)",
                    borderRadius: "7px",
                    padding: "4px 7px",
                    fontSize: "0.74rem",
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  🔁
                </button>
                <button
                  type="button"
                  aria-label="Toggle voice settings"
                  onClick={() => setShowSettings((v) => !v)}
                  style={{
                    background: showSettings ? "#D4AF37" : "rgba(255,255,255,0.12)",
                    color: showSettings ? "#3a0303" : "#fef3c7",
                    border: "1px solid rgba(212,175,55,0.5)",
                    borderRadius: "7px",
                    padding: "4px 7px",
                    fontSize: "0.74rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  ⚙
                </button>
                <button
                  type="button"
                  data-testid="gbs-voice-minimize-btn"
                  aria-label="Minimize assistant"
                  onClick={() => {
                    stopAllSpeaking();
                    stopCommandListening();
                    setIsOpen(false);
                  }}
                  style={{
                    background: "rgba(255,255,255,0.14)",
                    color: "#fef08a",
                    border: "1px solid rgba(212,175,55,0.6)",
                    borderRadius: "7px",
                    padding: "4px 9px",
                    fontSize: "0.76rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  —
                </button>
              </div>
            </div>

            {/* Waveform + Wake-Word / Depth Bar */}
            <div style={{ marginTop: "0.55rem", display: "flex", flexDirection: "column", gap: "6px" }}>
              <VoiceWaveformVisualizer voiceState={voiceState} compact={true} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  aria-label="Toggle Hey GBS wake word detection"
                  onClick={() => setWakeWordEnabled((v) => !v)}
                  style={{
                    background: wakeWordEnabled ? "#065f46" : "rgba(255,255,255,0.1)",
                    color: wakeWordEnabled ? "#d1fae5" : "#fde68a",
                    border: `1px solid ${wakeWordEnabled ? "#34d399" : "#D4AF3755"}`,
                    borderRadius: "999px",
                    padding: "2px 9px",
                    fontSize: "0.71rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  {wakeWordEnabled ? "🟢 'Hey GBS' Wake: ON" : "⚪ 'Hey GBS' Wake: OFF"}
                </button>

                <button
                  type="button"
                  aria-label="Switch short or detailed reply mode"
                  onClick={() => setResponseDepth((d) => (d === "SHORT" ? "DETAILED" : "SHORT"))}
                  style={{
                    background: "rgba(255,255,255,0.12)",
                    color: "#fef3c7",
                    border: "1px solid rgba(212,175,55,0.45)",
                    borderRadius: "999px",
                    padding: "2px 9px",
                    fontSize: "0.71rem",
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  Mode: {responseDepth === "SHORT" ? "Short Summary" : "Detailed"}
                </button>
              </div>
            </div>
          </header>

          {/* Voice & Connected System Settings Panel */}
          {showSettings && (
            <div
              style={{
                background: "#fff7ed",
                borderBottom: "1px solid #fed7aa",
                padding: "0.75rem 0.9rem",
                fontSize: "0.78rem",
                color: "#1e293b",
                display: "flex",
                flexDirection: "column",
                gap: "0.55rem",
                maxHeight: "235px",
                overflowY: "auto"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <strong style={{ color: "#4A0404", fontFamily: "'Times New Roman', serif" }}>Voice &amp; Engine Controls</strong>
                <div style={{ display: "flex", gap: "4px" }}>
                  <button
                    type="button"
                    data-testid="gbs-voice-reset-pos-btn"
                    onClick={resetAssistantPosition}
                    style={{
                      background: "#ffffff",
                      border: "1px solid #cbd5e1",
                      borderRadius: "6px",
                      padding: "2px 8px",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    Reset Position
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sessionIdRef.current = createSessionId();
                      setMessages([]);
                    }}
                    style={{
                      background: "#ffffff",
                      border: "1px solid #cbd5e1",
                      borderRadius: "6px",
                      padding: "2px 8px",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    Clear Session
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <span style={{ fontWeight: 700 }}>Speed:</span>
                <div style={{ display: "flex", gap: "4px" }}>
                  {[
                    { label: "0.85x", val: 0.85 },
                    { label: "0.98x", val: 0.98 },
                    { label: "1.15x", val: 1.15 }
                  ].map((spd) => (
                    <button
                      key={spd.label}
                      type="button"
                      onClick={() => setSpeechRate(spd.val)}
                      style={{
                        background: Math.abs(speechRate - spd.val) < 0.03 ? "#4A0404" : "#ffffff",
                        color: Math.abs(speechRate - spd.val) < 0.03 ? "#fef08a" : "#334155",
                        border: "1px solid #cbd5e1",
                        borderRadius: "6px",
                        padding: "2px 8px",
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      {spd.label}
                    </button>
                  ))}
                </div>
              </div>

              <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <span style={{ fontWeight: 700 }}>Volume ({Math.round(speechVolume * 100)}%):</span>
                <input
                  type="range"
                  min="0.2"
                  max="1"
                  step="0.05"
                  value={speechVolume}
                  onChange={(e) => setSpeechVolume(Number(e.target.value))}
                  style={{ width: "55%" }}
                />
              </label>

              <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <span style={{ fontWeight: 700 }}>Auto-Speak Replies:</span>
                <input
                  type="checkbox"
                  checked={autoSpeak}
                  onChange={(e) => setAutoSpeak(e.target.checked)}
                />
              </label>

              {availableVoices.length > 0 && (
                <label style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                  <span style={{ fontWeight: 700 }}>Voice / Accent Profile:</span>
                  <select
                    value={selectedVoiceURI}
                    onChange={(e) => setSelectedVoiceURI(e.target.value)}
                    style={{ padding: "4px 6px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.76rem" }}
                  >
                    <option value="">Auto Best Natural Voice ({langCode.toUpperCase()})</option>
                    {availableVoices.slice(0, 25).map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {systemsRegistry.length > 0 && (
                <label style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                  <span style={{ fontWeight: 700 }}>Connected System Adapter (Option A):</span>
                  <select
                    value={activeSystem}
                    onChange={(e) => setActiveSystem(e.target.value)}
                    style={{ padding: "4px 6px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.76rem" }}
                  >
                    {systemsRegistry.map((sys) => (
                      <option key={sys.systemCode} value={sys.systemCode}>
                        {sys.systemName} [{sys.status}]
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          {micStatusNote && (
            <div style={{ background: "#fef2f2", color: "#991b1b", fontSize: "0.75rem", padding: "6px 10px", fontWeight: 700, borderBottom: "1px solid #fecaca" }}>
              {micStatusNote}
            </div>
          )}

          {/* Scrollable Message Thread */}
          <div style={{ flex: 1, overflowY: "auto", padding: "0.75rem 0.85rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            {/* Quick Role Prompts */}
            <div style={{ display: "flex", gap: "5px", flexWrap: "wrap", paddingBottom: "4px" }}>
              {quickPrompts.slice(0, 4).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => submitCommandQuery(prompt)}
                  style={{
                    background: "#fef3c7",
                    color: "#4A0404",
                    border: "1px solid #f59e0b",
                    borderRadius: "999px",
                    padding: "3px 9px",
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>

            {messages.map((msg) => {
              const isUser = msg.role === "user";
              const isDenied = msg.status === "PERMISSION_DENIED";
              const isConfirm = msg.status === "REQUIRES_CONFIRMATION" && msg.pendingAction && !msg.pendingActionResolved;
              return (
                <div
                  key={msg.id}
                  style={{
                    alignSelf: isUser ? "flex-end" : "flex-start",
                    maxWidth: "90%",
                    background: isUser
                      ? "linear-gradient(135deg, #4A0404 0%, #7f1d1d 100%)"
                      : isDenied
                        ? "#fef2f2"
                        : "#ffffff",
                    color: isUser ? "#fef3c7" : isDenied ? "#7f1d1d" : "#1e293b",
                    border: isUser ? "1px solid #D4AF37" : isDenied ? "1px solid #ef4444" : "1px solid #e2e8f0",
                    borderRadius: isUser ? "14px 14px 4px 14px" : "14px 14px 14px 4px",
                    padding: "0.65rem 0.8rem",
                    fontSize: "0.84rem",
                    lineHeight: 1.45,
                    boxShadow: "0 2px 8px rgba(0,0,0,0.05)"
                  }}
                >
                  {!isUser && msg.status && (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.3rem", fontSize: "0.69rem", fontWeight: 800 }}>
                      <span style={{ color: isDenied ? "#b91c1c" : msg.status === "REQUIRES_CONFIRMATION" ? "#b45309" : "#047857" }}>
                        {msg.status === "PERMISSION_DENIED" ? "🔒 ACCESS DENIED" : msg.status === "REQUIRES_CONFIRMATION" ? "⏳ CONFIRMATION REQUIRED" : "✅ VERIFIED"}
                      </span>
                      {msg.txRef && <span style={{ color: "#64748b" }}>Ref: {msg.txRef}</span>}
                    </div>
                  )}

                  <div>{msg.text}</div>

                  {msg.dataSummary && renderDataSummaryCard(msg.dataSummary)}

                  {msg.verificationResult && typeof msg.verificationResult.deliveredCount === "number" && (
                    <div
                      data-testid="rational-verification-outcome"
                      style={{
                        marginTop: "0.55rem",
                        background: "#ecfdf5",
                        border: "1px solid #059669",
                        borderRadius: "9px",
                        padding: "0.5rem 0.7rem",
                        fontSize: "0.77rem",
                        color: "#064e3b"
                      }}
                    >
                      <strong>Post-Action Verification:</strong> Delivered & Confirmed:{" "}
                      <strong>{msg.verificationResult.deliveredCount}</strong> | Unlinked Skipped:{" "}
                      <strong>{msg.verificationResult.unlinkedSkippedCount || 0}</strong> | Failed:{" "}
                      <strong>{msg.verificationResult.failedCount || 0}</strong>
                    </div>
                  )}

                  {Array.isArray(msg.agentCycle) && msg.agentCycle.length > 0 && (
                    <details data-testid="rational-agent-cycle" style={{ marginTop: "0.45rem", fontSize: "0.73rem", color: "#475569" }}>
                      <summary style={{ cursor: "pointer", fontWeight: 700, color: "#4A0404" }}>
                        Rational Reasoning Cycle (01 Perceive → 06 Respond)
                      </summary>
                      <div style={{ marginTop: "4px", display: "flex", flexDirection: "column", gap: "2px", paddingLeft: "4px", borderLeft: "2px solid #D4AF37" }}>
                        {msg.agentCycle.map((step) => (
                          <div key={step.stage}>
                            <strong>{step.stage}</strong> [{step.status}]: {step.detail}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  {msg.navigationAction?.route && !msg.navigationAction?.excludeAutoOperate && !isDeveloperRoute(location.pathname) && (
                    <button
                      type="button"
                      onClick={() => {
                        unlockAndPrimeSpeech();
                        dispatchVoiceNavigation(msg.navigationAction, msg.status || "SUCCESS", "");
                      }}
                      style={{
                        marginTop: "0.5rem",
                        background: "#4A0404",
                        color: "#fef08a",
                        border: "1px solid #D4AF37",
                        borderRadius: "8px",
                        padding: "4px 10px",
                        fontSize: "0.76rem",
                        fontWeight: 800,
                        cursor: "pointer"
                      }}
                    >
                      Open {msg.navigationAction.label || "Target Tab"} →
                    </button>
                  )}

                  {isConfirm && (
                    <div
                      style={{
                        marginTop: "0.6rem",
                        background: "#fffbeb",
                        border: "1px solid #f59e0b",
                        borderRadius: "10px",
                        padding: "0.6rem"
                      }}
                    >
                      <div style={{ fontSize: "0.76rem", fontWeight: 800, color: "#92400e", marginBottom: "0.35rem" }}>
                        {msg.pendingAction.summary}
                      </div>
                      <div style={{ display: "flex", gap: "6px" }}>
                        <button
                          type="button"
                          disabled={Boolean(confirmingToken)}
                          onClick={() => handleConfirmPendingAction(msg.id, msg.pendingAction, false)}
                          style={{
                            flex: 1,
                            background: "#047857",
                            color: "#ffffff",
                            border: "none",
                            borderRadius: "7px",
                            padding: "6px 10px",
                            fontWeight: 800,
                            fontSize: "0.76rem",
                            cursor: confirmingToken ? "wait" : "pointer"
                          }}
                        >
                          {confirmingToken === msg.pendingAction.confirmationToken ? "Executing..." : "Confirm & Execute"}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(confirmingToken)}
                          onClick={() => handleConfirmPendingAction(msg.id, msg.pendingAction, true)}
                          style={{
                            background: "#ffffff",
                            color: "#991b1b",
                            border: "1px solid #ef4444",
                            borderRadius: "7px",
                            padding: "6px 10px",
                            fontWeight: 700,
                            fontSize: "0.76rem",
                            cursor: "pointer"
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Live Transcript Banner + Input Bar */}
          <div style={{ borderTop: "1px solid #e2e8f0", background: "#ffffff", padding: "0.65rem 0.75rem" }}>
            {interimTranscript && (
              <div style={{ fontSize: "0.76rem", color: "#065f46", fontWeight: 700, marginBottom: "5px" }}>
                🎙 Hearing: &ldquo;{interimTranscript}&rdquo;
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!inputText.trim()) return;
                unlockAndPrimeSpeech();
                const cmd = inputText;
                setInputText("");
                submitCommandQuery(cmd);
              }}
              style={{ display: "flex", gap: "6px", alignItems: "center" }}
            >
              <button
                type="button"
                aria-label={voiceState === "LISTENING" ? "Stop listening" : "Speak voice command"}
                onClick={() => {
                  if (voiceState === "LISTENING") {
                    stopCommandListening();
                  } else {
                    startCommandListening();
                  }
                }}
                style={{
                  background: voiceState === "LISTENING" ? "#059669" : "#4A0404",
                  color: "#fef08a",
                  border: "1px solid #D4AF37",
                  borderRadius: "10px",
                  padding: "8px 11px",
                  fontWeight: 800,
                  cursor: "pointer",
                  fontSize: "0.85rem",
                  flexShrink: 0
                }}
              >
                {voiceState === "LISTENING" ? "⏹" : "🎙️"}
              </button>

              <input
                type="text"
                aria-label="Ask or command Hey GBS"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Ask or command Hey GBS..."
                style={{
                  flex: 1,
                  border: "1px solid #cbd5e1",
                  borderRadius: "10px",
                  padding: "8px 10px",
                  fontSize: "0.84rem",
                  color: "#0f172a",
                  outline: "none"
                }}
              />

              <button
                type="submit"
                disabled={!inputText.trim() || voiceState === "PROCESSING"}
                style={{
                  background: "linear-gradient(135deg, #4A0404 0%, #7f1d1d 100%)",
                  color: "#fef08a",
                  border: "1px solid #D4AF37",
                  borderRadius: "10px",
                  padding: "8px 13px",
                  fontWeight: 800,
                  fontSize: "0.82rem",
                  cursor: !inputText.trim() ? "not-allowed" : "pointer",
                  flexShrink: 0
                }}
              >
                Send
              </button>
            </form>
            <div style={{ fontSize: "0.66rem", color: "#64748b", marginTop: "4px", textAlign: "center" }}>
              Active Lang: {GLOBAL_LANGUAGES.find((l) => l.code === langCode)?.label || langCode.toUpperCase()} • Mic runs locally only when enabled • Verified RBAC Active
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
