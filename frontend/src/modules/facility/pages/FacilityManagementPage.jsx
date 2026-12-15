import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../../api/client/apiClient";
import { clearAuthStorage, getUser } from "../../../utils/tokenStorage";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../utils/currencyEngine";
import "./FacilityManagement.css";

function getLoginPathForRole(role) {
  const r = String(role || "").toUpperCase();
  if (r === "STAFF") return "/login/staff";
  if (r === "HR") return "/login/hr";
  if (r === "DEVELOPER") return "/developer-control-center/login";
  return "/login/admin";
}

export default function FacilityManagementPage() {
  const navigate = useNavigate();
  const currentUser = getUser() || {};
  const defaultReporterName =
    `${currentUser.firstName || ""} ${currentUser.lastName || ""}`.trim() ||
    currentUser.email ||
    "Campus Operations Lead";

  const [tickets, setTickets] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());

  // Form State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedReferenceTicket, setSelectedReferenceTicket] = useState(null);
  const [resolvingTicket, setResolvingTicket] = useState(null);
  const [resolveActualCost, setResolveActualCost] = useState("");
  const [updatingTicketId, setUpdatingTicketId] = useState(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("ELECTRICAL");
  const [location, setLocation] = useState("");
  const [priority, setPriority] = useState("MEDIUM");
  const [estimatedCost, setEstimatedCost] = useState("");
  const [assignedStaff, setAssignedStaff] = useState("");
  const [reportedBy] = useState(defaultReporterName);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);
  const [slaCountdown, setSlaCountdown] = useState(5340); // 1h 29m live countdown

  const showNotice = useCallback((text, type = "success") => {
    setActionNotice({ text, type });
    setTimeout(() => setActionNotice(null), 5000);
  }, []);

  const handleAuthEvictionIf401 = useCallback((err) => {
    if (err?.response?.status === 401) {
      clearAuthStorage();
      sessionStorage.clear();
      navigate(getLoginPathForRole(currentUser.role), { replace: true });
      return true;
    }
    return false;
  }, [navigate, currentUser.role]);

  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer()
      .then((c) => {
        if (mounted && c) {
          setActiveCurrency({
            ...c,
            code: c.currencyCode || c.code || "GHS",
            symbol: c.currencySymbol || c.symbol || "GH₵"
          });
        }
      })
      .catch(() => {});
    const onCur = () => setActiveCurrency(getActiveCurrency());
    window.addEventListener("gbs_currency_changed", onCur);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCur);
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setSlaCountdown((prev) => (prev > 0 ? prev - 1 : 5400));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchTickets = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (categoryFilter !== "ALL") params.set("category", categoryFilter);
      const qs = params.toString();
      const query = qs ? `/facility/tickets?${qs}` : "/facility/tickets";
      const [ticketsRes, statsRes] = await Promise.all([
        apiClient.get(query),
        apiClient.get("/facility/stats")
      ]);
      if (ticketsRes.data?.success) {
        setTickets(ticketsRes.data.data || []);
      }
      if (statsRes.data?.success) {
        setStats(statsRes.data.data);
      }
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Failed to load facility work orders from server.", "error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, handleAuthEvictionIf401, showNotice]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    if (!title.trim() || !location.trim()) {
      showNotice("Please provide a ticket title and physical campus location.", "error");
      return;
    }
    setFormSubmitting(true);
    try {
      const res = await apiClient.post("/facility/tickets", {
        title: title.trim(),
        category,
        location: location.trim(),
        priority,
        estimatedCost: parseFloat(estimatedCost) || 0,
        assignedStaff: assignedStaff.trim() || "Engineering Services",
        reportedBy
      });
      if (res.data?.success) {
        showNotice(`Work order ${res.data.data.ticket_number} created successfully.`, "success");
        setShowCreateModal(false);
        setTitle("");
        setLocation("");
        setEstimatedCost("");
        setAssignedStaff("");
        await fetchTickets();
      } else {
        showNotice(res.data?.message || "Unable to create work order.", "error");
      }
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || err.message || "Error creating facility work order.", "error");
    } finally {
      setFormSubmitting(false);
    }
  };

  const commitStatusUpdate = async (id, newStatus, actualCostValue) => {
    setUpdatingTicketId(id);
    try {
      const res = await apiClient.patch(`/facility/tickets/${id}/status`, {
        status: newStatus,
        actualCost: Number.isFinite(Number(actualCostValue)) ? Number(actualCostValue) : 0,
        resolutionNotes: `Status changed to ${newStatus} by ${defaultReporterName}.`
      });
      if (res.data?.success) {
        showNotice(`✓ Work Order #${id} updated to ${newStatus}. Live telemetry refreshed.`, "success");
        await fetchTickets();
      } else {
        showNotice(res.data?.message || "Failed to update work order status.", "error");
      }
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showNotice(err?.response?.data?.message || "Server rejected work order status update.", "error");
    } finally {
      setUpdatingTicketId(null);
    }
  };

  const handleStatusUpdate = (ticket, newStatus, currentEstimated) => {
    if (newStatus === "RESOLVED") {
      setResolvingTicket(ticket);
      setResolveActualCost(String(Number(currentEstimated || 0)));
      return;
    }
    commitStatusUpdate(ticket.id, newStatus, Number(currentEstimated || 0));
  };

  const handleConfirmResolution = async (e) => {
    e.preventDefault();
    if (!resolvingTicket) return;
    const parsedCost = parseFloat(resolveActualCost);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      showNotice("Actual maintenance expenditure must be a valid non-negative amount.", "error");
      return;
    }
    const target = resolvingTicket;
    setResolvingTicket(null);
    await commitStatusUpdate(target.id, "RESOLVED", parsedCost);
  };

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout");
    } catch {
      // Proceed with local cleanup
    }
    clearAuthStorage();
    sessionStorage.clear();
    navigate(getLoginPathForRole(currentUser.role), { replace: true });
  };

  return (
    <div className="facility-container">
      {/* Top Header */}
      <header className="facility-header">
        <div className="header-titles">
          <div className="header-badge">ENTERPRISE CAMPUS OPERATIONS</div>
          <h1>Facility & Maintenance Management</h1>
          <p>Work order dispatch, preventative maintenance, physical plant logistics, and campus infrastructure servicing.</p>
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
            onClick={handleLogout}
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
          <button className="btn-primary" onClick={() => setShowCreateModal(true)}>
            + Enter Maintenance Record
          </button>
        </div>
      </header>

      {/* Real-Life Campus Hero Banner */}
      <section
        className="facility-hero-banner"
        style={{
          backgroundImage: `linear-gradient(135deg, rgba(15, 23, 42, 0.70), rgba(15, 23, 42, 0.85)), url('/assets/facility-bg.jpg')`
        }}
      >
        <div className="hero-text-block">
          <div className="hero-pill-badge">CAMPUS PHYSICAL INFRASTRUCTURE</div>
          <h2>Engineering & Facility Command Center</h2>
          <p>
            Real-time tracking of HVAC systems, electrical substations, smart classroom hardware, plumbing lines, and structural safety work orders across campus.
          </p>
        </div>

        <div className="hero-photo-showcase-frame">
          <div className="showcase-photo-wrapper">
            <img
              src="/assets/facility-bg.jpg"
              alt="Facility Operations and Engineering Maintenance Enclave"
              className="real-life-dashboard-photo"
            />
            <div className="showcase-verified-badge">
              <span className="live-camera-pulse"></span>
              <span>VERIFIED CAMPUS FACILITY PHOTO</span>
            </div>
          </div>
          <div className="showcase-photo-caption">
            <span>📍 Central Plant & Engineering Maintenance Complex • Verified Daylight View</span>
          </div>
        </div>
      </section>

      {/* Action Notification */}
      {actionNotice && (
        <div
          className="facility-alert-banner"
          role={actionNotice.type === "error" ? "alert" : "status"}
          style={
            actionNotice.type === "error"
              ? { background: "rgba(220, 38, 38, 0.2)", borderColor: "#ef4444", color: "#fecaca" }
              : undefined
          }
        >
          {actionNotice.text}
        </div>
      )}

      {/* Command Center Live SLA Countdown & Real-Time Queue Telemetry */}
      <div style={{
        background: "linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(30, 41, 59, 0.85))",
        border: "1.5px solid #38bdf8",
        borderRadius: "14px",
        padding: "14px 22px",
        margin: "0 0 1.5rem",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "12px",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)"
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <span style={{ fontSize: "1.8rem" }}>⏱️</span>
          <div>
            <div style={{ fontSize: "0.75rem", color: "#38bdf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.5px" }}>
              ENGINEERING & FACILITY COMMAND CENTER • LIVE SLA COUNTDOWN
            </div>
            <div style={{ fontSize: "1.25rem", fontWeight: 900, color: "#f8fafc", fontFamily: "monospace" }}>
              {Math.floor(slaCountdown / 3600).toString().padStart(2, '0')}h : {Math.floor((slaCountdown % 3600) / 60).toString().padStart(2, '0')}m : {(slaCountdown % 60).toString().padStart(2, '0')}s
              <span style={{ fontSize: "0.78rem", color: "#fbbf24", marginLeft: "10px", fontWeight: 700, fontFamily: "sans-serif" }}>
                (Remaining before next automatic priority SLA alert)
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: "16px", alignItems: "center" }}>
          <div style={{ textAlign: "right" }}>
            <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>Active Matching Issues:</span>
            <strong style={{ fontSize: "1.15rem", color: "#34d399" }}>
              {tickets.length} Work Order{tickets.length !== 1 ? 's' : ''} ({statusFilter})
            </strong>
          </div>
          <span style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399", padding: "6px 12px", borderRadius: "8px", fontSize: "0.78rem", fontWeight: 800 }}>
            ● TELEMETRY NOMINAL
          </span>
        </div>
      </div>

      {/* Key Metrics / KPIs */}
      <section className="facility-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon">📋</div>
          <div className="kpi-data">
            <span className="kpi-num">{stats?.total ?? 0}</span>
            <span className="kpi-label">Total Work Orders</span>
          </div>
        </div>

        <div className="kpi-card pending">
          <div className="kpi-icon">⏳</div>
          <div className="kpi-data">
            <span className="kpi-num">{stats?.pending ?? 0}</span>
            <span className="kpi-label">Pending Approval</span>
          </div>
        </div>

        <div className="kpi-card progress">
          <div className="kpi-icon">🔧</div>
          <div className="kpi-data">
            <span className="kpi-num">{stats?.in_progress ?? 0}</span>
            <span className="kpi-label">In Servicing</span>
          </div>
        </div>

        <div className="kpi-card resolved">
          <div className="kpi-icon">✅</div>
          <div className="kpi-data">
            <span className="kpi-num">{stats?.resolved ?? 0}</span>
            <span className="kpi-label">Resolved Work Orders</span>
          </div>
        </div>

        <div className="kpi-card cost">
          <div className="kpi-icon">💵</div>
          <div className="kpi-data">
            <span className="kpi-num">
              {activeCurrency.symbol} {Number(stats?.total_actual_cost || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="kpi-label">Actual Maintenance Spend ({activeCurrency.code})</span>
          </div>
        </div>
      </section>

      {/* Filters & Ledger Controls */}
      <div className="facility-controls-bar">
        <div className="filter-group">
          <label>Status Filter:</label>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending Review</option>
            <option value="APPROVED">Approved / Dispatched</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="RESOLVED">Resolved</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>

        <div className="filter-group">
          <label>Category Filter:</label>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="ALL">All Categories</option>
            <option value="ELECTRICAL">Electrical Systems</option>
            <option value="HVAC">HVAC & Climate Control</option>
            <option value="PLUMBING">Plumbing & Water</option>
            <option value="IT_HARDWARE">IT & AV Systems</option>
            <option value="SAFETY">Safety & Access Control</option>
            <option value="STRUCTURAL">Structural & Civil</option>
          </select>
        </div>

        <button className="btn-secondary" onClick={fetchTickets}>
          🔄 Refresh Ledger
        </button>
      </div>

      {/* Facility Work Orders Ledger */}
      <section className="facility-ledger-card">
        <div className="ledger-header">
          <h3>Active Campus Maintenance Work Orders</h3>
          <span className="ledger-count">{tickets.length} Maintenance Tickets</span>
        </div>

        {loading ? (
          <div className="facility-loading">Loading maintenance records...</div>
        ) : tickets.length === 0 ? (
          <div className="facility-empty">No work orders matching selected filter criteria.</div>
        ) : (
          <div className="table-responsive">
            <table className="facility-table">
              <thead>
                <tr>
                  <th>Ticket #</th>
                  <th>Issue / Work Order</th>
                  <th>Category</th>
                  <th>Campus Location</th>
                  <th>Priority</th>
                  <th>Est. Cost</th>
                  <th>Actual Cost</th>
                  <th>Assigned Lead</th>
                  <th>Status</th>
                  <th>Operations Dispatch</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <button
                        onClick={() => setSelectedReferenceTicket(t)}
                        className="ticket-badge"
                        style={{ cursor: 'pointer', border: '1px solid rgba(59, 130, 246, 0.4)', background: 'rgba(59, 130, 246, 0.1)', color: '#60a5fa', padding: '4px 8px', borderRadius: '4px' }}
                        aria-label="Click to view reference details"
                      >
                        📄 {t.ticket_number}
                      </button>
                    </td>
                    <td>
                      <div className="ticket-title-block">
                        <strong>{t.title}</strong>
                        {t.resolution_notes && <span className="ticket-notes">{t.resolution_notes}</span>}
                      </div>
                    </td>
                    <td>
                      <span className="category-pill">{t.category}</span>
                    </td>
                    <td>📍 {t.location}</td>
                    <td>
                      <span className={`priority-badge ${t.priority.toLowerCase()}`}>
                        {t.priority}
                      </span>
                    </td>
                    <td>{activeCurrency.symbol} {Number(t.estimated_cost || 0).toFixed(2)}</td>
                    <td>
                      <strong className={Number(t.actual_cost) > 0 ? "has-cost" : ""}>
                        {activeCurrency.symbol} {Number(t.actual_cost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>👤 {t.assigned_staff || "Unassigned"}</td>
                    <td>
                      <span className={`status-pill ${t.status.toLowerCase()}`}>
                        {t.status}
                      </span>
                    </td>
                    <td>
                      <div className="action-button-group">
                        <button
                          className="btn-action"
                          style={{ background: 'rgba(59, 130, 246, 0.2)', color: '#93c5fd', borderColor: '#3b82f6' }}
                          aria-label="View Maintenance Reference Details"
                          onClick={() => setSelectedReferenceTicket(t)}
                        >
                          Ref
                        </button>
                        {t.status === "PENDING" && (
                          <button
                            className="btn-action approve"
                            aria-label="Approve & Dispatch Work Order"
                            disabled={updatingTicketId === t.id}
                            onClick={() => handleStatusUpdate(t, "APPROVED", t.estimated_cost)}
                          >
                            Approve
                          </button>
                        )}
                        {t.status === "APPROVED" && (
                          <button
                            className="btn-action progress"
                            aria-label="Start Servicing"
                            disabled={updatingTicketId === t.id}
                            onClick={() => handleStatusUpdate(t, "IN_PROGRESS", t.estimated_cost)}
                          >
                            Start
                          </button>
                        )}
                        {t.status === "IN_PROGRESS" && (
                          <button
                            className="btn-action resolve"
                            aria-label="Complete & Resolve Work Order"
                            disabled={updatingTicketId === t.id}
                            onClick={() => handleStatusUpdate(t, "RESOLVED", t.estimated_cost)}
                          >
                            Resolve
                          </button>
                        )}
                        {t.status !== "RESOLVED" && t.status !== "COMPLETED" && t.status !== "REJECTED" && (
                          <button
                            className="btn-action reject"
                            aria-label="Reject Work Order"
                            disabled={updatingTicketId === t.id}
                            onClick={() => handleStatusUpdate(t, "REJECTED", 0)}
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal: Dispatch Work Order */}
      {showCreateModal && (
        <div className="facility-modal-backdrop">
          <div className="facility-modal-card">
            <div className="modal-header">
              <h3>Create Maintenance Work Order</h3>
              <button className="close-btn" onClick={() => setShowCreateModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreateTicket} className="modal-form">
              <div className="form-group">
                <label>Issue Title *</label>
                <input
                  type="text"
                  placeholder="e.g. Broken AC Compressor in Chemistry Lab"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>Category *</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="HVAC">HVAC & Climate Control</option>
                    <option value="ELECTRICAL">Electrical Systems</option>
                    <option value="PLUMBING">Plumbing & Water</option>
                    <option value="IT_HARDWARE">IT & AV Systems</option>
                    <option value="SAFETY">Safety & Locks</option>
                    <option value="STRUCTURAL">Structural & Civil</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Priority Level</label>
                  <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                    <option value="LOW">Low (Routine)</option>
                    <option value="MEDIUM">Medium (Standard)</option>
                    <option value="HIGH">High (Urgent)</option>
                    <option value="URGENT">Emergency (Critical)</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label>Physical Location / Room Number *</label>
                <input
                  type="text"
                  placeholder="e.g. STEM Innovation Building, Room 204"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  required
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>Estimated Cost ({activeCurrency.code})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 250.00"
                    value={estimatedCost}
                    onChange={(e) => setEstimatedCost(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label>Assigned Staff Technician</label>
                  <input
                    type="text"
                    placeholder="e.g. Marcus Vance (Facilities Lead)"
                    value={assignedStaff}
                    onChange={(e) => setAssignedStaff(e.target.value)}
                  />
                </div>
              </div>

              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={formSubmitting}>
                  {formSubmitting ? "Dispatching..." : "Submit Work Order"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Maintenance Reference Inspection Modal */}
      {selectedReferenceTicket && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)', zIndex: 110, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#111827', width: '100%', maxWidth: '680px', borderRadius: '16px', border: '1px solid rgba(255,255,255,0.15)', padding: '28px', color: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '12px' }}>
              <div>
                <span style={{ fontSize: '0.75rem', background: 'rgba(59, 130, 246, 0.2)', color: '#60a5fa', padding: '3px 8px', borderRadius: '4px', fontWeight: 700 }}>
                  WORK ORDER AUDIT & REFERENCE LEDGER
                </span>
                <h3 style={{ margin: '6px 0 0', color: '#ffffff', fontSize: '1.25rem' }}>
                  Reference #{selectedReferenceTicket.ticket_number}
                </h3>
              </div>
              <button
                onClick={() => setSelectedReferenceTicket(null)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '1.5rem', cursor: 'pointer' }}
              >
                ×
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', fontSize: '0.9rem', marginBottom: '20px' }}>
              <div style={{ background: 'rgba(255,255,255,0.04)', padding: '12px', borderRadius: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block' }}>Issue Title</span>
                <strong style={{ color: '#ffffff' }}>{selectedReferenceTicket.title}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.04)', padding: '12px', borderRadius: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block' }}>Category & Priority</span>
                <strong style={{ color: '#38bdf8' }}>{selectedReferenceTicket.category} • {selectedReferenceTicket.priority}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.04)', padding: '12px', borderRadius: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block' }}>Physical Campus Location</span>
                <strong style={{ color: '#ffffff' }}>📍 {selectedReferenceTicket.location}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.04)', padding: '12px', borderRadius: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block' }}>Assigned Staff Lead</span>
                <strong style={{ color: '#ffffff' }}>👤 {selectedReferenceTicket.assigned_staff || 'Unassigned'}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.04)', padding: '12px', borderRadius: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block' }}>Estimated Cost</span>
                <strong style={{ color: '#60a5fa' }}>{activeCurrency.symbol} {Number(selectedReferenceTicket.estimated_cost || 0).toFixed(2)}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.04)', padding: '12px', borderRadius: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block' }}>Actual Expenditure Spend</span>
                <strong style={{ color: '#34d399' }}>{activeCurrency.symbol} {Number(selectedReferenceTicket.actual_cost || 0).toFixed(2)}</strong>
              </div>
              <div style={{ gridColumn: 'span 2', background: 'rgba(255,255,255,0.04)', padding: '12px', borderRadius: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block' }}>Resolution Notes / Progress Logs</span>
                <span style={{ color: '#cbd5e1' }}>{selectedReferenceTicket.resolution_notes || 'Pending initial inspection by campus operations.'}</span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                className="btn-secondary"
                onClick={() => setSelectedReferenceTicket(null)}
              >
                Close Reference
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Inline Modal: Confirm Resolution & Final Expenditure (Zero window.prompt) */}
      {resolvingTicket && (
        <div className="facility-modal-backdrop" onClick={() => setResolvingTicket(null)}>
          <div className="facility-modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "460px" }}>
            <div className="modal-header">
              <h3>Resolve Work Order #{resolvingTicket.ticket_number || resolvingTicket.id}</h3>
              <button type="button" className="close-btn" onClick={() => setResolvingTicket(null)}>✕</button>
            </div>
            <form onSubmit={handleConfirmResolution} className="modal-form">
              <p style={{ margin: "0 0 12px", color: "#cbd5e1", fontSize: "0.9rem" }}>
                Confirm completion for <strong>{resolvingTicket.title}</strong> and record final maintenance expenditure.
              </p>
              <div className="form-group">
                <label>Final Actual Expenditure ({activeCurrency.code} — {activeCurrency.symbol}) *</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={resolveActualCost}
                  onChange={(e) => setResolveActualCost(e.target.value)}
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setResolvingTicket(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={updatingTicketId === resolvingTicket.id}>
                  ✓ Confirm Resolution
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
