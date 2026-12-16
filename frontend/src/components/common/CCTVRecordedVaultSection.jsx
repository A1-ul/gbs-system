import React, { useState, useEffect, useCallback } from "react";
import apiClient from "../../api/client/apiClient";
import { formatRecordingDuration, formatFileSize } from "../../utils/cctvAutoRecorder";

/**
 * CCTVRecordedVaultSection
 * Displays saved auto-recorded CCTV footage from `/api/v1/cctv/recordings`
 * with authenticated playback, local download, and deletion.
 * Strictly zero HTML title tooltips.
 */
export default function CCTVRecordedVaultSection({
  refreshSignal = 0,
  onFeedback = null,
  canDelete = true
}) {
  const [recordings, setRecordings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [activePlayback, setActivePlayback] = useState(null); // { record, blobUrl, loading }

  const fetchRecordings = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await apiClient.get("/cctv/recordings");
      const list = Array.isArray(res?.data?.data) ? res.data.data : [];
      setRecordings(list);
    } catch (err) {
      if (err?.response?.status === 401 && typeof window !== "undefined") {
        window.dispatchEvent(new Event("gbs_auth_session_expired"));
      }
      setLoadError(err?.response?.data?.message || "Unable to load saved CCTV recordings from server.");
      setRecordings([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRecordings();
  }, [fetchRecordings, refreshSignal]);

  const closePlayback = () => {
    if (activePlayback?.blobUrl) {
      try { URL.revokeObjectURL(activePlayback.blobUrl); } catch { }
    }
    setActivePlayback(null);
  };

  const handlePlayRecording = async (rec) => {
    setActivePlayback({ record: rec, blobUrl: null, loading: true, error: "" });
    try {
      const res = await apiClient.get(`/cctv/recordings/${rec.id}/media`, {
        responseType: "blob"
      });
      const blobUrl = URL.createObjectURL(res.data);
      setActivePlayback({ record: rec, blobUrl, loading: false, error: "" });
    } catch (err) {
      setActivePlayback({
        record: rec,
        blobUrl: null,
        loading: false,
        error: err?.response?.data?.message || "Unable to load recorded CCTV video stream."
      });
    }
  };

  const handleDownloadRecording = async (rec) => {
    try {
      const res = await apiClient.get(`/cctv/recordings/${rec.id}/media`, {
        responseType: "blob"
      });
      const blobUrl = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = rec.fileName || `${rec.id}.webm`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch { } }, 4000);
    } catch (err) {
      if (typeof onFeedback === "function") {
        onFeedback(err?.response?.data?.message || "Failed to download CCTV footage.", true);
      }
    }
  };

  const handleDeleteRecording = async (rec) => {
    try {
      await apiClient.delete(`/cctv/recordings/${rec.id}`);
      setConfirmDeleteId(null);
      setRecordings((prev) => prev.filter((item) => item.id !== rec.id));
      if (typeof onFeedback === "function") {
        onFeedback(`Saved CCTV footage "${rec.title}" removed from vault.`, false);
      }
    } catch (err) {
      setConfirmDeleteId(null);
      if (typeof onFeedback === "function") {
        onFeedback(err?.response?.data?.message || "Could not delete CCTV recording.", true);
      }
    }
  };

  return (
    <div
      data-testid="cctv-saved-footage-vault"
      style={{
        marginTop: "1.5rem",
        background: "#FFFFFF",
        border: "2px solid #4A0404",
        borderRadius: "14px",
        padding: "1.25rem",
        color: "#111827"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px", borderBottom: "2px solid #F3E5AB", paddingBottom: "10px" }}>
        <div>
          <h4 style={{ margin: 0, color: "#4A0404", fontSize: "1.02rem", fontWeight: 900 }}>
            🎞️ SAVED CCTV AUTO-RECORDED FOOTAGE VAULT ({recordings.length})
          </h4>
          <span style={{ fontSize: "0.8rem", color: "#475569" }}>
            All CCTV cameras record automatically when turned ON. Saved recordings are archived below for playback & audit.
          </span>
        </div>
        <button
          type="button"
          onClick={fetchRecordings}
          style={{
            padding: "7px 14px",
            borderRadius: "8px",
            border: "1.5px solid #4A0404",
            background: "#FEF9E7",
            color: "#4A0404",
            fontWeight: 800,
            fontSize: "0.8rem",
            cursor: "pointer"
          }}
        >
          🔄 Refresh Vault
        </button>
      </div>

      {loadError && (
        <div style={{ marginBottom: "12px", padding: "10px 12px", background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#991B1B", borderRadius: "8px", fontSize: "0.82rem", fontWeight: 700, display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span>⚠️ {loadError}</span>
          <button type="button" onClick={fetchRecordings} style={{ padding: "4px 10px", borderRadius: "6px", border: "1px solid #991B1B", background: "#FFFFFF", color: "#991B1B", fontWeight: 800, cursor: "pointer", fontSize: "0.75rem" }}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ padding: "1.25rem", textAlign: "center", color: "#475569", fontSize: "0.86rem" }}>
          Loading saved CCTV footage recordings...
        </div>
      ) : recordings.length === 0 ? (
        <div style={{ padding: "1.5rem", textAlign: "center", background: "#F8FAFC", border: "1px dashed #CBD5E1", borderRadius: "10px", color: "#475569", fontSize: "0.86rem" }}>
          No CCTV footage saved yet. Turn ON any CCTV camera above to start automatic recording, then turn it OFF and choose <strong>Save Footage</strong> to archive it here.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))", gap: "12px" }}>
          {recordings.map((rec) => (
            <div
              key={rec.id}
              style={{
                background: "#F8FAFC",
                border: "1.5px solid #CBD5E1",
                borderRadius: "10px",
                padding: "12px",
                display: "flex",
                flexDirection: "column",
                gap: "8px"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                <span style={{ background: "#4A0404", color: "#FEF3C7", padding: "3px 8px", borderRadius: "6px", fontSize: "0.72rem", fontWeight: 800 }}>
                  {rec.cameraCode}
                </span>
                <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "#047857" }}>
                  ⏱️ {formatRecordingDuration(rec.durationSeconds)} • {formatFileSize(rec.fileSizeBytes)}
                </span>
              </div>
              <strong style={{ color: "#111827", fontSize: "0.9rem", lineHeight: 1.35 }}>
                {rec.title}
              </strong>
              <div style={{ fontSize: "0.78rem", color: "#475569" }}>
                📍 {rec.location} • Saved: {new Date(rec.savedAt || Date.now()).toLocaleString()}
              </div>
              {rec.notes && (
                <div style={{ fontSize: "0.78rem", color: "#334155", background: "#FFFFFF", padding: "6px 8px", borderRadius: "6px", border: "1px solid #E2E8F0" }}>
                  📝 {rec.notes}
                </div>
              )}
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                <button
                  type="button"
                  onClick={() => handlePlayRecording(rec)}
                  style={{
                    flex: 1,
                    padding: "7px 10px",
                    borderRadius: "7px",
                    border: "none",
                    background: "#4A0404",
                    color: "#FFFFFF",
                    fontWeight: 800,
                    fontSize: "0.78rem",
                    cursor: "pointer"
                  }}
                >
                  ▶ Play Footage
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadRecording(rec)}
                  style={{
                    padding: "7px 10px",
                    borderRadius: "7px",
                    border: "1.5px solid #4A0404",
                    background: "#FFFFFF",
                    color: "#4A0404",
                    fontWeight: 800,
                    fontSize: "0.78rem",
                    cursor: "pointer"
                  }}
                >
                  ⬇️ Save File
                </button>
                {canDelete && (
                  confirmDeleteId === rec.id ? (
                    <span style={{ display: "inline-flex", gap: "4px" }}>
                      <button
                        type="button"
                        onClick={() => handleDeleteRecording(rec)}
                        style={{
                          padding: "7px 10px",
                          borderRadius: "7px",
                          border: "none",
                          background: "#DC2626",
                          color: "#FFFFFF",
                          fontWeight: 800,
                          fontSize: "0.75rem",
                          cursor: "pointer"
                        }}
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        style={{
                          padding: "7px 8px",
                          borderRadius: "7px",
                          border: "1px solid #64748B",
                          background: "#FFFFFF",
                          color: "#334155",
                          fontWeight: 700,
                          fontSize: "0.75rem",
                          cursor: "pointer"
                        }}
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(rec.id)}
                      style={{
                        padding: "7px 10px",
                        borderRadius: "7px",
                        border: "1.5px solid #DC2626",
                        background: "#FEF2F2",
                        color: "#991B1B",
                        fontWeight: 800,
                        fontSize: "0.78rem",
                        cursor: "pointer"
                      }}
                    >
                      🗑️
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Playback Modal */}
      {activePlayback && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Saved CCTV Footage Playback"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999999,
            background: "rgba(15, 6, 8, 0.88)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px"
          }}
        >
          <div style={{ width: "100%", maxWidth: "700px", background: "#FFFFFF", border: "2.5px solid #4A0404", borderRadius: "16px", overflow: "hidden" }}>
            <div style={{ background: "#4A0404", color: "#FFFFFF", padding: "14px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "2px solid #D4AF37" }}>
              <strong style={{ fontSize: "0.96rem" }}>🎞️ {activePlayback.record.title}</strong>
              <button
                type="button"
                onClick={closePlayback}
                style={{ background: "rgba(255,255,255,0.18)", border: "1px solid #D4AF37", color: "#FFFFFF", borderRadius: "8px", padding: "4px 10px", cursor: "pointer", fontWeight: 800 }}
              >
                ✕ Close
              </button>
            </div>
            <div style={{ padding: "16px" }}>
              {activePlayback.loading ? (
                <div style={{ padding: "2rem", textAlign: "center", color: "#475569" }}>Loading video stream...</div>
              ) : activePlayback.error ? (
                <div style={{ padding: "1rem", background: "#FEF2F2", color: "#991B1B", borderRadius: "8px", fontWeight: 700 }}>
                  ⚠️ {activePlayback.error}
                </div>
              ) : (
                <video
                  src={activePlayback.blobUrl}
                  controls
                  autoPlay
                  playsInline
                  style={{ width: "100%", maxHeight: "420px", borderRadius: "10px", background: "#000000" }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
