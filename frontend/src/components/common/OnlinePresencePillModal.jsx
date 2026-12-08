import React, { useState, useEffect, useCallback, useMemo } from "react";
import { getApiBaseUrl } from "../../api/client/apiConfig";

function getActiveBearerToken(isDeveloper = false) {
  try {
    if (isDeveloper) {
      return localStorage.getItem("gbs_dev_token") || localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token") || "";
    }
    return localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token") || localStorage.getItem("gbs_dev_token") || "";
  } catch {
    return "";
  }
}

export default function OnlinePresencePillModal({ isDeveloper = false }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");

  const apiBase = useMemo(() => getApiBaseUrl(), []);

  const syncPresenceAndFetch = useCallback(
    async (sendHeartbeat = false) => {
      const token = getActiveBearerToken(isDeveloper);
      if (!token) return;
      try {
        if (sendHeartbeat) {
          fetch(`${apiBase}/presence/heartbeat`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`
            }
          }).catch(() => {});
        }
        const res = await fetch(`${apiBase}/presence/online`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.data) {
          setSnapshot(json.data);
          setError("");
        } else if (!res.ok) {
          setError(json?.message || `HTTP ${res.status}`);
        }
      } catch { }
    },
    [apiBase, isDeveloper]
  );

  // Send immediate heartbeat on dashboard mount + keep alive every 25s
  useEffect(() => {
    syncPresenceAndFetch(true);
    const interval = setInterval(() => {
      if (document.visibilityState !== "hidden") {
        syncPresenceAndFetch(true);
      }
    }, 25000);

    const onSignOutSignal = () => {
      const token = getActiveBearerToken(isDeveloper);
      if (!token) return;
      try {
        fetch(`${apiBase}/presence/offline`, {
          method: "POST",
          keepalive: true,
          headers: { Authorization: `Bearer ${token}` }
        }).catch(() => {});
      } catch { }
    };

    window.addEventListener("gbs_presence_signout", onSignOutSignal);
    window.addEventListener("beforeunload", onSignOutSignal);
    return () => {
      clearInterval(interval);
      window.removeEventListener("gbs_presence_signout", onSignOutSignal);
      window.removeEventListener("beforeunload", onSignOutSignal);
    };
  }, [apiBase, isDeveloper, syncPresenceAndFetch]);

  const handleOpen = async () => {
    setOpen(true);
    setLoading(true);
    await syncPresenceAndFetch(true);
    setLoading(false);
  };

  const devPresence = snapshot?.developerPresence || {
    displayName: "System Developer (Support Desk)",
    isOnline: false,
    status: "OFFLINE",
    confidentialityNote: "Online availability verification only — internal developer operations remain strictly confidential."
  };

  const directory = Array.isArray(snapshot?.directory) ? snapshot.directory : [];

  const filteredDirectory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return directory.filter((member) => {
      if (roleFilter === "ONLINE" && !member.isOnline) return false;
      if (roleFilter === "STAFF" && ["STUDENT", "PARENT", "GUARDIAN", "ALUMNI"].includes(member.role)) return false;
      if (roleFilter === "TEACHERS" && member.role !== "TEACHER") return false;
      if (roleFilter === "LEARNERS" && !["STUDENT", "PARENT", "GUARDIAN", "ALUMNI"].includes(member.role)) return false;
      if (roleFilter === "CLINIC" && !["CLINIC_DOCTOR", "CLINIC_NURSE", "MEDICAL_DOCTOR", "NURSE", "CLINIC"].includes(member.role)) return false;

      if (!q) return true;
      return (
        String(member.displayName || "").toLowerCase().includes(q) ||
        String(member.roleLabel || "").toLowerCase().includes(q) ||
        String(member.role || "").toLowerCase().includes(q)
      );
    });
  }, [directory, roleFilter, searchTerm]);

  const onlineCount = Number(snapshot?.onlineUsersCount ?? 0);

  return (
    <>
      <button
        type="button"
        data-testid="online-presence-pill-btn"
        onClick={handleOpen}
        aria-label="Verify online system users and developer availability"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "7px",
          padding: "5px 11px",
          borderRadius: "999px",
          border: "1px solid #D4AF37",
          background: "#fffcf5",
          color: "#4A0404",
          fontWeight: 800,
          fontSize: "0.75rem",
          fontFamily: "'Palatino Linotype', Palatino, Georgia, serif",
          cursor: "pointer",
          whiteSpace: "nowrap"
        }}
      >
        <span
          style={{
            width: "8px",
            height: "8px",
            borderRadius: "999px",
            background: "#10b981",
            boxShadow: "0 0 6px #10b981"
          }}
        />
        <span>{onlineCount} Online</span>
        <span style={{ opacity: 0.4 }}>|</span>
        <span
          style={{
            color: devPresence.isOnline ? "#065f46" : "#475569",
            fontWeight: 800
          }}
        >
          Dev: {devPresence.isOnline ? "Online" : "Offline"}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="System Online Users & Developer Presence Verification"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.62)",
            backdropFilter: "blur(3px)",
            zIndex: 10050,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px"
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            style={{
              width: "min(680px, 100%)",
              maxHeight: "86vh",
              background: "#ffffff",
              borderRadius: "18px",
              border: "2px solid #D4AF37",
              boxShadow: "0 24px 60px rgba(0,0,0,0.35)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              color: "#0f172a",
              fontFamily: "'Palatino Linotype', Palatino, Georgia, serif"
            }}
          >
            {/* Header */}
            <div
              style={{
                background: "linear-gradient(135deg, #4A0404 0%, #7f1d1d 100%)",
                color: "#fef3c7",
                padding: "0.95rem 1.2rem",
                borderBottom: "2px solid #D4AF37",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px"
              }}
            >
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontFamily: "'Times New Roman', Times, serif",
                    fontWeight: 900,
                    fontSize: "1.18rem",
                    color: "#fef08a"
                  }}
                >
                  Live System Online Presence Verifier
                </h3>
                <div style={{ fontSize: "0.78rem", color: "#fed7aa", marginTop: "2px" }}>
                  Verify who is currently online across the system (including Developer Support availability)
                </div>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  onClick={handleOpen}
                  disabled={loading}
                  style={{
                    background: "rgba(255,255,255,0.14)",
                    color: "#fef08a",
                    border: "1px solid #D4AF37",
                    borderRadius: "8px",
                    padding: "5px 10px",
                    fontWeight: 800,
                    fontSize: "0.76rem",
                    cursor: "pointer"
                  }}
                >
                  {loading ? "..." : "🔄 Refresh"}
                </button>
                <button
                  type="button"
                  aria-label="Close online presence dialog"
                  onClick={() => setOpen(false)}
                  style={{
                    background: "rgba(255,255,255,0.14)",
                    color: "#ffffff",
                    border: "1px solid rgba(255,255,255,0.35)",
                    borderRadius: "8px",
                    padding: "5px 10px",
                    fontWeight: 800,
                    fontSize: "0.8rem",
                    cursor: "pointer"
                  }}
                >
                  ✕
                </button>
              </div>
            </div>

            <div style={{ padding: "1rem 1.2rem", overflowY: "auto", display: "flex", flexDirection: "column", gap: "0.9rem" }}>
              {error && (
                <div style={{ background: "#fef2f2", border: "1px solid #ef4444", color: "#991b1b", padding: "8px 12px", borderRadius: "8px", fontSize: "0.82rem", fontWeight: 700 }}>
                  {error}
                </div>
              )}

              {/* Developer Safe Availability Verification Card (Zero Private Info / Zero Activities) */}
              <div
                data-testid="developer-online-status-card"
                style={{
                  background: devPresence.isOnline ? "#ecfdf5" : "#f8fafc",
                  border: `1.5px solid ${devPresence.isOnline ? "#10b981" : "#cbd5e1"}`,
                  borderRadius: "12px",
                  padding: "0.85rem 1rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px"
                }}
              >
                <div>
                  <div style={{ fontWeight: 900, fontFamily: "'Times New Roman', serif", fontSize: "1rem", color: "#4A0404" }}>
                    🛡️ {devPresence.displayName}
                  </div>
                  <div style={{ fontSize: "0.77rem", color: "#475569", marginTop: "2px" }}>
                    {devPresence.confidentialityNote}
                  </div>
                </div>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "5px 12px",
                    borderRadius: "999px",
                    fontWeight: 900,
                    fontSize: "0.78rem",
                    background: devPresence.isOnline ? "#065f46" : "#475569",
                    color: "#ffffff"
                  }}
                >
                  <span>{devPresence.isOnline ? "🟢" : "⚫"}</span>
                  <span>{devPresence.status}</span>
                </span>
              </div>

              {/* Filter & Search Bar */}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  aria-label="Search system users by name or role"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search user name or role..."
                  style={{
                    flex: "1 1 200px",
                    padding: "7px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    fontSize: "0.84rem"
                  }}
                />
                <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                  {[
                    { id: "ALL", label: "All Users" },
                    { id: "ONLINE", label: `Online (${snapshot?.schoolOnlineCount || 0})` },
                    { id: "STAFF", label: "Leadership & Staff" },
                    { id: "TEACHERS", label: "Teachers" },
                    { id: "CLINIC", label: "Clinic" },
                    { id: "LEARNERS", label: "Students & Parents" }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRoleFilter(tab.id)}
                      style={{
                        background: roleFilter === tab.id ? "#4A0404" : "#f1f5f9",
                        color: roleFilter === tab.id ? "#fef08a" : "#334155",
                        border: "1px solid #cbd5e1",
                        borderRadius: "999px",
                        padding: "4px 10px",
                        fontSize: "0.74rem",
                        fontWeight: 800,
                        cursor: "pointer"
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Directory Table */}
              <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", overflow: "hidden" }}>
                {loading && !snapshot ? (
                  <div style={{ padding: "1.4rem", textAlign: "center", color: "#475569", fontSize: "0.86rem", fontWeight: 700 }}>
                    Loading live online users...
                  </div>
                ) : filteredDirectory.length === 0 ? (
                  <div style={{ padding: "1.4rem", textAlign: "center", color: "#64748b", fontSize: "0.86rem" }}>
                    No users matched your current filter.
                  </div>
                ) : (
                  <div style={{ maxHeight: "320px", overflowY: "auto" }}>
                    {filteredDirectory.map((member, idx) => (
                      <div
                        key={`${member.id}-${member.role}-${idx}`}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "0.6rem 0.9rem",
                          borderTop: idx > 0 ? "1px solid #f1f5f9" : "none",
                          background: member.isSelf ? "#fffbeb" : "#ffffff"
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 800, fontSize: "0.88rem", color: "#0f172a" }}>
                            {member.displayName} {member.isSelf ? "(You)" : ""}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "#475569" }}>{member.roleLabel}</div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          {member.isOnline && member.lastSeenSecondsAgo !== null && (
                            <span style={{ fontSize: "0.72rem", color: "#059669", fontWeight: 700 }}>
                              {member.lastSeenSecondsAgo <= 10 ? "Active now" : `${member.lastSeenSecondsAgo}s ago`}
                            </span>
                          )}
                          <span
                            style={{
                              padding: "3px 9px",
                              borderRadius: "999px",
                              fontSize: "0.72rem",
                              fontWeight: 800,
                              background: member.isOnline ? "#dcfce7" : "#f1f5f9",
                              color: member.isOnline ? "#166534" : "#64748b"
                            }}
                          >
                            {member.isOnline ? "🟢 ONLINE" : "⚫ OFFLINE"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
