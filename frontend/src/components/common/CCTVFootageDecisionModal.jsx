import React, { useState, useEffect } from "react";
import apiClient from "../../api/client/apiClient";
import {
  blobToDataUrl,
  formatRecordingDuration,
  formatFileSize
} from "../../utils/cctvAutoRecorder";

/**
 * CCTVFootageDecisionModal
 * Prompted automatically whenever an active auto-recording CCTV camera is turned OFF.
 * Gives the operator a live preview of the recorded clip and asks clearly whether to
 * SAVE the footage to the institutional Security Footage Vault or IGNORE / discard it.
 * Strictly zero HTML title tooltips.
 */
export default function CCTVFootageDecisionModal({
  pendingFootage,
  onSaved,
  onIgnored
}) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (pendingFootage) {
      const stamp = new Date(pendingFootage.endedAt || Date.now()).toLocaleString();
      setTitle(`${pendingFootage.cameraCode || "CAM-01"} — ${pendingFootage.cameraName || "CCTV Footage"} (${stamp})`);
      setNotes("");
      setError("");
      setSaving(false);
    }
  }, [pendingFootage]);

  if (!pendingFootage) return null;

  const handleSaveFootage = async () => {
    setSaving(true);
    setError("");
    try {
      const videoDataUrl = await blobToDataUrl(pendingFootage.blob);
      const res = await apiClient.post("/cctv/recordings", {
        cameraCode: pendingFootage.cameraCode,
        cameraName: pendingFootage.cameraName,
        location: pendingFootage.location,
        captureMode: pendingFootage.captureMode,
        title: title.trim() || `${pendingFootage.cameraCode} Recorded Footage`,
        notes: notes.trim(),
        mimeType: pendingFootage.mimeType || "video/webm",
        durationSeconds: pendingFootage.durationSeconds || 1,
        startedAt: pendingFootage.startedAt,
        endedAt: pendingFootage.endedAt,
        videoDataUrl
      });

      const savedRecord = res?.data?.data || res?.data;
      if (pendingFootage.previewUrl) {
        try { URL.revokeObjectURL(pendingFootage.previewUrl); } catch { }
      }
      if (typeof onSaved === "function") {
        onSaved(savedRecord);
      }
    } catch (err) {
      setError(
        err?.response?.data?.message ||
        err?.message ||
        "Failed to save CCTV footage to the Security Vault. Please retry or download locally."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleIgnoreFootage = () => {
    if (pendingFootage.previewUrl) {
      try { URL.revokeObjectURL(pendingFootage.previewUrl); } catch { }
    }
    if (typeof onIgnored === "function") {
      onIgnored(pendingFootage);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Save or Ignore Recorded CCTV Footage"
      data-testid="cctv-save-or-ignore-modal"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999999,
        background: "rgba(15, 6, 8, 0.88)",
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
          maxWidth: "660px",
          background: "#FFFFFF",
          border: "2.5px solid #4A0404",
          borderRadius: "18px",
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.72)",
          overflow: "hidden",
          color: "#111827",
          fontFamily: "'Times New Roman', Times, Georgia, serif"
        }}
      >
        {/* Royal Maroon Header */}
        <div
          style={{
            background: "linear-gradient(135deg, #4A0404 0%, #2D0303 100%)",
            borderBottom: "3px solid #D4AF37",
            padding: "18px 22px",
            color: "#FFFFFF"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <span style={{ fontSize: "1.5rem" }} aria-hidden="true">🎥</span>
              <div>
                <div style={{ fontSize: "0.72rem", fontWeight: 800, color: "#FEF3C7", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                  CCTV AUTOMATIC RECORDING COMPLETED
                </div>
                <h3 style={{ margin: "2px 0 0", fontSize: "1.15rem", fontWeight: 900, color: "#FFFFFF" }}>
                  Save or Ignore Recorded CCTV Footage?
                </h3>
              </div>
            </div>
            <span
              style={{
                background: "rgba(212, 175, 55, 0.22)",
                border: "1px solid #D4AF37",
                color: "#FEF3C7",
                padding: "4px 10px",
                borderRadius: "999px",
                fontSize: "0.76rem",
                fontWeight: 800
              }}
            >
              {pendingFootage.cameraCode} • {formatRecordingDuration(pendingFootage.durationSeconds)}
            </span>
          </div>
        </div>

        {/* Body */}
        <div style={{ padding: "20px 22px" }}>
          <div
            style={{
              background: "#FEF9E7",
              border: "1.5px solid #D4AF37",
              borderRadius: "10px",
              padding: "10px 14px",
              marginBottom: "14px",
              color: "#4A0404",
              fontSize: "0.88rem",
              fontWeight: 700
            }}
          >
            The CCTV camera recorded automatically while turned ON. Choose <strong>Save Footage</strong> to store this video permanently in the Security Footage Vault, or <strong>Ignore Footage</strong> to discard it immediately.
          </div>

          {/* Video / Frame Preview */}
          <div
            style={{
              background: "#0B1120",
              borderRadius: "12px",
              border: "2px solid #4A0404",
              overflow: "hidden",
              marginBottom: "14px"
            }}
          >
            {pendingFootage.isVideoPreview ? (
              <video
                src={pendingFootage.previewUrl}
                controls
                playsInline
                style={{ width: "100%", maxHeight: "270px", display: "block", background: "#000000" }}
              />
            ) : (
              <img
                src={pendingFootage.previewUrl}
                alt="Recorded CCTV preview frame"
                style={{ width: "100%", maxHeight: "270px", objectFit: "contain", display: "block", background: "#000000" }}
              />
            )}
            <div
              style={{
                padding: "8px 12px",
                background: "#111827",
                color: "#F8FAFC",
                fontSize: "0.78rem",
                display: "flex",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "8px"
              }}
            >
              <span>📍 {pendingFootage.cameraName} ({pendingFootage.location})</span>
              <span>
                ⏱️ {formatRecordingDuration(pendingFootage.durationSeconds)} • 📦 {formatFileSize(pendingFootage.fileSizeBytes)}
              </span>
            </div>
          </div>

          {/* Title & Notes for Saving */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "10px", marginBottom: "14px" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1F2937", marginBottom: "4px" }}>
                Footage Archive Title (if saving)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Main Gate Morning Arrival Monitoring"
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: "8px",
                  border: "1.5px solid #CBD5E1",
                  background: "#FFFFFF",
                  color: "#111827",
                  fontSize: "0.88rem",
                  boxSizing: "border-box"
                }}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 800, color: "#1F2937", marginBottom: "4px" }}>
                Incident / Observation Notes (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Routine gate check, visitor arrival, or incident note..."
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: "8px",
                  border: "1.5px solid #CBD5E1",
                  background: "#FFFFFF",
                  color: "#111827",
                  fontSize: "0.88rem",
                  boxSizing: "border-box"
                }}
              />
            </div>
          </div>

          {error && (
            <div
              style={{
                background: "#FEF2F2",
                border: "1.5px solid #DC2626",
                color: "#991B1B",
                borderRadius: "8px",
                padding: "9px 12px",
                fontSize: "0.84rem",
                fontWeight: 700,
                marginBottom: "12px"
              }}
            >
              ⚠️ {error}
            </div>
          )}

          {/* Decision Buttons: Save vs Ignore */}
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
            <button
              type="button"
              data-testid="cctv-ignore-footage-btn"
              data-no-hud-notice="true"
              disabled={saving}
              onClick={handleIgnoreFootage}
              style={{
                flex: "1 1 180px",
                padding: "12px 16px",
                borderRadius: "10px",
                border: "2px solid #DC2626",
                background: "#FEF2F2",
                color: "#991B1B",
                fontWeight: 900,
                fontSize: "0.9rem",
                cursor: saving ? "not-allowed" : "pointer"
              }}
            >
              🗑️ Ignore Footage (Discard)
            </button>

            <a
              href={pendingFootage.previewUrl}
              download={`GBS_CCTV_${pendingFootage.cameraCode || "CAM"}_${Date.now()}.${pendingFootage.isVideoPreview ? "webm" : "png"}`}
              style={{
                padding: "12px 14px",
                borderRadius: "10px",
                border: "1.5px solid #4A0404",
                background: "#F8FAFC",
                color: "#4A0404",
                fontWeight: 800,
                fontSize: "0.84rem",
                textDecoration: "none",
                textAlign: "center"
              }}
            >
              ⬇️ Download Copy
            </a>

            <button
              type="button"
              data-testid="cctv-save-footage-btn"
              data-no-hud-notice="true"
              disabled={saving}
              onClick={handleSaveFootage}
              style={{
                flex: "1 1 200px",
                padding: "12px 18px",
                borderRadius: "10px",
                border: "2px solid #D4AF37",
                background: "linear-gradient(135deg, #4A0404, #7F1D1D)",
                color: "#FFFFFF",
                fontWeight: 900,
                fontSize: "0.9rem",
                cursor: saving ? "wait" : "pointer",
                boxShadow: "0 4px 14px rgba(74, 4, 4, 0.35)"
              }}
            >
              {saving ? "⏳ Saving Footage..." : "💾 Save Footage to Vault"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
