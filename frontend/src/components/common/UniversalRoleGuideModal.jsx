import React, { useState, useEffect, useRef, useCallback } from "react";
import CartoonRoleVideoHubModal from "./CartoonRoleVideoHubModal";
import {
  getRoleGuideDefinition,
  normalizeGuideRoleKey,
  GUIDE_ROLE_ORDER,
  buildDynamicRoleVideos,
  SYSTEM_GUIDE_VERSION,
  SYSTEM_GUIDE_LAST_UPDATED
} from "../../utils/systemGuideRegistry";
import {
  getActiveLocaleConfig,
  getVoiceLanguageConfig,
  selectBestSpeechSynthesisVoice
} from "../../utils/i18nCountryEngine";

const MAROON = "#4A0404";
const MAROON_DARK = "#2D0303";
const GOLD = "#D4AF37";
const GOLD_SOFT = "#FEF3C7";
const INK = "#161925";
const MUTED = "#475569";

export default function UniversalRoleGuideModal({ role = "ADMIN", isOpen, onClose }) {
  const [selectedRoleKey, setSelectedRoleKey] = useState(() => normalizeGuideRoleKey(role));
  const [guideRevision, setGuideRevision] = useState(0);
  const [activeView, setActiveView] = useState("TABS"); // "TABS" | "UPDATES" | "VIDEO" | "NOTES"
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTabIdx, setSelectedTabIdx] = useState(0);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [showRoleVideoModal, setShowRoleVideoModal] = useState(false);

  // Live AI Voice Guided Tour state
  const [tourActive, setTourActive] = useState(false);
  const [tourPaused, setTourPaused] = useState(false);
  const [tourStepIdx, setTourStepIdx] = useState(0);
  const [compactTourDock, setCompactTourDock] = useState(false);

  const tourRunIdRef = useRef(0);
  const fallbackTimerRef = useRef(null);
  const isDeveloperPortal = String(role || "").toUpperCase() === "DEVELOPER";

  useEffect(() => {
    setSelectedRoleKey(normalizeGuideRoleKey(role));
    setSelectedTabIdx(0);
  }, [role]);

  // Auto-refresh whenever new tabs or updates are registered in systemGuideRegistry
  useEffect(() => {
    const onGuideUpdate = () => setGuideRevision((r) => r + 1);
    window.addEventListener("gbs_system_guide_updated", onGuideUpdate);
    return () => window.removeEventListener("gbs_system_guide_updated", onGuideUpdate);
  }, []);

  const guideData = getRoleGuideDefinition(selectedRoleKey);
  const allTabs = guideData.tabs || [];
  const dynamicVideos = buildDynamicRoleVideos();
  const matchedVideoMeta =
    dynamicVideos.find((v) => v.id === selectedRoleKey) || dynamicVideos[0];

  const storageKey = `gbs_user_personal_guide_notes_${selectedRoleKey.toLowerCase()}`;
  const [personalNotes, setPersonalNotes] = useState(() => {
    try {
      return localStorage.getItem(storageKey) || "";
    } catch {
      return "";
    }
  });

  useEffect(() => {
    try {
      setPersonalNotes(localStorage.getItem(storageKey) || "");
    } catch {
      setPersonalNotes("");
    }
  }, [selectedRoleKey, storageKey, guideRevision]);

  const stopVoiceTour = useCallback(() => {
    tourRunIdRef.current += 1;
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } catch { }
    setTourActive(false);
    setTourPaused(false);
    setCompactTourDock(false);
  }, []);

  // Clean up speech on unmount or modal close
  useEffect(() => {
    if (!isOpen) {
      stopVoiceTour();
    }
    return () => {
      if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    };
  }, [isOpen, stopVoiceTour]);

  const dispatchDashboardTabSwitch = useCallback(
    (tabEntry, stepIndex, totalSteps) => {
      if (!tabEntry || !tabEntry.tabId || typeof window === "undefined") return;
      try {
        window.dispatchEvent(
          new CustomEvent("gbs_guide_switch_tab", {
            detail: {
              role: selectedRoleKey,
              tabId: tabEntry.tabId,
              tabLabel: tabEntry.tabLabel,
              stepIndex,
              totalSteps
            }
          })
        );
      } catch { }
    },
    [selectedRoleKey]
  );

  const narrateTourStep = useCallback(
    (stepIdx, runId) => {
      if (runId !== tourRunIdRef.current) return;
      const tabsList = getRoleGuideDefinition(selectedRoleKey).tabs || [];
      if (stepIdx < 0 || stepIdx >= tabsList.length) {
        stopVoiceTour();
        return;
      }

      const currentTab = tabsList[stepIdx];
      setTourStepIdx(stepIdx);
      setSelectedTabIdx(stepIdx);
      dispatchDashboardTabSwitch(currentTab, stepIdx, tabsList.length);

      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }

      const activeLang = isDeveloperPortal
        ? "en"
        : (getActiveLocaleConfig()?.language || "en");
      const voiceCfg = getVoiceLanguageConfig(activeLang);

      const spokenText = `Tab ${stepIdx + 1} of ${tabsList.length}: ${currentTab.tabLabel}. ${
        currentTab.voiceNarration || currentTab.purpose
      }`;

      const advanceNext = () => {
        if (runId !== tourRunIdRef.current) return;
        if (stepIdx + 1 < tabsList.length) {
          fallbackTimerRef.current = setTimeout(() => {
            narrateTourStep(stepIdx + 1, runId);
          }, 550);
        } else {
          setTourActive(false);
          setTourPaused(false);
        }
      };

      const synthAvailable = typeof window !== "undefined" && "speechSynthesis" in window;
      if (!synthAvailable) {
        fallbackTimerRef.current = setTimeout(advanceNext, 6500);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        try {
          window.speechSynthesis.resume();
        } catch { }

        // Slight 70ms delay after cancel prevents Chrome/Edge silent-utterance bug
        fallbackTimerRef.current = setTimeout(() => {
          if (runId !== tourRunIdRef.current) return;
          const utter = new SpeechSynthesisUtterance(spokenText);
          utter.lang = voiceCfg.speechLocale || "en-US";
          utter.rate = 0.98;
          utter.pitch = 1.0;

          const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
          const picked = selectBestSpeechSynthesisVoice(voices, activeLang);
          if (picked) utter.voice = picked;

          let finished = false;
          const markDone = () => {
            if (finished) return;
            finished = true;
            advanceNext();
          };

          utter.onend = markDone;
          utter.onerror = markDone;
          window.speechSynthesis.speak(utter);

          // Safety watchdog timer so tour never freezes if browser blocks autoplay TTS
          const estimatedMs = Math.max(7000, Math.min(26000, spokenText.length * 85));
          fallbackTimerRef.current = setTimeout(() => {
            if (!finished && runId === tourRunIdRef.current && !window.speechSynthesis.speaking) {
              markDone();
            }
          }, estimatedMs);
        }, 70);
      } catch {
        fallbackTimerRef.current = setTimeout(advanceNext, 6500);
      }
    },
    [selectedRoleKey, isDeveloperPortal, dispatchDashboardTabSwitch, stopVoiceTour]
  );

  const startLiveGuidedTour = (startAtIdx = 0) => {
    tourRunIdRef.current += 1;
    const runId = tourRunIdRef.current;
    setTourActive(true);
    setTourPaused(false);
    setCompactTourDock(true);
    narrateTourStep(startAtIdx, runId);
  };

  const handleTogglePauseTour = () => {
    if (!tourActive) return;
    if (tourPaused) {
      setTourPaused(false);
      tourRunIdRef.current += 1;
      narrateTourStep(tourStepIdx, tourRunIdRef.current);
    } else {
      setTourPaused(true);
      tourRunIdRef.current += 1;
      if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
      try {
        window.speechSynthesis?.cancel();
      } catch { }
    }
  };

  const handleJumpTourStep = (nextIdx) => {
    if (nextIdx < 0 || nextIdx >= allTabs.length) return;
    tourRunIdRef.current += 1;
    const runId = tourRunIdRef.current;
    setTourActive(true);
    setTourPaused(false);
    narrateTourStep(nextIdx, runId);
  };

  if (!isOpen) return null;

  const filteredTabs = allTabs.filter((t) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      t.tabLabel.toLowerCase().includes(q) ||
      t.tabId.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.purpose.toLowerCase().includes(q) ||
      (t.exactActions || []).some((a) => a.toLowerCase().includes(q))
    );
  });

  const activeTabRecord = filteredTabs[selectedTabIdx] || filteredTabs[0] || allTabs[0];
  const currentTourTab = allTabs[tourStepIdx] || allTabs[0];

  const handleSaveNotes = () => {
    try {
      localStorage.setItem(storageKey, personalNotes);
    } catch { }
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 3000);
  };

  // COMPACT FLOATING LIVE TOUR BAR — lets the user WATCH the real dashboard switch tabs live while AI speaks!
  if (compactTourDock && tourActive && currentTourTab) {
    return (
      <div
        role="dialog"
        aria-label="Live AI Voice Operating Guide Tour"
        style={{
          position: "fixed",
          left: "16px",
          right: "16px",
          bottom: "16px",
          maxWidth: "760px",
          margin: "0 auto",
          zIndex: 99999,
          background: "#FFFFFF",
          border: `2.5px solid ${GOLD}`,
          borderRadius: "16px",
          boxShadow: "0 20px 50px rgba(45, 3, 3, 0.35)",
          overflow: "hidden",
          color: INK
        }}
      >
        {/* Top Maroon Ribbon */}
        <div
          style={{
            background: `linear-gradient(135deg, ${MAROON} 0%, ${MAROON_DARK} 100%)`,
            color: "#FFFFFF",
            padding: "10px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
            <span
              style={{
                background: GOLD,
                color: MAROON_DARK,
                fontWeight: 900,
                fontSize: "0.72rem",
                padding: "3px 10px",
                borderRadius: "999px",
                flexShrink: 0
              }}
            >
              LIVE AI VOICE TOUR • TAB {tourStepIdx + 1} / {allTabs.length}
            </span>
            <strong style={{ fontSize: "0.92rem", color: "#FFFFFF", overflowWrap: "anywhere" }}>
              {currentTourTab.tabLabel}
            </strong>
          </div>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setCompactTourDock(false)}
              style={{
                background: "rgba(255,255,255,0.14)",
                border: `1px solid ${GOLD}`,
                color: "#FFFFFF",
                borderRadius: "8px",
                padding: "5px 10px",
                fontSize: "0.74rem",
                fontWeight: 800,
                cursor: "pointer"
              }}
            >
              📖 Expand Full Guide
            </button>
            <button
              type="button"
              onClick={stopVoiceTour}
              style={{
                background: "#B91C1C",
                border: "1px solid #FCA5A5",
                color: "#FFFFFF",
                borderRadius: "8px",
                padding: "5px 10px",
                fontSize: "0.74rem",
                fontWeight: 800,
                cursor: "pointer"
              }}
            >
              ⏹ Stop Tour
            </button>
          </div>
        </div>

        {/* Live Synchronized Progress Bar */}
        <div style={{ height: "5px", background: "#E2E8F0", width: "100%" }}>
          <div
            style={{
              height: "100%",
              width: `${Math.round(((tourStepIdx + 1) / Math.max(1, allTabs.length)) * 100)}%`,
              background: `linear-gradient(90deg, ${MAROON}, ${GOLD})`,
              transition: "width 0.3s ease"
            }}
          />
        </div>

        {/* Current Tab Live Caption & Controls */}
        <div style={{ padding: "12px 16px", background: "#FFFFFF" }}>
          <p
            style={{
              margin: "0 0 10px",
              fontSize: "0.86rem",
              lineHeight: 1.55,
              color: INK,
              overflowWrap: "anywhere"
            }}
          >
            <strong style={{ color: MAROON }}>Live on Dashboard:</strong> {currentTourTab.purpose}
          </p>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "8px"
            }}
          >
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={tourStepIdx === 0}
                onClick={() => handleJumpTourStep(tourStepIdx - 1)}
                style={{
                  background: "#F8FAFC",
                  color: INK,
                  border: "1px solid #CBD5E1",
                  borderRadius: "8px",
                  padding: "6px 11px",
                  fontSize: "0.76rem",
                  fontWeight: 800,
                  cursor: tourStepIdx === 0 ? "not-allowed" : "pointer",
                  opacity: tourStepIdx === 0 ? 0.5 : 1
                }}
              >
                ⏮ Previous Tab
              </button>
              <button
                type="button"
                onClick={handleTogglePauseTour}
                style={{
                  background: MAROON,
                  color: "#FFFFFF",
                  border: `1px solid ${GOLD}`,
                  borderRadius: "8px",
                  padding: "6px 14px",
                  fontSize: "0.76rem",
                  fontWeight: 800,
                  cursor: "pointer"
                }}
              >
                {tourPaused ? "▶ Resume Voice Tour" : "⏸ Pause Voice"}
              </button>
              <button
                type="button"
                disabled={tourStepIdx >= allTabs.length - 1}
                onClick={() => handleJumpTourStep(tourStepIdx + 1)}
                style={{
                  background: "#F8FAFC",
                  color: INK,
                  border: "1px solid #CBD5E1",
                  borderRadius: "8px",
                  padding: "6px 11px",
                  fontSize: "0.76rem",
                  fontWeight: 800,
                  cursor: tourStepIdx >= allTabs.length - 1 ? "not-allowed" : "pointer",
                  opacity: tourStepIdx >= allTabs.length - 1 ? 0.5 : 1
                }}
              >
                Next Tab ⏭
              </button>
            </div>
            <span style={{ fontSize: "0.74rem", fontWeight: 700, color: MUTED }}>
              Dashboard switched live to tab: <code>{currentTourTab.tabId}</code>
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="GBS Complete Operating Guide"
        onClick={onClose}
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(22, 25, 37, 0.72)",
          backdropFilter: "blur(6px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 99999,
          padding: "12px"
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            width: "100%",
            maxWidth: "1080px",
            maxHeight: "93dvh",
            background: "#FFFFFF",
            border: `2px solid ${GOLD}`,
            borderRadius: "18px",
            boxShadow: "0 24px 60px rgba(45, 3, 3, 0.42)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            color: INK
          }}
        >
          {/* Royal Maroon Header */}
          <div
            style={{
              padding: "16px 20px",
              background: `linear-gradient(135deg, ${MAROON} 0%, ${MAROON_DARK} 100%)`,
              borderBottom: `3px solid ${GOLD}`,
              color: "#FFFFFF",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: "12px"
            }}
          >
            <div style={{ flex: "1 1 320px", minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "4px" }}>
                <span
                  style={{
                    background: GOLD,
                    color: MAROON_DARK,
                    fontSize: "0.7rem",
                    fontWeight: 900,
                    padding: "3px 10px",
                    borderRadius: "999px",
                    letterSpacing: "0.04em"
                  }}
                >
                  AUTO-SYNCED GUIDE v{SYSTEM_GUIDE_VERSION} • {allTabs.length} DASHBOARD TABS
                </span>
                <span
                  style={{
                    background: "rgba(255,255,255,0.14)",
                    color: "#FEF3C7",
                    fontSize: "0.7rem",
                    fontWeight: 700,
                    padding: "3px 9px",
                    borderRadius: "999px"
                  }}
                >
                  Updated {SYSTEM_GUIDE_LAST_UPDATED}
                </span>
              </div>
              <h3
                style={{
                  margin: 0,
                  fontSize: "1.14rem",
                  fontWeight: 900,
                  color: "#FFFFFF",
                  lineHeight: 1.3,
                  overflowWrap: "anywhere"
                }}
              >
                📖 {guideData.title}
              </h3>
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: "0.82rem",
                  color: "#F8FAFC",
                  opacity: 0.92,
                  lineHeight: 1.45,
                  overflowWrap: "anywhere"
                }}
              >
                {guideData.subtitle}
              </p>
            </div>

            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => (tourActive ? stopVoiceTour() : startLiveGuidedTour(0))}
                style={{
                  background: tourActive ? "#B91C1C" : GOLD,
                  color: tourActive ? "#FFFFFF" : MAROON_DARK,
                  border: "none",
                  padding: "9px 14px",
                  borderRadius: "10px",
                  fontSize: "0.8rem",
                  fontWeight: 900,
                  cursor: "pointer"
                }}
              >
                {tourActive
                  ? "⏹ Stop AI Live Tour"
                  : "🤖 Start AI Voice Guided Live Tour"}
              </button>
              <button
                type="button"
                onClick={() => setShowRoleVideoModal(true)}
                style={{
                  background: "rgba(255,255,255,0.14)",
                  border: `1.5px solid ${GOLD}`,
                  color: "#FFFFFF",
                  padding: "8px 13px",
                  borderRadius: "10px",
                  fontSize: "0.78rem",
                  fontWeight: 800,
                  cursor: "pointer"
                }}
              >
                🎬 Presentation Videos
              </button>
              <button
                type="button"
                aria-label="Close Operating Guide"
                onClick={() => {
                  stopVoiceTour();
                  onClose();
                }}
                style={{
                  background: "rgba(255,255,255,0.14)",
                  border: "1px solid rgba(255,255,255,0.35)",
                  color: "#FFFFFF",
                  borderRadius: "10px",
                  width: "36px",
                  height: "36px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "1rem",
                  fontWeight: 900,
                  cursor: "pointer"
                }}
              >
                ✕
              </button>
            </div>
          </div>

          {/* Role Switcher Strip */}
          <div
            style={{
              padding: "10px 18px",
              background: "#F4F5F8",
              borderBottom: "1px solid #E2E8F0",
              display: "flex",
              gap: "6px",
              flexWrap: "wrap",
              alignItems: "center"
            }}
          >
            <span style={{ fontSize: "0.72rem", color: MAROON, fontWeight: 900, marginRight: "4px" }}>
              PORTAL GUIDE:
            </span>
            {GUIDE_ROLE_ORDER.filter((r) => r.key !== "DEVELOPER" || isDeveloperPortal).map((rItem) => {
              const isAct = selectedRoleKey === rItem.key;
              return (
                <button
                  key={rItem.key}
                  type="button"
                  onClick={() => {
                    stopVoiceTour();
                    setSelectedRoleKey(rItem.key);
                    setSelectedTabIdx(0);
                  }}
                  style={{
                    background: isAct ? MAROON : "#FFFFFF",
                    color: isAct ? "#FFFFFF" : INK,
                    border: isAct ? `1.5px solid ${GOLD}` : "1px solid #CBD5E1",
                    padding: "5px 11px",
                    borderRadius: "8px",
                    fontSize: "0.75rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  {rItem.label}
                </button>
              );
            })}
          </div>

          {/* Sub-Navigation & Search */}
          <div
            style={{
              padding: "10px 18px",
              background: "#FFFFFF",
              borderBottom: "1px solid #E2E8F0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px"
            }}
          >
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {[
                { id: "TABS", label: `📋 Every Tab Explained (${allTabs.length})` },
                { id: "VIDEO", label: "🎬 Auto-Synced Role Video" },
                { id: "UPDATES", label: "✨ Latest Auto-Updated Features" },
                { id: "NOTES", label: "✍️ My Personal Notes" }
              ].map((nav) => {
                const active = activeView === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => setActiveView(nav.id)}
                    style={{
                      padding: "7px 13px",
                      borderRadius: "9px",
                      border: active ? `1.5px solid ${MAROON}` : "1px solid #CBD5E1",
                      background: active ? GOLD_SOFT : "#F8FAFC",
                      color: active ? MAROON : INK,
                      fontWeight: 800,
                      fontSize: "0.8rem",
                      cursor: "pointer"
                    }}
                  >
                    {nav.label}
                  </button>
                );
              })}
            </div>

            {activeView === "TABS" && (
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSelectedTabIdx(0);
                }}
                placeholder="Search any tab or action (e.g. Emergency Guardian Locator)..."
                aria-label="Search dashboard tabs and actions"
                style={{
                  padding: "8px 12px",
                  background: "#FFFFFF",
                  border: "1.5px solid #CBD5E1",
                  borderRadius: "9px",
                  color: INK,
                  fontSize: "0.82rem",
                  minWidth: "240px",
                  flex: "1 1 240px",
                  maxWidth: "360px",
                  outline: "none"
                }}
              />
            )}
          </div>

          {/* Main Scrollable Content Area — Pure White/Pearl with High-Contrast Dark Ink */}
          <div style={{ flex: 1, overflowY: "auto", padding: "18px 20px", background: "#F8FAFC" }}>
            {activeView === "TABS" && (
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                {/* AI Live Voice Tour Explainer Banner */}
                <div
                  style={{
                    background: "#FFFFFF",
                    border: `1.5px solid ${GOLD}`,
                    borderRadius: "14px",
                    padding: "14px 16px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "12px"
                  }}
                >
                  <div style={{ flex: "1 1 300px", minWidth: 0 }}>
                    <strong style={{ color: MAROON, fontSize: "0.9rem", display: "block", marginBottom: "3px" }}>
                      🤖 Synchronized AI Voice Live Dashboard Tour
                    </strong>
                    <span style={{ color: MUTED, fontSize: "0.82rem", lineHeight: 1.5, display: "block" }}>
                      When you start the AI Voice Tour, the guide docks neatly at the bottom and <strong>automatically switches your real dashboard tab-by-tab</strong> as it explains every feature aloud in your active system language.
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => startLiveGuidedTour(0)}
                      style={{
                        background: MAROON,
                        color: "#FFFFFF",
                        border: `1.5px solid ${GOLD}`,
                        padding: "9px 15px",
                        borderRadius: "10px",
                        fontSize: "0.8rem",
                        fontWeight: 800,
                        cursor: "pointer"
                      }}
                    >
                      ▶ Start Live Tour From Tab 1
                    </button>
                    {activeTabRecord && (
                      <button
                        type="button"
                        onClick={() => {
                          const realIdx = allTabs.findIndex((t) => t.tabId === activeTabRecord.tabId);
                          startLiveGuidedTour(realIdx >= 0 ? realIdx : 0);
                        }}
                        style={{
                          background: GOLD_SOFT,
                          color: MAROON,
                          border: `1.5px solid ${GOLD}`,
                          padding: "9px 14px",
                          borderRadius: "10px",
                          fontSize: "0.8rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        🔊 Narrate Selected Tab &amp; Continue
                      </button>
                    )}
                  </div>
                </div>

                {filteredTabs.length === 0 ? (
                  <div
                    style={{
                      textAlign: "center",
                      padding: "32px 16px",
                      background: "#FFFFFF",
                      borderRadius: "14px",
                      border: "1px solid #E2E8F0",
                      color: MUTED
                    }}
                  >
                    No dashboard tabs match &ldquo;{searchQuery}&rdquo;. Try another keyword.
                  </div>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
                      gap: "16px",
                      alignItems: "start"
                    }}
                  >
                    {/* Left Column: Every Tab Selector List */}
                    <div
                      style={{
                        background: "#FFFFFF",
                        border: "1px solid #E2E8F0",
                        borderRadius: "14px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        maxHeight: "460px",
                        overflowY: "auto"
                      }}
                    >
                      <div
                        style={{
                          fontSize: "0.74rem",
                          fontWeight: 900,
                          color: MAROON,
                          padding: "4px 6px 8px",
                          borderBottom: "1px solid #F1F5F9"
                        }}
                      >
                        ALL {filteredTabs.length} TABS ON {guideData.shortLabel.toUpperCase()} DASHBOARD
                      </div>
                      {filteredTabs.map((tab, idx) => {
                        const isSelected = activeTabRecord && activeTabRecord.tabId === tab.tabId;
                        return (
                          <button
                            key={tab.tabId}
                            type="button"
                            onClick={() => setSelectedTabIdx(idx)}
                            style={{
                              textAlign: "left",
                              width: "100%",
                              padding: "10px 12px",
                              borderRadius: "10px",
                              border: isSelected ? `2px solid ${MAROON}` : "1px solid #E2E8F0",
                              background: isSelected ? GOLD_SOFT : "#FFFFFF",
                              color: INK,
                              cursor: "pointer",
                              display: "flex",
                              flexDirection: "column",
                              gap: "3px"
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                              <strong style={{ fontSize: "0.84rem", color: isSelected ? MAROON : INK, overflowWrap: "anywhere" }}>
                                {idx + 1}. {tab.tabLabel}
                              </strong>
                              <span
                                style={{
                                  fontSize: "0.66rem",
                                  fontWeight: 800,
                                  padding: "2px 7px",
                                  borderRadius: "999px",
                                  background: isSelected ? MAROON : "#F1F5F9",
                                  color: isSelected ? "#FFFFFF" : MUTED,
                                  flexShrink: 0
                                }}
                              >
                                {tab.category}
                              </span>
                            </div>
                            <span style={{ fontSize: "0.75rem", color: MUTED, lineHeight: 1.4, overflowWrap: "anywhere" }}>
                              {tab.purpose}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Right Column: Detailed Explanation of Selected Tab */}
                    {activeTabRecord && (
                      <div
                        style={{
                          background: "#FFFFFF",
                          border: `2px solid ${MAROON}`,
                          borderRadius: "14px",
                          overflow: "hidden",
                          boxShadow: "0 8px 24px rgba(15, 23, 42, 0.08)"
                        }}
                      >
                        <div
                          style={{
                            background: `linear-gradient(135deg, ${MAROON} 0%, ${MAROON_DARK} 100%)`,
                            color: "#FFFFFF",
                            padding: "14px 16px",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "8px"
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "0.7rem", fontWeight: 800, color: GOLD, textTransform: "uppercase" }}>
                              {guideData.shortLabel} Dashboard • {activeTabRecord.category} Tab
                            </div>
                            <h4 style={{ margin: "2px 0 0", fontSize: "1.02rem", fontWeight: 900, color: "#FFFFFF", overflowWrap: "anywhere" }}>
                              {activeTabRecord.tabLabel}
                            </h4>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              dispatchDashboardTabSwitch(activeTabRecord, selectedTabIdx, allTabs.length);
                              onClose();
                            }}
                            style={{
                              background: GOLD,
                              color: MAROON_DARK,
                              border: "none",
                              borderRadius: "8px",
                              padding: "7px 12px",
                              fontSize: "0.76rem",
                              fontWeight: 900,
                              cursor: "pointer"
                            }}
                          >
                            ↗ Open This Tab Now
                          </button>
                        </div>

                        <div style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
                          {activeTabRecord.previewPhoto && (
                            <img
                              src={activeTabRecord.previewPhoto}
                              alt={activeTabRecord.tabLabel}
                              style={{
                                width: "100%",
                                height: "150px",
                                objectFit: "cover",
                                borderRadius: "10px",
                                border: "1px solid #E2E8F0"
                              }}
                            />
                          )}

                          <div
                            style={{
                              background: "#F8FAFC",
                              borderLeft: `4px solid ${GOLD}`,
                              padding: "11px 14px",
                              borderRadius: "8px"
                            }}
                          >
                            <div style={{ fontSize: "0.72rem", fontWeight: 900, color: MAROON, marginBottom: "4px" }}>
                              WHAT THIS TAB DOES
                            </div>
                            <p style={{ margin: 0, fontSize: "0.86rem", color: INK, lineHeight: 1.55, overflowWrap: "anywhere" }}>
                              {activeTabRecord.purpose}
                            </p>
                          </div>

                          <div>
                            <div style={{ fontSize: "0.74rem", fontWeight: 900, color: MAROON, marginBottom: "8px" }}>
                              EXACT STEP-BY-STEP ACTIONS ON THIS TAB
                            </div>
                            <ol style={{ margin: 0, paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "8px" }}>
                              {(activeTabRecord.exactActions || []).map((act, aIdx) => (
                                <li
                                  key={aIdx}
                                  style={{
                                    fontSize: "0.85rem",
                                    color: INK,
                                    lineHeight: 1.55,
                                    overflowWrap: "anywhere"
                                  }}
                                >
                                  {act}
                                </li>
                              ))}
                            </ol>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeView === "VIDEO" && matchedVideoMeta && (
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <div
                  style={{
                    background: "#161925",
                    borderRadius: "14px",
                    overflow: "hidden",
                    border: `2px solid ${GOLD}`
                  }}
                >
                  <video
                    key={matchedVideoMeta.videoSrc}
                    src={matchedVideoMeta.videoSrc}
                    poster={matchedVideoMeta.poster}
                    controls
                    playsInline
                    preload="metadata"
                    style={{ width: "100%", maxHeight: "360px", display: "block", background: "#000" }}
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "12px" }}>
                  {(matchedVideoMeta.scenes || []).map((sc, sIdx) => (
                    <div
                      key={sIdx}
                      style={{
                        background: "#FFFFFF",
                        border: "1px solid #E2E8F0",
                        borderTop: `3px solid ${MAROON}`,
                        borderRadius: "12px",
                        padding: "13px"
                      }}
                    >
                      <div style={{ fontSize: "0.7rem", fontWeight: 900, color: MAROON, marginBottom: "4px" }}>
                        {sc.step}
                      </div>
                      <div style={{ fontSize: "0.82rem", fontWeight: 700, color: INK, marginBottom: "6px", overflowWrap: "anywhere" }}>
                        {sc.command}
                      </div>
                      <div style={{ fontSize: "0.8rem", color: MUTED, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                        {sc.action}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeView === "UPDATES" && (
              <div
                style={{
                  background: "#FFFFFF",
                  borderRadius: "14px",
                  border: "1px solid #E2E8F0",
                  padding: "18px"
                }}
              >
                <h4 style={{ margin: "0 0 6px", color: MAROON, fontSize: "1rem", fontWeight: 900 }}>
                  ✨ Auto-Synced System Updates (v{SYSTEM_GUIDE_VERSION} • {SYSTEM_GUIDE_LAST_UPDATED})
                </h4>
                <p style={{ margin: "0 0 14px", fontSize: "0.84rem", color: MUTED, lineHeight: 1.5 }}>
                  Both this Operating Guide and the Role Presentation Videos read directly from the live GBS System Guide Registry, so every new feature and tab updates automatically across all portals.
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(270px, 1fr))", gap: "10px" }}>
                  {(guideData.releaseHighlights || []).map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        background: "#F8FAFC",
                        border: "1px solid #E2E8F0",
                        borderLeft: `4px solid ${MAROON}`,
                        borderRadius: "10px",
                        padding: "11px 13px",
                        fontSize: "0.83rem",
                        color: INK,
                        lineHeight: 1.5
                      }}
                    >
                      <strong style={{ color: MAROON }}>#{idx + 1}.</strong> {item}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeView === "NOTES" && (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div
                  style={{
                    background: GOLD_SOFT,
                    border: `1.5px solid ${GOLD}`,
                    borderRadius: "12px",
                    padding: "12px 15px",
                    fontSize: "0.84rem",
                    color: MAROON_DARK,
                    lineHeight: 1.5
                  }}
                >
                  <strong>Personalize Your Workflow:</strong> Record custom reminders or SOP notes for the{" "}
                  <strong>{guideData.shortLabel}</strong> dashboard. Saved locally in your browser.
                </div>
                <textarea
                  rows={9}
                  value={personalNotes}
                  onChange={(e) => setPersonalNotes(e.target.value)}
                  placeholder={`Type your custom ${guideData.shortLabel} daily checklist or guidelines here...`}
                  style={{
                    width: "100%",
                    padding: "14px",
                    borderRadius: "12px",
                    background: "#FFFFFF",
                    border: "1.5px solid #CBD5E1",
                    color: INK,
                    fontSize: "0.88rem",
                    lineHeight: 1.6,
                    fontFamily: "inherit",
                    boxSizing: "border-box",
                    outline: "none"
                  }}
                />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <span style={{ color: "#047857", fontWeight: 800, fontSize: "0.84rem" }}>
                    {savedFeedback ? "✓ Your custom operating notes have been saved." : ""}
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveNotes}
                    style={{
                      padding: "10px 20px",
                      background: MAROON,
                      color: "#FFFFFF",
                      border: `1.5px solid ${GOLD}`,
                      borderRadius: "10px",
                      fontWeight: 800,
                      fontSize: "0.84rem",
                      cursor: "pointer"
                    }}
                  >
                    💾 Save My Notes
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div
            style={{
              padding: "12px 20px",
              background: "#FFFFFF",
              borderTop: "1px solid #E2E8F0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
              fontSize: "0.78rem",
              color: MUTED
            }}
          >
            <span>
              <strong>GBS School Management System</strong> • Auto-Synced Operating Guide v{SYSTEM_GUIDE_VERSION}
            </span>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => setShowRoleVideoModal(true)}
                style={{
                  background: GOLD,
                  border: "none",
                  color: MAROON_DARK,
                  padding: "7px 13px",
                  borderRadius: "8px",
                  fontSize: "0.76rem",
                  fontWeight: 900,
                  cursor: "pointer"
                }}
              >
                🎬 Watch Full Role Presentation Theatre
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  background: "#F8FAFC",
                  border: "1px solid #CBD5E1",
                  color: INK,
                  padding: "7px 13px",
                  borderRadius: "8px",
                  fontSize: "0.76rem",
                  fontWeight: 800,
                  cursor: "pointer"
                }}
              >
                🖨️ Print Guide
              </button>
            </div>
          </div>
        </div>
      </div>

      <CartoonRoleVideoHubModal
        isOpen={showRoleVideoModal}
        onClose={() => setShowRoleVideoModal(false)}
        initialRole={selectedRoleKey}
      />
    </>
  );
}
