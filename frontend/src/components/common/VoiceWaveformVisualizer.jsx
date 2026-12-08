import React, { useMemo } from "react";

const STATE_PALETTE = {
  IDLE: { color: "#D4AF37", glow: "rgba(212, 175, 55, 0.35)", label: "Ready • Say 'Hey GBS' or Tap Mic" },
  WAKE_DETECTED: { color: "#fef08a", glow: "rgba(254, 240, 138, 0.75)", label: "Wake Word Detected — 'Hey GBS'" },
  LISTENING: { color: "#34d399", glow: "rgba(52, 211, 153, 0.65)", label: "Listening for Command..." },
  PROCESSING: { color: "#60a5fa", glow: "rgba(96, 165, 250, 0.65)", label: "Analyzing Intent & Security Gate..." },
  EXECUTING: { color: "#fbbf24", glow: "rgba(251, 191, 36, 0.70)", label: "Verifying & Executing in Database..." },
  SPEAKING: { color: "#D4AF37", glow: "rgba(212, 175, 55, 0.70)", label: "GBS Speaking Response..." },
  REQUIRES_CONFIRMATION: { color: "#f59e0b", glow: "rgba(245, 158, 11, 0.65)", label: "Awaiting Your Confirmation" },
  SUCCESS: { color: "#10b981", glow: "rgba(16, 185, 129, 0.65)", label: "Verified & Completed" },
  FAILED: { color: "#f87171", glow: "rgba(248, 113, 113, 0.65)", label: "Unable to Complete Action" },
  PERMISSION_DENIED: { color: "#ef4444", glow: "rgba(239, 68, 68, 0.75)", label: "Access Denied • Confidentiality Enforced" },
  NETWORK_UNAVAILABLE: { color: "#fb923c", glow: "rgba(251, 146, 60, 0.65)", label: "Network Connection Unavailable" }
};

export default function VoiceWaveformVisualizer({
  voiceState = "IDLE",
  barCount = 16,
  compact = false
}) {
  const palette = STATE_PALETTE[voiceState] || STATE_PALETTE.IDLE;
  const isAnimated = ["WAKE_DETECTED", "LISTENING", "PROCESSING", "EXECUTING", "SPEAKING"].includes(voiceState);

  const bars = useMemo(() => {
    return Array.from({ length: barCount }, (_, idx) => {
      const centerDist = Math.abs(idx - (barCount - 1) / 2);
      const baseHeightPct = Math.max(22, Math.round(92 - centerDist * 10));
      const delayMs = idx * 65;
      return { idx, baseHeightPct, delayMs };
    });
  }, [barCount]);

  return (
    <div
      data-gbs-voice-state={voiceState}
      style={{
        display: "flex",
        alignItems: "center",
        gap: compact ? "8px" : "12px",
        padding: compact ? "4px 8px" : "8px 12px",
        borderRadius: "10px",
        background: "rgba(26, 2, 2, 0.72)",
        border: `1px solid ${palette.color}55`,
        boxShadow: isAnimated ? `0 0 14px ${palette.glow}` : "none",
        transition: "box-shadow 0.25s ease, border-color 0.25s ease"
      }}
    >
      <style>{`
        @keyframes gbsWavePulse {
          0%, 100% { transform: scaleY(0.32); opacity: 0.72; }
          50% { transform: scaleY(1); opacity: 1; }
        }
      `}</style>
      <div
        aria-hidden="true"
        style={{
          display: "flex",
          alignItems: "center",
          gap: compact ? "2px" : "3px",
          height: compact ? "18px" : "26px"
        }}
      >
        {bars.map((bar) => (
          <span
            key={bar.idx}
            style={{
              width: compact ? "2.5px" : "3.5px",
              height: `${bar.baseHeightPct}%`,
              borderRadius: "999px",
              background: palette.color,
              transformOrigin: "center",
              animation: isAnimated
                ? `gbsWavePulse ${voiceState === "LISTENING" ? "0.75s" : voiceState === "SPEAKING" ? "0.9s" : "1.15s"} ease-in-out ${bar.delayMs}ms infinite`
                : "none",
              transform: isAnimated ? undefined : "scaleY(0.35)",
              opacity: isAnimated ? 1 : 0.65
            }}
          />
        ))}
      </div>
      <span
        style={{
          fontSize: compact ? "0.72rem" : "0.78rem",
          fontWeight: 700,
          color: "#fef3c7",
          fontFamily: "'Palatino Linotype', Palatino, Georgia, serif",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        {palette.label}
      </span>
    </div>
  );
}
